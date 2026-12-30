//! Shared plumbing for providers that scrape a website (TopCinema, Akwam,
//! ArabSeed): one HTTP client, size-capped page reads, Cloudflare detection,
//! provider health bookkeeping and poster proxying.
//!
//! A provider describes its site once with a [`Site`] and keeps only its own
//! URL rules and HTML parsers.

use crate::provider_reliability::RequestFailure;
use crate::scrape::parsing::urls::plain_https;
use std::sync::OnceLock;
use std::time::Duration;

pub(crate) const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const PAGE_TYPES: &str = "text/html,application/xhtml+xml,*/*;q=0.8";
const IMAGE_MAX_BYTES: usize = 6 * 1024 * 1024;
/// How many addresses a moved site may pass through.
const MAX_MOVES: usize = 5;

/// One scraped website.
pub(crate) struct Site {
    /// Provider id used for health records, e.g. `"akwam"`.
    pub id: &'static str,
    /// Display name used in error messages, e.g. `"Akwam"`.
    pub name: &'static str,
    /// Exact hosts the provider's pages are fetched from.
    pub hosts: &'static [&'static str],
    /// Exact hosts that serve its posters (often a separate CDN).
    pub image_hosts: &'static [&'static str],
    pub max_page_bytes: usize,
    /// Recognises the site's other hosts, for a site that changes its address
    /// often. See [`Site::moved_host`].
    pub moves_to: Option<fn(&str) -> bool>,
}

/// A page that is only read is asked for once more when the connection drops
/// or the server stumbles; several of these sites do that at random.
pub(crate) const GET_ATTEMPTS: usize = 2;

/// The one HTTP client of every site.
pub(crate) fn client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                // Pages are canonical; refusing redirects keeps a hostile page
                // from bouncing a request to another host.
                .redirect(reqwest::redirect::Policy::none())
                .user_agent(UA)
                .connect_timeout(Duration::from_secs(8))
                .timeout(Duration::from_secs(30))
                .build()
                .map_err(|error| error.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

fn host_of(url: &reqwest::Url) -> Option<String> {
    url.host_str().map(|host| host.trim_end_matches('.').to_ascii_lowercase())
}

fn status_failure(name: &str, status: reqwest::StatusCode) -> RequestFailure {
    let message = format!("{name} request failed with HTTP {status}");
    if status.is_server_error() {
        RequestFailure::retryable(message)
    } else if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        RequestFailure::outage(message)
    } else {
        RequestFailure::permanent(message)
    }
}

/// How much of a refused page is read to tell why it was refused.
const REFUSAL_SAMPLE_BYTES: usize = 16 * 1024;

/// Why a page was refused: the site switched off by its web host, which no
/// wait or repeat will change, or an ordinary refusal.
fn refusal(name: &str, status: reqwest::StatusCode, start: &str) -> RequestFailure {
    if crate::providers::shared::host_shut_down(start) {
        RequestFailure::outage(format!("{name} {} (HTTP {status})", crate::providers::shared::SHUT_DOWN))
    } else {
        status_failure(name, status)
    }
}

/// Headers a browser sends when it opens a page. Ahwak TV answers `403` to
/// its watch and server pages without them.
fn navigation(request: reqwest::RequestBuilder, site: &'static str) -> reqwest::RequestBuilder {
    request
        .header("sec-fetch-dest", "document")
        .header("sec-fetch-mode", "navigate")
        .header("sec-fetch-site", site)
        .header("sec-fetch-user", "?1")
        .header("upgrade-insecure-requests", "1")
}

impl Site {
    /// Whether a page URL belongs to this site.
    pub fn owns(&self, url: &reqwest::Url) -> bool {
        plain_https(url)
            && host_of(url).is_some_and(|host| self.hosts.contains(&host.as_str()) || self.may_move_to(&host))
    }

    fn may_move_to(&self, host: &str) -> bool {
        self.moves_to.is_some_and(|known| known(host))
    }

    /// Where the site lives now, found by following the redirects of the page
    /// `from`. Only hosts the site itself recognises are followed: an address
    /// it gave up may lead anywhere.
    pub async fn moved_host(&self, from: &reqwest::Url) -> Option<String> {
        let mut url = from.clone();
        for _ in 0..MAX_MOVES {
            if !self.owns(&url) {
                return None;
            }
            let response = client().ok()?.get(url.clone()).header("accept", PAGE_TYPES).send().await.ok()?;
            if !response.status().is_redirection() {
                return if response.status().is_success() { host_of(&url) } else { None };
            }
            let location = response.headers().get("location")?.to_str().ok()?;
            url = url.join(location).ok()?;
        }
        None
    }

    /// Where one of the site's pages redirects to, when that is another of its
    /// pages; `None` when it does not redirect.
    pub async fn redirect_of(&self, url: &reqwest::Url) -> Result<Option<reqwest::Url>, String> {
        self.checked(url)?;
        let client = client()?;
        crate::provider_reliability::request_with_retry(self.id, GET_ATTEMPTS, || {
            let request = client.get(url.clone()).header("accept", PAGE_TYPES);
            async move {
                let response = request.send().await.map_err(|error| self.unanswered(&error))?;
                let status = response.status();
                if status.is_success() {
                    return Ok(None);
                }
                if !status.is_redirection() {
                    return Err(status_failure(self.name, status));
                }
                let target = response
                    .headers()
                    .get("location")
                    .and_then(|value| value.to_str().ok())
                    .and_then(|value| url.join(value).ok())
                    .ok_or_else(|| RequestFailure::permanent(self.layout_changed("a redirect", "an address")))?;
                self.checked(&target).map_err(RequestFailure::permanent)?;
                Ok(Some(target))
            }
        })
        .await
    }

    pub fn owns_image_host(&self, host: &str) -> bool {
        let host = host.trim_end_matches('.').to_ascii_lowercase();
        self.image_hosts.contains(&host.as_str()) || self.may_move_to(&host)
    }

    pub fn layout_changed(&self, flow: &str, expected: &str) -> String {
        format!("{} provider layout changed while parsing {flow}; expected {expected}.", self.name)
    }

    /// Why a request got no answer. One that took too long is not repeated:
    /// the person has waited long enough.
    pub(crate) fn unanswered(&self, error: &reqwest::Error) -> RequestFailure {
        let message = format!("{} request failed: {error}", self.name);
        if error.is_timeout() && !error.is_connect() {
            RequestFailure::outage(message)
        } else {
            RequestFailure::retryable(message)
        }
    }

    /// A page's text, read no further than the size limit.
    pub(crate) async fn read_body(&self, response: reqwest::Response) -> Result<String, RequestFailure> {
        let name = self.name;
        let max = self.max_page_bytes;
        if response.headers().contains_key("cf-mitigated") {
            return Err(RequestFailure::outage(format!(
                "{name} is behind a Cloudflare browser check right now"
            )));
        }
        if response.status() == reqwest::StatusCode::FORBIDDEN {
            let status = response.status();
            let mut response = response;
            let mut start = Vec::new();
            while start.len() < REFUSAL_SAMPLE_BYTES {
                match response.chunk().await {
                    Ok(Some(chunk)) => start.extend_from_slice(&chunk),
                    _ => break,
                }
            }
            return Err(refusal(name, status, &String::from_utf8_lossy(&start)));
        }
        if !response.status().is_success() {
            return Err(status_failure(name, response.status()));
        }
        if response.content_length().is_some_and(|length| length > max as u64) {
            return Err(RequestFailure::permanent(format!(
                "{name} response exceeds the {} MiB limit",
                max / (1024 * 1024)
            )));
        }
        let mut response = response;
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|error| {
            RequestFailure::retryable(format!("{name} response could not be read: {error}"))
        })? {
            body.extend_from_slice(&chunk);
            if body.len() > max {
                return Err(RequestFailure::permanent(format!(
                    "{name} response exceeds the {} MiB limit",
                    max / (1024 * 1024)
                )));
            }
        }
        Ok(String::from_utf8_lossy(&body).into_owned())
    }

    fn checked(&self, url: &reqwest::Url) -> Result<(), String> {
        if self.owns(url) {
            Ok(())
        } else {
            Err(format!("Unsupported {} request URL", self.name))
        }
    }

    /// Sends a request for one of the site's pages, and records how it went as
    /// provider health. `urls` are the addresses that must be the site's own.
    async fn page(
        &self,
        attempts: usize,
        urls: &[&reqwest::Url],
        request: impl Fn(&reqwest::Client) -> reqwest::RequestBuilder,
    ) -> Result<String, String> {
        crate::provider_reliability::request_with_retry(self.id, attempts, || {
            let request = urls
                .iter()
                .try_for_each(|url| self.checked(url))
                .and_then(|()| client())
                .map(&request);
            async move {
                let response = request
                    .map_err(RequestFailure::permanent)?
                    .send()
                    .await
                    .map_err(|error| self.unanswered(&error))?;
                self.read_body(response).await
            }
        })
        .await
    }

    /// GETs one of the site's pages.
    pub async fn get(&self, url: &reqwest::Url) -> Result<String, String> {
        self.page(GET_ATTEMPTS, &[url], |client| {
            navigation(client.get(url.clone()).header("accept", PAGE_TYPES), "none")
        })
        .await
    }

    /// GETs a page that only answers when it is opened from another page of
    /// the site (Ahwak's player page hides its servers otherwise).
    pub async fn get_with_referer(&self, url: &reqwest::Url, referer: &reqwest::Url) -> Result<String, String> {
        self.page(GET_ATTEMPTS, &[url, referer], |client| {
            navigation(
                client
                    .get(url.clone())
                    .header("accept", PAGE_TYPES)
                    .header("referer", referer.as_str()),
                "same-origin",
            )
        })
        .await
    }

    /// Where a page sends the browser next, when it redirects. The shared
    /// client never follows redirects, so a provider that renames an address
    /// can ask for the target itself.
    pub async fn redirect_target(&self, url: &reqwest::Url) -> Option<reqwest::Url> {
        self.checked(url).ok()?;
        let response = navigation(client().ok()?.get(url.clone()).header("accept", PAGE_TYPES), "none")
            .send()
            .await
            .ok()?;
        if !response.status().is_redirection() {
            return None;
        }
        let location = response.headers().get("location")?.to_str().ok()?;
        url.join(location).ok()
    }

    /// POSTs a form the way the site's own XHR does (same-site Referer and
    /// `X-Requested-With`). Sent once: a form is not known to be safe to repeat.
    pub async fn post_form(
        &self,
        url: &reqwest::Url,
        referer: &reqwest::Url,
        form: &[(&str, &str)],
    ) -> Result<String, String> {
        let body = form
            .iter()
            .map(|(key, value)| format!("{}={}", urlencoding::encode(key), urlencoding::encode(value)))
            .collect::<Vec<_>>()
            .join("&");
        let origin = format!("https://{}", host_of(referer).unwrap_or_default());
        self.page(1, &[url, referer], |client| {
            client
                .post(url.clone())
                .header("accept", "*/*")
                .header("x-requested-with", "XMLHttpRequest")
                .header("referer", referer.as_str())
                .header("origin", origin.as_str())
                .header("content-type", "application/x-www-form-urlencoded; charset=UTF-8")
                .body(body.clone())
        })
        .await
    }

    /// Fetches a poster from one of the site's image hosts, with
    /// the site as Referer (hotlink protection rejects the webview's own).
    pub async fn image(&self, value: &str) -> Result<super::ImageData, String> {
        let name = self.name;
        let url = reqwest::Url::parse(value).map_err(|_| format!("Unsupported {name} image URL"))?;
        if !plain_https(&url) || !host_of(&url).is_some_and(|host| self.owns_image_host(&host)) {
            return Err(format!("Unsupported {name} image URL"));
        }
        let referer = format!("https://{}/", self.hosts.first().copied().unwrap_or_default());
        let response = client()?
            .get(url)
            .header("referer", referer)
            .header("accept", "image/avif,image/webp,image/*,*/*;q=0.8")
            .send()
            .await
            .map_err(|error| format!("{name} image request failed: {error}"))?;
        read_image(name, response).await
    }
}

/// An image answer, read no further than the size limit.
pub(crate) async fn read_image(name: &str, mut response: reqwest::Response) -> Result<super::ImageData, String> {
    if !response.status().is_success() {
        return Err(format!("{name} image request failed with HTTP {}", response.status()));
    }
    let too_large = || format!("{name} image exceeds the {} MiB limit", IMAGE_MAX_BYTES / (1024 * 1024));
    if response.content_length().is_some_and(|length| length > IMAGE_MAX_BYTES as u64) {
        return Err(too_large());
    }
    let mime = response
        .headers()
        .get("content-type")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("image/jpeg")
        .to_owned();
    if !mime.to_ascii_lowercase().starts_with("image/") {
        return Err(format!("Unexpected {name} image content type: {mime}"));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|error| format!("{name} image response could not be read: {error}"))?
    {
        if bytes.len() + chunk.len() > IMAGE_MAX_BYTES {
            return Err(too_large());
        }
        bytes.extend_from_slice(&chunk);
    }
    if bytes.is_empty() {
        return Err(format!("{name} image response was empty"));
    }
    Ok((mime, bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SITE: Site = Site {
        id: "example",
        name: "Example",
        hosts: &["example.com", "www.example.com"],
        image_hosts: &["img.example.com"],
        max_page_bytes: 1024,
        moves_to: None,
    };

    fn url(value: &str) -> reqwest::Url {
        reqwest::Url::parse(value).unwrap()
    }

    #[tokio::test]
    async fn a_site_switched_off_by_its_host_says_so_once() {
        let notice = include_str!("../../tests/fixtures/site/host-blocked.html");
        let mut calls = 0;
        let error = crate::provider_reliability::request_with_retry("example-shut", GET_ATTEMPTS, || {
            calls += 1;
            async move { Err::<(), _>(refusal("Example", reqwest::StatusCode::FORBIDDEN, notice)) }
        })
        .await
        .unwrap_err();
        assert_eq!(calls, 1);
        assert!(error.contains(crate::providers::shared::SHUT_DOWN), "{error}");
        assert!(crate::providers::shared::for_people("Example", error).contains("shut down"));

        let plain = "<html><body><h1>403 Forbidden</h1></body></html>";
        let error = crate::provider_reliability::request_with_retry("example-refused", GET_ATTEMPTS, || async move {
            Err::<(), _>(refusal("Example", reqwest::StatusCode::FORBIDDEN, plain))
        })
        .await
        .unwrap_err();
        assert!(error.contains("HTTP 403") && !error.contains("shut down"), "{error}");
    }

    /// How many times a status is asked for, and whether it counts as a failure.
    async fn asked(id: &str, status: reqwest::StatusCode) -> (usize, u32) {
        let mut calls = 0;
        let _ = crate::provider_reliability::request_with_retry(id, GET_ATTEMPTS, || {
            calls += 1;
            async move { Err::<(), _>(status_failure("Example", status)) }
        })
        .await;
        (calls, crate::provider_reliability::health_snapshot(id, "Example").consecutive_failures)
    }

    #[tokio::test]
    async fn only_a_stumbling_server_is_asked_again() {
        use reqwest::StatusCode;

        assert_eq!(asked("site-500-test", StatusCode::INTERNAL_SERVER_ERROR).await, (2, 1));
        assert_eq!(asked("site-502-test", StatusCode::BAD_GATEWAY).await, (2, 1));
        assert_eq!(asked("site-429-test", StatusCode::TOO_MANY_REQUESTS).await, (1, 1));
        assert_eq!(asked("site-404-test", StatusCode::NOT_FOUND).await, (1, 0));
        assert_eq!(asked("site-400-test", StatusCode::BAD_REQUEST).await, (1, 0));
        assert_eq!(asked("site-403-test", StatusCode::FORBIDDEN).await, (1, 0));
    }

    #[tokio::test]
    async fn ordinary_not_found_responses_do_not_degrade_provider_health() {
        use crate::provider_reliability::{health_snapshot, request_with_retry, ProviderHealthState};

        let provider_id = "site-http-404-test";
        for _ in 0..5 {
            let error = request_with_retry(provider_id, 1, || async {
                Err::<(), _>(status_failure("Example", reqwest::StatusCode::NOT_FOUND))
            })
            .await
            .unwrap_err();
            assert!(error.contains("HTTP 404"));
        }
        let health = health_snapshot(provider_id, "Example");
        assert_eq!(health.status, ProviderHealthState::Unknown);
        assert_eq!(health.consecutive_failures, 0);
    }

    #[test]
    fn a_site_owns_only_its_exact_https_hosts() {
        assert!(SITE.owns(&url("https://example.com/movie/1")));
        assert!(SITE.owns(&url("https://WWW.example.com/")));
        for other in [
            "http://example.com/",
            "https://example.com:8443/",
            "https://user@example.com/",
            "https://evil-example.com/",
            "https://example.com.evil.test/",
            "https://sub.example.com/",
        ] {
            assert!(!SITE.owns(&url(other)), "{other}");
        }
        assert!(SITE.owns_image_host("img.example.com"));
        assert!(!SITE.owns_image_host("example.com"));
    }

    #[test]
    fn a_site_that_moves_owns_the_hosts_it_recognises() {
        fn moved(host: &str) -> bool {
            host == "example.net"
        }
        let site = Site { moves_to: Some(moved), ..SITE };
        assert!(site.owns(&url("https://example.net/movie/1")));
        assert!(site.owns_image_host("example.net"));
        assert!(!site.owns(&url("http://example.net/")));
        assert!(!site.owns(&url("https://example.org/")));
        assert!(!SITE.owns(&url("https://example.net/")));
    }
}
