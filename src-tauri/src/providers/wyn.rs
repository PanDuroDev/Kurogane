//! Ahwak TV (ahwaktv.net) provider adapter.
//!
//! The site changes its subdomain: `wyn`, `yam`, then `tye` by 2026-12-23,
//! and by 2026-12-30 every subdomain leads to the bare `ahwaktv.net`.
//! Paths and ids stay the same, so links the app hands out and saves keep one
//! host ([`HOST`]) and requests go to the address of today ([`LiveHost`]).
//!
//! Ahwak is a server-rendered Arabic site on the Echo/Medoo "ahwak" theme.
//! The site map, as of December 2026:
//!
//! - listings: `newvideos.php` (latest), `topvideos.php` (most viewed),
//!   `moslslat.php` (series) and `category.php?cat=<slug>&page=N&sortby=...`.
//!   Search is `search.php?keywords=QUERY`. Listings render
//!   `ul#pm-grid > li` cards; the home page also has a featured carousel.
//! - works: `view-serie.php?name=<slug>` (or `?id=<n>`) lists seasons in
//!   `.SeasonsBox` and episodes in `.SeasonsEpisodesMains`; `watch.php?vid=<ID>`
//!   is one video, either a series episode or a movie.
//! - playback is on `see.php?vid=<ID>`, which lists its servers as
//!   `li[data-embed-url]` tabs only when the request carries the watch page as
//!   Referer. Every server is a third-party iframe; the site exposes no direct
//!   stream URL.
//! - `watch.php` and `see.php` answer `403` unless the request carries browser
//!   navigation headers (`Sec-Fetch-Dest` and friends), as [`Site`] sends.
//! - some videos move to another id with a `301`; [`get_video`] follows that
//!   redirect and uses the new id for playback.
//!
//! The provider is on by default; `ANIME3RB_ENABLE_WYN_PROVIDER=0` hides it.
//! A missing listing or server container is treated as a layout change and
//! returned as an error instead of an empty result.

use crate::scrape::parsing::urls::plain_https;
use crate::providers::shared::{
    self, ascii_digit, clean_text, episode_items, first_attr, first_text, home_of, movie_item,
    offers_by_host,
};
use crate::providers::site::Site;
use crate::providers::{
    AdapterFuture, MediaKind, MediaWork, PlaybackItem, PlaybackOffer, ProviderAdapter,
    ProviderEntry,
};
use crate::scrape::parsing::sources::{PlaybackTarget, Source};
use crate::scrape::search_query::{arabic_spelling_variants, title_has_words};
use crate::scrape::{Anime, Card, Episode, EpisodeData, Home, Season};
use dom_query::{Document, Selection};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::future::Future;
use std::sync::{LazyLock, Mutex, OnceLock, RwLock};
use std::time::{Duration, Instant};
use tauri::AppHandle;

pub const WYN_PROVIDER_ID: &str = "wyn";
/// The host of every link the app hands out and saves, whatever the address is today.
const HOST: &str = "wyn.ahwaktv.net";
const BASE: &str = "https://wyn.ahwaktv.net";
/// The site's address when this version was written (2026-12-30). Starting
/// there spares each launch a redirect and a look at the front page.
const FIRST_LIVE_HOST: &str = "ahwaktv.net";
/// Leads to the current address, also once an earlier one is switched off.
const FRONT_DOOR: &str = "ahwaktv.net";
pub(crate) const ENABLE_FLAG: &str = "ANIME3RB_ENABLE_WYN_PROVIDER";

pub(crate) const SITE: Site = Site {
    id: WYN_PROVIDER_ID,
    name: "Ahwak TV",
    hosts: &[HOST],
    image_hosts: &[HOST],
    max_page_bytes: 4 * 1024 * 1024,
    moves_to: Some(is_own_host),
};

/// `ahwaktv.net` and its direct subdomains. The same name under another ending
/// may belong to anyone, so it is not followed.
fn is_own_host(host: &str) -> bool {
    matches!(
        host.split('.').collect::<Vec<_>>().as_slice(),
        ["ahwaktv", "net"] | [_, "ahwaktv", "net"]
    )
}

/// How long the last look for a new address is believed, so a page full of
/// failing requests looks only once.
const LOOK_AGAIN_AFTER: Duration = Duration::from_secs(30);
const LOOK_TIMEOUT: Duration = Duration::from_secs(8);
const PAGE_GONE: &str = "Ahwak TV no longer has this page. Try another provider.";

/// Where the site answers now.
struct LiveHost {
    host: RwLock<String>,
    /// When the address was last looked for in vain, and whether it answered.
    looked: tokio::sync::Mutex<Option<(Instant, bool)>>,
}

impl LiveHost {
    fn new(host: &str) -> Self {
        Self { host: RwLock::new(host.to_owned()), looked: tokio::sync::Mutex::new(None) }
    }

    fn get(&self) -> String {
        self.host
            .read()
            .map(|host| host.clone())
            .unwrap_or_else(|_| FIRST_LIVE_HOST.to_owned())
    }

    fn set(&self, host: String) {
        if let Ok(mut live) = self.host.write() {
            *live = host;
        }
    }

    /// Runs `request` at the current address, and once more at the new one when
    /// the site has moved. `whereabouts` says where a host leads, if it is the
    /// site's. A redirect while the address still answers means that only this
    /// page is gone: the site sends removed titles to its front page.
    async fn ask<T, R, RF, W, WF>(&self, request: R, whereabouts: W) -> Result<T, String>
    where
        R: Fn(String) -> RF,
        RF: Future<Output = Result<T, String>>,
        W: Fn(String) -> WF,
        WF: Future<Output = Option<String>>,
    {
        let asked = self.get();
        let error = match request(asked.clone()).await {
            Err(error) if was_redirected(&error) || was_unreachable(&error) => error,
            answer => return answer,
        };
        let redirected = was_redirected(&error);
        {
            // One look at a time; the others then find its answer.
            let mut looked = self.looked.lock().await;
            if self.get() == asked {
                let recent = looked.filter(|(at, _)| at.elapsed() < LOOK_AGAIN_AFTER);
                let answers = match recent {
                    Some((_, answers)) => answers,
                    None => {
                        let mut found = None;
                        if redirected {
                            found = whereabouts(asked.clone()).await;
                        }
                        if found.is_none() {
                            found = whereabouts(FRONT_DOOR.to_owned()).await;
                        }
                        match found {
                            Some(host) if host != asked => {
                                self.set(host);
                                *looked = None;
                                false
                            }
                            found => {
                                *looked = Some((Instant::now(), found.is_some()));
                                found.is_some()
                            }
                        }
                    }
                };
                if self.get() == asked {
                    return Err(if redirected && answers { PAGE_GONE.to_owned() } else { error });
                }
            }
        }
        request(self.get())
            .await
            .map_err(|error| if was_redirected(&error) { PAGE_GONE.to_owned() } else { error })
    }
}

static LIVE: LazyLock<LiveHost> = LazyLock::new(|| LiveHost::new(FIRST_LIVE_HOST));

/// How [`Site`] words a redirect, which it never follows.
fn was_redirected(error: &str) -> bool {
    error.contains("HTTP 3")
}

/// How reqwest words a request that got no answer.
fn was_unreachable(error: &str) -> bool {
    error.contains("error sending request")
}

/// The same page at `host`.
fn at_host(url: &reqwest::Url, host: &str) -> Result<reqwest::Url, String> {
    let mut url = url.clone();
    url.set_host(Some(host)).map_err(|error| error.to_string())?;
    Ok(url)
}

async fn whereabouts(host: String) -> Option<String> {
    let front = reqwest::Url::parse(&format!("https://{host}/")).ok()?;
    tokio::time::timeout(LOOK_TIMEOUT, SITE.moved_host(&front)).await.ok()?
}

async fn get(url: &reqwest::Url) -> Result<String, String> {
    LIVE.ask(|host| async move { SITE.get(&at_host(url, &host)?).await }, whereabouts).await
}

async fn get_with_referer(url: &reqwest::Url, referer: &reqwest::Url) -> Result<String, String> {
    LIVE.ask(
        |host| async move {
            SITE.get_with_referer(&at_host(url, &host)?, &at_host(referer, &host)?).await
        },
        whereabouts,
    )
    .await
}

/// The video a redirect from `vid`'s page leads to: the site gives some videos
/// a new id and sends the old one there.
fn renamed_to(vid: &str, location: &str) -> Option<String> {
    match page(location)?.0 {
        Page::Watch(new) if new != vid => Some(new),
        _ => None,
    }
}

async fn new_video_id(vid: &str) -> Option<String> {
    let url = at_host(&watch_url(vid)?, &LIVE.get()).ok()?;
    let location = SITE.redirect_target(&url).await?;
    renamed_to(vid, location.as_str())
}

/// A video's page, and the id the site knows the video by now.
async fn get_video(vid: &str) -> Result<(String, String), String> {
    let watch = |vid: &str| watch_url(vid).ok_or_else(|| "Unsupported Ahwak TV request URL".to_owned());
    let mut vid = vid.to_owned();
    let mut answer = get(&watch(&vid)?).await;
    if answer.as_ref().is_err_and(|error| error == PAGE_GONE)
        && let Some(new) = new_video_id(&vid).await
    {
        answer = get(&watch(&new)?).await;
        vid = new;
    }
    answer.map(|html| (vid, html))
}

/// The page of a work, whichever kind it is.
async fn get_work_page(page: &Page, url: &reqwest::Url) -> Result<String, String> {
    match page {
        Page::Serie(_) => get(url).await,
        Page::Watch(vid) => get_video(vid).await.map(|(_, html)| html),
    }
}

/// The browse types besides categories.
const TYPES: [(&str, &str); 3] = [
    ("latest", "Latest episodes"),
    ("top", "Most viewed"),
    ("series", "Series"),
];

/// The theme's category sort links, in the order the site shows them.
const SORTS: [(&str, &str); 4] = [
    ("date", "Latest"),
    ("views", "Views"),
    ("rating", "Rating"),
    ("title", "Title"),
];

fn layout_changed(flow: &'static str, expected: &'static str) -> String {
    SITE.layout_changed(flow, expected)
}

/// Every digit in `value` as one number, Arabic-Indic digits included.
fn digits(value: &str) -> Option<u32> {
    let number: String = value.chars().filter_map(ascii_digit).collect();
    number.parse().ok()
}

/// The episode number written after the last "الحلقة" in a card title.
fn episode_number(title: &str) -> Option<u32> {
    let (_, rest) = title.rsplit_once("الحلقة")?;
    let number: String = rest
        .chars()
        .skip_while(|character| ascii_digit(*character).is_none())
        .map_while(ascii_digit)
        .collect();
    number.parse().ok().filter(|number| *number > 0)
}

/// A link on the site, written with [`HOST`] whichever of its addresses it
/// names: pages mix the current address with earlier ones.
fn site_url(value: &str) -> Option<reqwest::Url> {
    let mut parsed = reqwest::Url::parse(BASE).ok()?.join(value).ok()?;
    if !plain_https(&parsed) || !parsed.host_str().is_some_and(is_own_host) {
        return None;
    }
    parsed.set_host(Some(HOST)).ok()?;
    Some(parsed)
}

/// Series identity: `?name=<slug>` and `?id=<n>` address the same page but
/// have no canonical link, so each URL form keeps its own work id.
#[derive(Clone, Debug, PartialEq, Eq)]
enum SerieKey {
    Name(String),
    Id(String),
}

impl SerieKey {
    fn work_id(&self) -> String {
        match self {
            Self::Name(name) => format!("{WYN_PROVIDER_ID}:series:{}", urlencoding::encode(name)),
            Self::Id(id) => format!("{WYN_PROVIDER_ID}:series:id-{id}"),
        }
    }

    fn url(&self) -> String {
        match self {
            Self::Name(name) => format!("{BASE}/view-serie.php?name={}", urlencoding::encode(name)),
            Self::Id(id) => format!("{BASE}/view-serie.php?id={id}"),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Page {
    Serie(SerieKey),
    Watch(String),
}

/// Most series are named in Arabic. The same letters are accepted by
/// `WYN_SERIES_NAME` in src/lib/provider-definitions.ts.
fn serie_name(value: &str) -> bool {
    (1..=160).contains(&value.chars().count())
        && value.chars().all(|character| {
            character.is_ascii_alphanumeric()
                || matches!(
                    character,
                    '-' | '_'
                        | '\u{00C0}'..='\u{024F}'
                        | '\u{0600}'..='\u{06FF}'
                        | '\u{0750}'..='\u{077F}'
                )
        })
}

fn video_id(value: &str) -> bool {
    (4..=40).contains(&value.len())
        && value.chars().all(|character| character.is_ascii_alphanumeric())
}

fn watch_url(vid: &str) -> Option<reqwest::Url> {
    site_url(&format!("{BASE}/watch.php?vid={vid}"))
}

fn see_url(vid: &str) -> Option<reqwest::Url> {
    site_url(&format!("{BASE}/see.php?vid={vid}"))
}

/// The work page a URL names, plus its canonical form.
fn page(value: &str) -> Option<(Page, reqwest::Url)> {
    let parsed = site_url(value)?;
    let query: Vec<(String, String)> = parsed
        .query_pairs()
        .map(|(key, value)| (key.into_owned(), value.into_owned()))
        .collect();
    let [pair] = query.as_slice() else {
        return None;
    };
    match parsed.path() {
        "/watch.php" => {
            if pair.0 != "vid" || !video_id(&pair.1) {
                return None;
            }
            Some((Page::Watch(pair.1.clone()), watch_url(&pair.1)?))
        }
        "/view-serie.php" => {
            if pair.0 == "name" {
                if !serie_name(&pair.1) {
                    return None;
                }
                let key = SerieKey::Name(pair.1.clone());
                let url = site_url(&key.url())?;
                return Some((Page::Serie(key), url));
            }
            if pair.0 != "id"
                || !(1..=10).contains(&pair.1.len())
                || !pair.1.chars().all(|character| character.is_ascii_digit())
            {
                return None;
            }
            let key = SerieKey::Id(pair.1.clone());
            let url = site_url(&key.url())?;
            Some((Page::Serie(key), url))
        }
        _ => None,
    }
}

/// The card's own anchor. The theme also links a login modal from each card.
fn card_link(item: &Selection<'_>) -> Option<(reqwest::Url, String)> {
    let mut first = None;
    for anchor in item.select("a[href]").iter() {
        let Some(href) = anchor.attr("href") else {
            continue;
        };
        let Some(url) = site_url(&href) else {
            continue;
        };
        if !matches!(url.path(), "/watch.php" | "/view-serie.php") || page(url.as_str()).is_none() {
            continue;
        }
        let title = anchor
            .attr("title")
            .map(|value| clean_text(&value))
            .filter(|value| !value.is_empty())
            .or_else(|| {
                let text = clean_text(&anchor.text().to_string());
                (!text.is_empty()).then_some(text)
            });
        if let Some(title) = title {
            return Some((url, title));
        }
        first.get_or_insert(url);
    }
    let url = first?;
    let name = item
        .select("h3 a")
        .iter()
        .map(|node| clean_text(&node.text().to_string()))
        .find(|text| !text.is_empty())?;
    Some((url, name))
}

fn card_image(item: &Selection<'_>) -> String {
    item.select("img[data-echo]")
        .iter()
        .find_map(|img| img.attr("data-echo").map(|value| value.to_string()))
        .or_else(|| {
            item.select("img[src]")
                .iter()
                .find_map(|img| img.attr("src").map(|value| value.to_string()))
                .filter(|src| !src.contains("echo-lzld"))
        })
        .and_then(|value| picture(value.trim()))
        .unwrap_or_default()
}

/// A picture of the title itself; the theme's "no thumbnail" file is none.
fn picture(value: &str) -> Option<String> {
    site_url(value)
        .filter(|url| url.path().starts_with("/uploads/"))
        .map(|url| url.to_string())
}

fn card_from_item(item: &Selection<'_>) -> Option<Card> {
    let (url, name) = card_link(item)?;
    let target = page(url.as_str())?.0;
    let episode = match target {
        Page::Watch(_) => episode_number(&name),
        Page::Serie(_) => None,
    };
    Some(Card {
        name,
        url: url.to_string(),
        image: card_image(item),
        episode,
    })
}

fn dedupe(cards: Vec<Card>) -> Vec<Card> {
    let mut seen = HashSet::new();
    cards
        .into_iter()
        .filter(|card| seen.insert(card.url.clone()))
        .collect()
}

fn cards_in(container: &Selection<'_>) -> Vec<Card> {
    container
        .select("li")
        .iter()
        .filter_map(|item| card_from_item(&item))
        .collect()
}

/// Every title card of a page, for when the list around them was renamed.
fn loose_cards(document: &Document) -> Vec<Card> {
    document
        .select(".thumbnail")
        .iter()
        .filter_map(|item| card_from_item(&item))
        .collect()
}

/// Whether the page says it has nothing to list, as an empty category or a page
/// past the end does ("لا توجد اى ملفات بهذا التصنيف"), instead of a grid.
fn says_nothing_here(document: &Document) -> bool {
    document.select("p, div.alert, h3, h4").iter().any(|block| {
        let text = block.text();
        text.contains("لا توجد") && (text.contains("ملفات") || text.contains("نتائج"))
    })
}

/// Cards from the first listing container the page uses. The theme keeps the
/// id on browse pages and omits it on the home page's shelves.
fn listing_cards(html: &str, flow: &'static str) -> Result<Vec<Card>, String> {
    let document = Document::from(html);
    let containers: Vec<Selection<'_>> = document
        .select("ul#pm-grid, ul.pm-ul-browse-videos")
        .iter()
        .collect();
    if containers.is_empty() {
        let cards = dedupe(loose_cards(&document));
        if cards.is_empty() && says_nothing_here(&document) {
            return Ok(Vec::new());
        }
        if cards.is_empty() {
            return Err(layout_changed(flow, "a pm-grid video list"));
        }
        return Ok(cards);
    }
    Ok(dedupe(
        containers
            .iter()
            .flat_map(|container| cards_in(container))
            .collect(),
    ))
}

fn parse_video(vid: &str, html: &str) -> Result<MediaWork, String> {
    let document = Document::from(html);
    let title = first_text(&document, &["h1[itemprop='name']", "h1.title", "h1"])
        .ok_or_else(|| layout_changed("watch", "a video title in h1"))?;
    let image = first_attr(&document, "link[itemprop='thumbnailUrl']", "href")
        .or_else(|| first_attr(&document, "meta[property='og:image']", "content"))
        .and_then(|value| picture(&value))
        .unwrap_or_default();
    let description = first_attr(&document, "meta[itemprop='description']", "content")
        .or_else(|| first_attr(&document, "meta[name='description']", "content"))
        .map(|value| clean_text(&value))
        .unwrap_or_default();
    Ok(MediaWork {
        id: format!("{WYN_PROVIDER_ID}:video:{vid}"),
        provider: WYN_PROVIDER_ID.to_owned(),
        kind: MediaKind::Movie,
        title,
        url: watch_url(vid)
            .map(|url| url.to_string())
            .unwrap_or_else(|| format!("{BASE}/watch.php?vid={vid}")),
        image,
        description,
        genres: Vec::new(),
    })
}

/// The series page a watch page belongs to, when it is an episode.
fn series_of(document: &Document) -> Option<(SerieKey, reqwest::Url)> {
    let href = first_attr(document, ".pm-series-brief a.pm-poster-img", "href")
        .or_else(|| first_attr(document, ".pm-series-brief a[href*='view-serie.php']", "href"))?;
    match page(&href)? {
        (Page::Serie(key), url) => Some((key, url)),
        (Page::Watch(_), _) => None,
    }
}

fn season_number(container: &Selection<'_>, index: usize) -> u32 {
    container
        .attr("id")
        .and_then(|id| digits(&id))
        .unwrap_or(index as u32 + 1)
}

fn season_title(document: &Document, container: &Selection<'_>, number: u32) -> String {
    let label = container.attr("id").and_then(|id| {
        let pattern = format!("'{id}'");
        document
            .select(".SeasonsBox button.tablinks[onclick]")
            .iter()
            .find(|button| {
                button
                    .attr("onclick")
                    .is_some_and(|onclick| onclick.contains(&pattern))
            })
            .map(|button| clean_text(&button.text().to_string()))
            .filter(|label| !label.is_empty())
    });
    label.unwrap_or_else(|| format!("Season {number}"))
}

fn series_episodes(
    document: &Document,
    work_id: &str,
) -> Result<(Vec<Episode>, Vec<Season>), String> {
    if !document.select(".SeasonsEpisodesMains").exists() {
        return Err(layout_changed(
            "series",
            "a SeasonsEpisodesMains episode list",
        ));
    }
    let tabs: Vec<Selection<'_>> = document
        .select(".SeasonsEpisodesMains .tabcontent")
        .iter()
        .collect();
    let containers = if tabs.is_empty() {
        document
            .select(".SeasonsEpisodesMains ul#pm-grid")
            .iter()
            .collect::<Vec<_>>()
    } else {
        tabs
    };
    let mut episodes: Vec<Episode> = Vec::new();
    for (index, container) in containers.iter().enumerate() {
        let season = season_number(container, index);
        let title = season_title(document, container, season);
        for item in container.select("li").iter() {
            let Some((url, name)) = card_link(&item) else {
                continue;
            };
            if !matches!(page(url.as_str()), Some((Page::Watch(_), _))) {
                continue;
            }
            let number = episode_number(&name).unwrap_or_else(|| {
                episodes
                    .iter()
                    .filter(|episode| episode.season_number == Some(season))
                    .count() as u32
                    + 1
            });
            if episodes
                .iter()
                .any(|episode| episode.season_number == Some(season) && episode.number == number)
            {
                continue;
            }
            episodes.push(Episode {
                id: format!("{work_id}:s{season}e{number}"),
                number,
                name,
                url: url.to_string(),
                season_id: Some(format!("{work_id}:season:{season}")),
                season_number: Some(season),
                season_title: Some(title.clone()),
            });
        }
    }
    episodes.sort_by_key(|episode| (episode.season_number, episode.number));
    let seasons = seasons_from(work_id, &episodes);
    Ok((episodes, seasons))
}

fn seasons_from(work_id: &str, episodes: &[Episode]) -> Vec<Season> {
    let mut seasons: Vec<Season> = Vec::new();
    for episode in episodes {
        let number = episode.season_number.unwrap_or(1);
        match seasons.iter_mut().find(|season| season.number == number) {
            Some(season) => season.episodes.push(episode.clone()),
            None => seasons.push(Season {
                id: format!("{work_id}:season:{number}"),
                number,
                title: episode
                    .season_title
                    .clone()
                    .unwrap_or_else(|| format!("Season {number}")),
                episodes: vec![episode.clone()],
            }),
        }
    }
    seasons.sort_by_key(|season| season.number);
    seasons
}

fn parse_series(
    key: &SerieKey,
    html: &str,
) -> Result<(MediaWork, Vec<Episode>, Vec<Season>), String> {
    let document = Document::from(html);
    let title = first_text(&document, &[".pm-series-meta h1.title", "h1.title"])
        .ok_or_else(|| layout_changed("series", "a series title in h1.title"))?;
    let image = first_attr(&document, ".pm-poster-img img", "src")
        .and_then(|value| picture(&value))
        .or_else(|| first_attr(&document, "meta[property='og:image']", "content").and_then(|value| picture(&value)))
        .or_else(|| {
            // A series without a poster borrows its first episode's picture.
            document
                .select(".SeasonsEpisodesMains li")
                .iter()
                .map(|item| card_image(&item))
                .find(|image| !image.is_empty())
        })
        .unwrap_or_default();
    let description = first_text(
        &document,
        &[
            ".pm-series-description .description",
            ".pm-series-description",
        ],
    )
    .unwrap_or_default();
    let work = MediaWork {
        id: key.work_id(),
        provider: WYN_PROVIDER_ID.to_owned(),
        kind: MediaKind::Series,
        title,
        url: key.url(),
        image,
        description,
        genres: Vec::new(),
    };
    let (episodes, seasons) = series_episodes(&document, &work.id)?;
    Ok((work, episodes, seasons))
}

/// The servers of a `see.php` page as (label, URL). An episode with a single
/// server has no tabs, only the player itself.
fn server_links(document: &Document) -> Vec<(String, String)> {
    let mut links: Vec<(String, String)> = Vec::new();
    for item in document.select("[data-embed-url]").iter() {
        let Some(value) = item.attr("data-embed-url") else {
            continue;
        };
        let label = ["a strong", "a"]
            .iter()
            .find_map(|selector| {
                item.select(selector)
                    .iter()
                    .map(|node| clean_text(&node.text().to_string()))
                    .find(|label| !label.is_empty())
            })
            .unwrap_or_default();
        let value = value.trim().to_owned();
        if !links.iter().any(|(_, known)| *known == value) {
            links.push((label, value));
        }
    }
    if links.is_empty() {
        if let Some(value) = first_attr(document, "#Playerholder iframe[src], .embedded-video iframe[src]", "src") {
            links.push((String::new(), value));
        }
    }
    links
}

fn embed_url(value: &str) -> Option<reqwest::Url> {
    let value = if value.starts_with("//") { format!("https:{value}") } else { value.to_owned() };
    reqwest::Url::parse(&value)
        .ok()
        .map(crate::scrape::parsing::urls::without_www)
}

/// "vidspeed.org" -> "Vidspeed".
fn host_label(host: &str) -> String {
    let name = host.split('.').next().unwrap_or(host);
    let mut letters = name.chars();
    letters
        .next()
        .map(|first| first.to_uppercase().chain(letters).collect())
        .unwrap_or_else(|| "Server".to_owned())
}

fn sources_from_servers(document: &Document) -> Result<Vec<Source>, String> {
    let mut sources = Vec::new();
    let mut skipped = Vec::new();
    for (label, value) in server_links(document) {
        let Some(url) = embed_url(&value) else {
            skipped.push(label);
            continue;
        };
        let host = url.host_str().unwrap_or_default().to_owned();
        let label = if label.is_empty() { host_label(&host) } else { label };
        let value = url.to_string();
        let Some(provider) = crate::scrape::parsing::urls::embedded_player_provider(&value) else {
            skipped.push(label);
            continue;
        };
        sources.push(Source {
            label: label.clone(),
            res: None,
            premium: false,
            src: value.clone(),
            provider_id: WYN_PROVIDER_ID.to_owned(),
            server_id: host,
            server_name: label,
            target: PlaybackTarget::Embed {
                url: value,
                provider: provider.to_owned(),
            },
            mime: None,
            headers: BTreeMap::new(),
            referer: Some(format!("https://{}/", LIVE.get())),
            subtitles: Vec::new(),
            audio_tracks: Vec::new(),
            transcript: None,
            proxied: false,
        });
    }
    if sources.is_empty() {
        if skipped.is_empty() {
            return Err(layout_changed("playback", "a see.php server tab"));
        }
        return Err(format!(
            "Ahwak TV only has servers the app can't play for this title ({}). Try another provider.",
            skipped.join(", ")
        ));
    }
    Ok(sources)
}

fn site_page(file: &str, params: &[(&str, String)]) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(&format!("{BASE}/{file}"))
        .map_err(|error| format!("Unsupported Ahwak TV request URL: {error}"))?;
    if !params.is_empty() {
        url.query_pairs_mut()
            .extend_pairs(params.iter().map(|(key, value)| (*key, value.as_str())));
    }
    Ok(url)
}

/// What the episodes of one series share in a listing: the title before the
/// episode marker, without its season, dubbed and subtitled apart.
fn series_group(name: &str) -> Option<String> {
    let (before, _) = name.split_once("الحلقة")?;
    let base = clean_text(before.split("الموسم").next().unwrap_or(before));
    if base.is_empty() {
        return None;
    }
    Some(if name.contains("مدبلج") { format!("{base} مدبلج") } else { base })
}

/// The series an episode's watch page names, as a card.
fn series_card(watch_html: &str, episode: &Card) -> Option<Card> {
    let document = Document::from(watch_html);
    let (_, url) = series_of(&document)?;
    let name = first_text(&document, &[".pm-series-meta h1.title"])?;
    let image = first_attr(&document, ".pm-poster-img img", "src")
        .and_then(|value| picture(&value))
        .unwrap_or_else(|| episode.image.clone());
    Some(Card { name, url: url.to_string(), image, episode: None })
}

/// Puts each series where its first episode was. Episodes whose series is not
/// known stay, so nothing the site found gets lost.
fn group_episodes(cards: Vec<Card>, series: &HashMap<String, Card>) -> Vec<Card> {
    dedupe(
        cards
            .into_iter()
            .map(|card| match series_group(&card.name).and_then(|group| series.get(&group)) {
                Some(found) => found.clone(),
                None => card,
            })
            .collect(),
    )
}

/// Series looked up by earlier searches; typing a title asks again and again.
fn known_series() -> &'static Mutex<HashMap<String, Card>> {
    static KNOWN: OnceLock<Mutex<HashMap<String, Card>>> = OnceLock::new();
    KNOWN.get_or_init(Default::default)
}

const MAX_KNOWN_SERIES: usize = 512;
const MAX_SERIES_LOOKUPS: usize = 12;
/// For all the lookups of one answer together: they only tidy it up.
const SERIES_LOOKUP_TIMEOUT: Duration = Duration::from_secs(6);

/// The site's search lists single episodes, fifty a page, so one series fills
/// the results. Each group's first episode says which series it belongs to.
async fn series_of_episodes(cards: &[Card]) -> HashMap<String, Card> {
    let mut found = HashMap::new();
    let mut wanted: Vec<(String, Card)> = Vec::new();
    for card in cards {
        let Some(group) = series_group(&card.name) else { continue };
        if found.contains_key(&group) || wanted.iter().any(|(name, _)| *name == group) {
            continue;
        }
        match known_series().lock().ok().and_then(|known| known.get(&group).cloned()) {
            Some(series) => {
                found.insert(group, series);
            }
            None if wanted.len() < MAX_SERIES_LOOKUPS => wanted.push((group, card.clone())),
            None => {}
        }
    }
    let deadline = tokio::time::Instant::now() + SERIES_LOOKUP_TIMEOUT;
    let lookups = wanted
        .into_iter()
        .map(|(group, card)| async move {
            let Page::Watch(vid) = page(&card.url)?.0 else { return None };
            let (_, html) = tokio::time::timeout_at(deadline, get_video(&vid)).await.ok()?.ok()?;
            series_card(&html, &card).map(|series| (group, series))
        })
        .collect();
    let looked_up = shared::parallel(lookups).await;
    for (group, series) in looked_up.into_iter().flatten().flatten() {
        if let Ok(mut known) = known_series().lock() {
            if known.len() >= MAX_KNOWN_SERIES {
                known.clear();
            }
            known.insert(group.clone(), series.clone());
        }
        found.insert(group, series);
    }
    found
}

async fn search_pages(query: &str) -> Result<Vec<Card>, String> {
    let first = site_page("search.php", &[("keywords", query.to_owned())])?;
    let second = site_page("search.php", &[("keywords", query.to_owned()), ("page", "2".to_owned())])?;
    let (first, second) = tokio::join!(get(&first), get(&second));
    let mut cards = listing_cards(&first?, "search")?;
    // The second page is a bonus: a title with many episodes fills the first.
    cards.extend(second.ok().and_then(|html| listing_cards(&html, "search").ok()).unwrap_or_default());
    Ok(dedupe(cards))
}

fn names_query(query: &str, cards: &[Card]) -> bool {
    cards.iter().any(|card| title_has_words(query, &card.name))
}

/// The spellings worth asking for as well. The site matches any one word and
/// tells ه from ة, so "مسلسل مدرسه النخبه" brings fifty other series and not
/// that one. An answer without any card is asked again by the search command.
fn other_spellings(query: &str, cards: &[Card]) -> Vec<String> {
    if cards.is_empty() || names_query(query, cards) {
        return Vec::new();
    }
    arabic_spelling_variants(query)
}

async fn fetch_search(query: &str) -> Result<Vec<Card>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    if query.chars().count() > 200 {
        return Err("Ahwak TV search query is too long".to_owned());
    }
    let mut cards = search_pages(query).await?;
    for spelling in other_spellings(query, &cards) {
        if let Ok(mut found) = search_pages(&spelling).await
            && names_query(query, &found)
        {
            found.append(&mut cards);
            cards = dedupe(found);
            break;
        }
    }
    let series = series_of_episodes(&cards).await;
    Ok(group_episodes(cards, &series))
}

async fn fetch_browse(
    page: u32,
    genre: Option<String>,
    catalog_type: Option<String>,
    sort_value: Option<String>,
) -> Result<crate::scrape::BrowseResult, String> {
    let page = page.max(1);
    let mut sort_options = Vec::new();
    let mut selected_sort = None;
    let mut params = Vec::new();
    let file = if let Some(genre) = genre {
        if !genre
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '-' | '_'))
        {
            return Err("Unsupported Ahwak TV genre filter".to_owned());
        }
        params.push(("cat", genre));
        if let Some(requested) = sort_value {
            let Some((sort, _)) = SORTS
                .iter()
                .find(|(value, _)| *value == requested.as_str())
            else {
                return Err("Unsupported Ahwak TV sort".to_owned());
            };
            params.push(("sortby", (*sort).to_owned()));
            selected_sort = Some((*sort).to_owned());
        }
        sort_options = SORTS
            .iter()
            .map(|(value, label)| crate::scrape::BrowseSortOption {
                value: (*value).to_owned(),
                label: (*label).to_owned(),
            })
            .collect();
        "category.php"
    } else {
        match catalog_type.as_deref() {
            Some("top") => "topvideos.php",
            Some("series") => "moslslat.php",
            _ => "newvideos.php",
        }
    };
    if page > 1 {
        params.push(("page", page.to_string()));
    }
    let url = site_page(file, &params)?;
    let html = get(&url).await?;
    let items = listing_cards(&html, "browse")?;
    Ok(crate::scrape::BrowseResult {
        items,
        sort_options,
        selected_sort,
        ascending: None,
    })
}

async fn fetch_filters() -> Result<crate::scrape::BrowseFilterOptions, String> {
    let url = site_url(BASE).ok_or_else(|| "Unsupported Ahwak TV request URL".to_owned())?;
    let html = get(&url).await?;
    let document = Document::from(html.as_str());
    let mut genres = Vec::new();
    for anchor in document.select("#myNavmenu a[href]").iter() {
        let Some(href) = anchor.attr("href") else {
            continue;
        };
        let Some(url) = site_url(&href) else {
            continue;
        };
        if url.path() != "/category.php" {
            continue;
        }
        let Some(value) = url
            .query_pairs()
            .find(|(key, _)| key == "cat")
            .map(|(_, value)| value.into_owned())
        else {
            continue;
        };
        let label = clean_text(&anchor.text().to_string());
        if value.is_empty() || label.is_empty() {
            continue;
        }
        if !genres
            .iter()
            .any(|genre: &crate::scrape::BrowseFilterOption| genre.value == value)
        {
            genres.push(crate::scrape::BrowseFilterOption { value, label });
        }
    }
    if genres.is_empty() {
        return Err(layout_changed(
            "browse filters",
            "category links in #myNavmenu",
        ));
    }
    Ok(crate::scrape::BrowseFilterOptions {
        genres,
        types: TYPES
            .iter()
            .map(|(value, label)| crate::scrape::BrowseFilterOption {
                value: (*value).to_owned(),
                label: (*label).to_owned(),
            })
            .collect(),
    })
}

async fn fetch_home() -> Result<Home, String> {
    let home_url = site_url(BASE).ok_or_else(|| "Unsupported Ahwak TV request URL".to_owned())?;
    let series_url = site_page("moslslat.php", &[])?;
    let (home_html, series_html) = tokio::join!(get(&home_url), get(&series_url));
    let front = home_html.map(|home_html| {
        let document = Document::from(home_html.as_str());
        let featured = document
            .select("ul#pm-carousel_featuredlist")
            .iter()
            .next()
            .map(|carousel| cards_in(&carousel))
            .unwrap_or_default();
        let latest = document
            .select("ul.pm-ul-browse-videos, ul#pm-grid")
            .iter()
            .next()
            .map(|container| cards_in(&container))
            .unwrap_or_else(|| loose_cards(&document));
        (featured, latest)
    });
    let (featured, latest, front_error) = match front {
        Ok((featured, latest)) => (featured, latest, None),
        Err(error) => (Vec::new(), Vec::new(), Some(error)),
    };
    let series = series_html.and_then(|html| listing_cards(&html, "series"));
    let featured = dedupe(featured);
    let latest = dedupe(latest);
    let mut episode_cards = featured.clone();
    episode_cards.extend(latest.iter().cloned());
    let series_by_episode = series_of_episodes(&episode_cards).await;
    let featured = group_episodes(featured, &series_by_episode);
    let latest = group_episodes(latest, &series_by_episode);
    home_of(
        vec![
            ("Featured", Ok(featured)),
            ("Latest episodes", front_error.map_or(Ok(latest), Err)),
            ("Series", series),
        ],
        || layout_changed("home", "a featured or latest rail"),
    )
}

async fn fetch_anime(url: &str) -> Result<Anime, String> {
    let (page, canonical) = page(url).ok_or_else(|| "Unsupported Ahwak TV work URL".to_owned())?;
    let html = get_work_page(&page, &canonical).await?;
    match page {
        Page::Serie(key) => series_anime(&key, &html),
        Page::Watch(vid) => {
            let series = {
                let document = Document::from(html.as_str());
                series_of(&document)
            };
            if let Some((key, url)) = series {
                let series_html = get(&url).await?;
                return series_anime(&key, &series_html);
            }
            let work = parse_video(&vid, &html)?;
            let playback_item = movie_item(&work);
            Ok(Anime {
                name: work.title.clone(),
                work,
                episodes: Vec::new(),
                seasons: Vec::new(),
                playback_item: Some(playback_item),
                related: Vec::new(),
            })
        }
    }
}

fn series_anime(key: &SerieKey, html: &str) -> Result<Anime, String> {
    let (work, episodes, seasons) = parse_series(key, html)?;
    Ok(Anime {
        name: work.title.clone(),
        work,
        episodes,
        seasons,
        playback_item: None,
        related: Vec::new(),
    })
}

async fn fetch_episode(url: &str) -> Result<EpisodeData, String> {
    let Some((Page::Watch(vid), _)) = page(url) else {
        return Err("Unsupported Ahwak TV playback URL".to_owned());
    };
    let (vid, html) = get_video(&vid).await?;
    let watch = watch_url(&vid).ok_or_else(|| "Unsupported Ahwak TV playback URL".to_owned())?;
    let poster = {
        let document = Document::from(html.as_str());
        first_attr(&document, "link[itemprop='thumbnailUrl']", "href")
            .or_else(|| first_attr(&document, "meta[property='og:image']", "content"))
            .or_else(|| first_attr(&document, ".pm-series-brief .pm-poster-img img", "src"))
            .and_then(|value| picture(&value))
            .unwrap_or_default()
    };
    let see = see_url(&vid).ok_or_else(|| "Unsupported Ahwak TV playback URL".to_owned())?;
    let see_html = get_with_referer(&see, &watch).await?;
    let sources = {
        let see_document = Document::from(see_html.as_str());
        sources_from_servers(&see_document)?
    };
    let watch = at_host(&watch, &LIVE.get())?;
    let sources = crate::providers::embeds::prefer_own_player(sources, watch.as_str()).await;
    if sources.is_empty() {
        return Err("Ahwak TV no longer has a working video for this title. Try another provider.".to_owned());
    }
    Ok(EpisodeData {
        sources,
        poster,
        thumbs: String::new(),
        thumbnail_page: String::new(),
        transcript: None,
    })
}

async fn fetch_work(url: &str) -> Result<MediaWork, String> {
    let (page, canonical) = page(url).ok_or_else(|| "Unsupported Ahwak TV work URL".to_owned())?;
    let html = get_work_page(&page, &canonical).await?;
    match page {
        Page::Serie(key) => parse_series(&key, &html).map(|(work, _, _)| work),
        Page::Watch(vid) => parse_video(&vid, &html),
    }
}

async fn build_playback_items(work: &MediaWork) -> Result<Vec<PlaybackItem>, String> {
    if work.kind != MediaKind::Series {
        return Ok(vec![movie_item(work)]);
    }
    let Some((Page::Serie(key), url)) = page(&work.url) else {
        return Err("Unsupported Ahwak TV work URL".to_owned());
    };
    let html = get(&url).await?;
    let (_, episodes, _) = parse_series(&key, &html)?;
    if episodes.is_empty() {
        return Err("Ahwak TV series has no episodes yet".to_owned());
    }
    Ok(episode_items(&work.id, episodes))
}

pub struct WynAdapter;

impl ProviderAdapter for WynAdapter {
    fn entry(&self) -> ProviderEntry {
        crate::providers::catalog::entry(WYN_PROVIDER_ID)
    }

    fn health_check(&self) -> AdapterFuture<'_, ()> {
        Box::pin(async { fetch_filters().await.map(|_| ()) })
    }

    fn home(&self) -> AdapterFuture<'_, Home> {
        Box::pin(async {
            let mut home = fetch_home().await?;
            crate::providers::clean_provider_home(&mut home);
            Ok(home)
        })
    }

    fn browse_filters(&self) -> AdapterFuture<'_, crate::scrape::BrowseFilterOptions> {
        Box::pin(fetch_filters())
    }

    fn browse(
        &self,
        page: u32,
        genre: Option<String>,
        catalog_type: Option<String>,
        sort_value: Option<String>,
        _ascending: Option<bool>,
    ) -> AdapterFuture<'_, crate::scrape::BrowseResult> {
        Box::pin(async move {
            let mut result = fetch_browse(page, genre, catalog_type, sort_value).await?;
            crate::providers::clean_provider_browse(&mut result);
            Ok(result)
        })
    }

    fn search(&self, query: String) -> AdapterFuture<'_, Vec<Card>> {
        Box::pin(async move {
            let mut cards = fetch_search(&query).await?;
            crate::providers::clean_provider_cards(&mut cards);
            Ok(cards)
        })
    }

    fn anime(&self, url: String) -> AdapterFuture<'_, Anime> {
        Box::pin(async move {
            let mut anime = fetch_anime(&url).await?;
            crate::providers::clean_provider_anime(&mut anime);
            Ok(anime)
        })
    }

    fn episode(&self, _app: AppHandle, url: String) -> AdapterFuture<'_, EpisodeData> {
        Box::pin(async move { fetch_episode(&url).await })
    }

    fn image(&self, url: String) -> AdapterFuture<'_, super::ImageData> {
        Box::pin(async move {
            let url = picture(&url)
                .and_then(|url| reqwest::Url::parse(&url).ok())
                .ok_or_else(|| "Unsupported Ahwak TV image URL".to_owned())?;
            let url = &url;
            LIVE.ask(|host| async move { SITE.image(at_host(url, &host)?.as_str()).await }, whereabouts).await
        })
    }

    fn owns_image_host(&self, host: &str) -> bool {
        SITE.owns_image_host(host)
    }

    fn work(&self, url: String) -> AdapterFuture<'_, Option<MediaWork>> {
        Box::pin(async move {
            let mut work = fetch_work(&url).await?;
            crate::providers::clean_provider_work(&mut work);
            Ok(Some(work))
        })
    }

    fn playback_items(&self, work: MediaWork) -> AdapterFuture<'_, Option<Vec<PlaybackItem>>> {
        Box::pin(async move { build_playback_items(&work).await.map(Some) })
    }

    fn playback_offers(
        &self,
        _app: AppHandle,
        item: PlaybackItem,
    ) -> AdapterFuture<'_, Option<Vec<PlaybackOffer>>> {
        Box::pin(async move {
            let playback = fetch_episode(&item.url).await?;
            Ok(Some(offers_by_host(playback.sources)))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LISTING: &str = include_str!("../../tests/fixtures/wyn/listing.html");
    const HOME: &str = include_str!("../../tests/fixtures/wyn/home.html");
    const SERIES: &str = include_str!("../../tests/fixtures/wyn/series.html");
    const WATCH: &str = include_str!("../../tests/fixtures/wyn/watch.html");
    const MOVIE: &str = include_str!("../../tests/fixtures/wyn/watch-movie.html");
    const SEE: &str = include_str!("../../tests/fixtures/wyn/see.html");

    #[test]
    fn shared_title_cleaner_normalizes_titles_from_real_fixtures() {
        let cards = listing_cards(LISTING, "listing").expect("listing fixture parses");
        assert_eq!(
            crate::providers::clean_provider_title(&cards[0].name),
            "خمسين خمسين الحلقة 14 الرابعة عشر"
        );
        let movie = parse_video("fixture", MOVIE).expect("movie fixture parses");
        assert_eq!(
            crate::providers::clean_provider_title(&movie.title),
            "الكلاب السبعة (7 Dogs) 2026"
        );
    }

    /// What the site does in a test: the hosts that redirect, and those that
    /// answer. Other hosts cannot be reached.
    async fn ask(live: &LiveHost, moved: &[&str], up: &[&str], looks: &std::cell::Cell<u32>) -> Result<String, String> {
        live.ask(
            |host| async move {
                if up.contains(&host.as_str()) {
                    Ok(host)
                } else if moved.contains(&host.as_str()) {
                    Err("Ahwak TV request failed with HTTP 301 Moved Permanently".to_owned())
                } else {
                    Err(format!("Ahwak TV request failed: error sending request for url (https://{host}/)"))
                }
            },
            |host| async move {
                looks.set(looks.get() + 1);
                let answers = up.contains(&host.as_str()) || moved.contains(&host.as_str());
                up.first().filter(|_| answers).map(|host| (*host).to_owned())
            },
        )
        .await
    }

    #[tokio::test]
    async fn requests_follow_the_site_to_its_new_address() {
        // The old address redirects.
        let (live, looks) = (LiveHost::new("wyn.ahwaktv.net"), std::cell::Cell::new(0));
        let moved = ["wyn.ahwaktv.net", FRONT_DOOR];
        assert_eq!(ask(&live, &moved, &["tye.ahwaktv.net"], &looks).await.as_deref(), Ok("tye.ahwaktv.net"));
        assert_eq!(live.get(), "tye.ahwaktv.net");
        // The next request goes there at once.
        assert!(ask(&live, &moved, &["tye.ahwaktv.net"], &looks).await.is_ok());
        assert_eq!(looks.get(), 1);

        // The old address is switched off; the front door knows the new one.
        let (live, looks) = (LiveHost::new("tye.ahwaktv.net"), std::cell::Cell::new(0));
        assert_eq!(ask(&live, &[FRONT_DOOR], &["new.ahwaktv.net"], &looks).await.as_deref(), Ok("new.ahwaktv.net"));
    }

    #[tokio::test]
    async fn a_site_that_is_down_is_looked_for_once() {
        let (live, looks) = (LiveHost::new("tye.ahwaktv.net"), std::cell::Cell::new(0));
        for _ in 0..3 {
            let error = ask(&live, &[], &[], &looks).await.unwrap_err();
            assert!(error.contains("error sending request"), "{error}");
        }
        assert_eq!(looks.get(), 1);
        assert_eq!(live.get(), "tye.ahwaktv.net");
    }

    #[tokio::test]
    async fn a_removed_page_is_not_a_moved_site() {
        let gone = |_: String| async { Err::<(), _>("Ahwak TV request failed with HTTP 302 Found".to_owned()) };
        // The address still answers.
        let live = LiveHost::new("tye.ahwaktv.net");
        let error = live.ask(gone, |host| async move { Some(host) }).await.unwrap_err();
        assert_eq!(error, PAGE_GONE);
        assert_eq!(shared::for_people("Ahwak TV", error), PAGE_GONE);
        // A removed page behind an old address.
        let live = LiveHost::new("wyn.ahwaktv.net");
        let error = live.ask(gone, |_| async { Some("tye.ahwaktv.net".to_owned()) }).await.unwrap_err();
        assert_eq!(error, PAGE_GONE);
        assert_eq!(live.get(), "tye.ahwaktv.net");
        // A site that leads somewhere unknown did move.
        let live = LiveHost::new("tye.ahwaktv.net");
        let error = live.ask(gone, |_| async { None }).await.unwrap_err();
        assert!(shared::for_people("Ahwak TV", error).contains("moved to another address"));
    }

    #[test]
    fn a_video_with_a_new_id_is_followed() {
        let to = |location: &str| renamed_to("5Ced624ae", location);
        assert_eq!(to("https://tye.ahwaktv.net/watch.php?vid=E63299b16").as_deref(), Some("E63299b16"));
        for location in [
            "https://tye.ahwaktv.net/watch.php?vid=5Ced624ae",
            "https://tye.ahwaktv.net/index.php",
            "https://example.com/watch.php?vid=E63299b16",
        ] {
            assert_eq!(to(location), None, "{location}");
        }
    }

    #[test]
    fn links_on_any_of_its_addresses_become_one() {
        for value in [
            "https://wyn.ahwaktv.net/watch.php?vid=3E1d157ef",
            "https://tye.ahwaktv.net/watch.php?vid=3E1d157ef",
            "https://ahwaktv.net/watch.php?vid=3E1d157ef",
            "//tye.ahwaktv.net/watch.php?vid=3E1d157ef",
            "/watch.php?vid=3E1d157ef",
            "watch.php?vid=3E1d157ef",
        ] {
            let (found, url) = page(value).unwrap_or_else(|| panic!("{value}"));
            assert_eq!(found, Page::Watch("3E1d157ef".to_owned()));
            assert_eq!(url.as_str(), "https://wyn.ahwaktv.net/watch.php?vid=3E1d157ef");
        }
        for host in ["ahwaktv.com", "tye.ahwaktv.net.evil.test", "evil-ahwaktv.net", "a.b.ahwaktv.net"] {
            assert!(!is_own_host(host), "{host}");
            assert!(page(&format!("https://{host}/watch.php?vid=3E1d157ef")).is_none(), "{host}");
        }
        assert!(SITE.owns_image_host("tye.ahwaktv.net"));
        assert_eq!(
            picture("https://tye.ahwaktv.net/uploads/thumbs/a-1.jpg").as_deref(),
            Some("https://wyn.ahwaktv.net/uploads/thumbs/a-1.jpg")
        );
    }

    #[test]
    fn pages_at_the_new_address_give_the_same_cards() {
        let cards = |html: &str| -> Vec<(String, String, String)> {
            listing_cards(html, "listing")
                .expect("listing cards")
                .into_iter()
                .map(|card| (card.name, card.url, card.image))
                .collect()
        };
        let moved = LISTING.replace("wyn.ahwaktv.net", "tye.ahwaktv.net");
        assert_eq!(cards(&moved), cards(LISTING));
        // The list around the cards got other names.
        let renamed = LISTING.replace("pm-ul-browse-videos", "video-list").replace("id=\"pm-grid\"", "id=\"grid\"");
        assert_eq!(cards(&renamed), cards(LISTING));
        assert!(listing_cards("<html><body><p>Hello</p></body></html>", "listing").is_err());
    }

    #[test]
    fn an_empty_category_is_an_empty_list_not_a_new_layout() {
        let empty = include_str!("../../tests/fixtures/wyn/empty-category.html");
        assert_eq!(listing_cards(empty, "browse").expect("an empty category").len(), 0);
    }

    #[test]
    fn a_launch_starts_at_the_address_of_today() {
        let watch = at_host(&watch_url("3E1d157ef").expect("watch page"), FIRST_LIVE_HOST).expect("live page");
        assert_eq!(watch.as_str(), "https://ahwaktv.net/watch.php?vid=3E1d157ef");
        assert!(SITE.owns(&watch));
    }

    #[test]
    fn an_answer_without_the_title_is_asked_in_the_other_spelling() {
        let card = |name: &str| Card { name: name.to_owned(), url: String::new(), image: String::new(), episode: None };
        let others = [card("مسلسل نهر بعيد الحلقة 2")];
        let query = "مسلسل مدرسه المرفأ";
        assert!(other_spellings(query, &others).contains(&"مسلسل مدرسة المرفأ".to_owned()));
        assert!(other_spellings(query, &[card("مسلسل مدرسة المرفأ الحلقة 1")]).is_empty());
        assert!(other_spellings("harbor school", &others).is_empty());
        // The search command asks again by itself.
        assert!(other_spellings(query, &[]).is_empty());
    }

    #[test]
    fn a_title_with_only_unknown_servers_says_so() {
        let document = Document::from(
            r#"<div data-embed-url="https://not-allowed.example/e/1"><a>Harbor</a></div>"#,
        );
        let error = sources_from_servers(&document).unwrap_err();
        assert!(error.contains("(Harbor)") && error.contains("Try another provider"), "{error}");
    }

    #[test]
    fn recognizes_only_its_own_work_urls() {
        assert_eq!(
            page("https://wyn.ahwaktv.net/view-serie.php?name=khamsin-khamsin-series")
                .map(|(page, url)| (page, url.to_string())),
            Some((
                Page::Serie(SerieKey::Name("khamsin-khamsin-series".to_owned())),
                "https://wyn.ahwaktv.net/view-serie.php?name=khamsin-khamsin-series".to_owned(),
            ))
        );
        assert!(page("https://wyn.ahwaktv.net/view-serie.php?id=4889").is_some());
        assert!(page("https://wyn.ahwaktv.net/watch.php?vid=3E1d157ef").is_some());
        for url in [
            "http://wyn.ahwaktv.net/watch.php?vid=3E1d157ef",
            "https://wyn.ahwaktv.net:8443/watch.php?vid=3E1d157ef",
            "https://user@wyn.ahwaktv.net/watch.php?vid=3E1d157ef",
            "https://wyn.ahwaktv.net.evil.test/watch.php?vid=3E1d157ef",
            "https://wyn.ahwaktv.net/watch.php?vid=3E1d157ef&page=2",
            "https://wyn.ahwaktv.net/watch.php?vid=bad id",
            "https://wyn.ahwaktv.net/view-serie.php?name=../../etc",
            "https://wyn.ahwaktv.net/topvideos.php",
        ] {
            assert!(page(url).is_none(), "unexpectedly accepted {url}");
        }
    }

    #[test]
    fn work_ids_match_the_frontend_identity() {
        assert_eq!(
            SerieKey::Name("khamsin-khamsin-series".to_owned()).work_id(),
            "wyn:series:khamsin-khamsin-series"
        );
        assert_eq!(
            SerieKey::Id("4889".to_owned()).work_id(),
            "wyn:series:id-4889"
        );
    }

    #[test]
    fn listing_cards_skip_the_login_link_and_read_episode_numbers() {
        let cards = listing_cards(LISTING, "listing").expect("listing cards");
        assert_eq!(cards.len(), 3);
        assert_eq!(cards[0].name, "مسلسل خمسين خمسين الحلقة 14 الرابعة عشر HD");
        assert_eq!(cards[0].episode, Some(14));
        assert_eq!(
            cards[0].image,
            "https://wyn.ahwaktv.net/uploads/thumbs/82456bfcf-1.jpg"
        );
        assert_eq!(cards[1].episode, None);
        assert_eq!(cards[2].name, "فيلم برشامة 2026 كامل HD");
        assert_eq!(cards[2].episode, None);
    }

    #[test]
    fn home_exposes_featured_and_latest_rails() {
        let document = Document::from(HOME);
        let featured = document
            .select("ul#pm-carousel_featuredlist")
            .iter()
            .next()
            .map(|carousel| cards_in(&carousel))
            .unwrap_or_default();
        assert_eq!(featured.len(), 1);
        assert_eq!(
            featured[0].url,
            "https://wyn.ahwaktv.net/watch.php?vid=dd4b0268d"
        );
        let latest = document
            .select("ul.pm-ul-browse-videos, ul#pm-grid")
            .iter()
            .next()
            .map(|container| cards_in(&container))
            .unwrap_or_default();
        assert_eq!(latest.len(), 1);
        assert_eq!(latest[0].episode, Some(8));
    }

    #[test]
    fn series_page_groups_episodes_into_seasons() {
        let key = SerieKey::Name("khamsin-khamsin-series".to_owned());
        let (work, episodes, seasons) = parse_series(&key, SERIES).expect("series page");
        assert_eq!(work.kind, MediaKind::Series);
        assert_eq!(work.title, "مسلسل خمسين خمسين");
        assert_eq!(
            work.image,
            "https://wyn.ahwaktv.net/uploads/thumbs/d12a64eb-1.jpg"
        );
        assert_eq!(episodes.len(), 3);
        assert_eq!(episodes[0].number, 1);
        assert_eq!(episodes[2].season_number, Some(2));
        assert_eq!(seasons.len(), 2);
        assert_eq!(seasons[1].title, "الموسم 2");
        assert_eq!(seasons[1].episodes.len(), 1);
    }

    #[test]
    fn watch_page_knows_its_series() {
        let document = Document::from(WATCH);
        assert!(series_of(&document).is_some());
        let episode = parse_video("3E1d157ef", WATCH).expect("video work");
        assert_eq!(episode.kind, MediaKind::Movie);
        assert_eq!(episode.id, "wyn:video:3E1d157ef");
        assert_eq!(
            episode.url,
            "https://wyn.ahwaktv.net/watch.php?vid=3E1d157ef"
        );
    }

    #[test]
    fn movie_pages_have_no_series() {
        let document = Document::from(MOVIE);
        assert!(series_of(&document).is_none());
        let movie = parse_video("57B347332", MOVIE).expect("movie work");
        assert_eq!(movie.title, "فيلم الكلاب السبعة (7 Dogs) 2026 كامل HD");
        assert_eq!(
            movie.image,
            "https://wyn.ahwaktv.net/uploads/thumbs/57B347332-1.jpg"
        );
    }

    #[test]
    fn arabic_series_names_are_accepted_and_encoded() {
        let (found, url) = page("https://wyn.ahwaktv.net/view-serie.php?name=%d8%b2%d9%87%d8%b1%d8%a9-%d9%85%d8%af%d8%a8%d9%84%d8%ac")
            .expect("an Arabic series URL");
        assert_eq!(found, Page::Serie(SerieKey::Name("زهرة-مدبلج".to_owned())));
        assert_eq!(url.as_str(), "https://wyn.ahwaktv.net/view-serie.php?name=%D8%B2%D9%87%D8%B1%D8%A9-%D9%85%D8%AF%D8%A8%D9%84%D8%AC");
        let Page::Serie(key) = found else { unreachable!() };
        assert_eq!(key.work_id(), "wyn:series:%D8%B2%D9%87%D8%B1%D8%A9-%D9%85%D8%AF%D8%A8%D9%84%D8%AC");
        assert!(page("https://wyn.ahwaktv.net/view-serie.php?name=a%20b").is_none());
        assert!(page("https://wyn.ahwaktv.net/view-serie.php?name=a%2Fb").is_none());
    }

    #[test]
    fn search_results_collapse_into_their_series() {
        let card = |name: &str, id: &str| Card {
            name: name.to_owned(),
            url: format!("{BASE}/watch.php?vid={id}"),
            image: String::new(),
            episode: episode_number(name),
        };
        assert_eq!(series_group("مسلسل العهد الموسم الثالث الحلقة 3 مترجمة").as_deref(), Some("مسلسل العهد"));
        assert_eq!(series_group("مسلسل العهد الحلقة 307 مدبلجة").as_deref(), Some("مسلسل العهد مدبلج"));
        assert_eq!(series_group("فيلم برشامة 2026 كامل HD"), None);

        let found = series_card(WATCH, &card("مسلسل خمسين خمسين الحلقة 1", "3E1d157ef")).expect("a series");
        assert_eq!(found.name, "مسلسل خمسين خمسين");
        assert_eq!(found.url, "https://wyn.ahwaktv.net/view-serie.php?name=khamsin-khamsin-series");
        assert_eq!(found.episode, None);

        let series = HashMap::from([("مسلسل خمسين خمسين".to_owned(), found)]);
        let names: Vec<String> = group_episodes(
            vec![
                card("مسلسل خمسين خمسين الحلقة 2", "aaaa2"),
                card("فيلم برشامة 2026 كامل HD", "bbbb1"),
                card("مسلسل خمسين خمسين الحلقة 1", "aaaa1"),
                card("مسلسل بلا صفحة الحلقة 4", "cccc4"),
                card("مسلسل بلا صفحة الحلقة 5", "cccc5"),
            ],
            &series,
        )
        .into_iter()
        .map(|card| card.name)
        .collect();
        assert_eq!(
            names,
            ["مسلسل خمسين خمسين", "فيلم برشامة 2026 كامل HD", "مسلسل بلا صفحة الحلقة 4", "مسلسل بلا صفحة الحلقة 5"]
        );
    }

    #[test]
    fn a_single_server_page_plays_its_iframe() {
        let document = Document::from(
            r#"<div id="Playerholder" class="embedded-video"><iframe src="https://www.vidspeed.org/embed-vvpro8xvof9e.html"></iframe></div>"#,
        );
        let sources = sources_from_servers(&document).expect("one server");
        assert_eq!(sources.len(), 1);
        assert_eq!(sources[0].label, "Vidspeed");
        assert_eq!(sources[0].src, "https://vidspeed.org/embed-vvpro8xvof9e.html");
    }

    #[test]
    fn the_theme_placeholder_is_not_a_poster() {
        assert_eq!(picture("https://wyn.ahwaktv.net/templates/ahwak/img/no-thumbnail.jpg"), None);
        assert!(picture("https://wyn.ahwaktv.net/uploads/thumbs/a-1.jpg").is_some());
    }

    #[test]
    fn see_page_keeps_only_allowlisted_servers() {
        let document = Document::from(SEE);
        let sources = sources_from_servers(&document).expect("servers");
        assert_eq!(sources.len(), 2);
        assert_eq!(sources[0].label, "Vidmoly");
        assert_eq!(sources[0].server_id, "vidmoly.org");
        assert_eq!(
            sources[0].target,
            PlaybackTarget::Embed {
                url: "https://vidmoly.org/embed-2jcdaclrpyqi.html".to_owned(),
                provider: "filehost".to_owned(),
            }
        );
    }

    #[tokio::test]
    #[ignore = "requires live ahwaktv.net; run manually or from the live smoke workflow"]
    async fn live_pages_still_match_the_parsers() {
        let home = fetch_home().await.expect("live home parses");
        assert!(home.rails.iter().any(|rail| rail.title == "Latest episodes"));

        let filters = fetch_filters().await.expect("live filters parse");
        assert!(filters.genres.len() > 20, "{} genres", filters.genres.len());

        let series = fetch_browse(1, None, Some("series".to_owned()), None)
            .await
            .expect("live series browse parses");
        let card = series.items.first().expect("a live series card");
        assert!(card.url.contains("view-serie.php"));
        let detail = fetch_anime(&card.url).await.expect("live series parses");
        let episode = detail.episodes.first().expect("a live episode");
        let playback = fetch_episode(&episode.url)
            .await
            .expect("live episode sources");
        assert!(!playback.sources.is_empty());

        let movie = home
            .rails
            .iter()
            .flat_map(|rail| rail.items.iter())
            .find(|card| card.name.contains("فيلم") && card.url.contains("watch.php"))
            .expect("a live movie card");
        let work = fetch_anime(&movie.url).await.expect("live movie parses");
        let item = work.playback_item.expect("a movie playback item");
        assert!(fetch_episode(&item.url).await.is_ok());

        let search = fetch_search("ناروتو").await.expect("live search parses");
        assert!(!search.is_empty());
        // Typed with ه for ة.
        let search = fetch_search("مسلسل مدرسه النخبه").await.expect("live search parses");
        assert!(names_query("مدرسة النخبة", &search));
        // A series named in Arabic, found through its episodes.
        let search = fetch_search("زهرة الثالوث").await.expect("live search parses");
        let card = search.iter().find(|card| card.url.contains("view-serie.php")).expect("a series card");
        assert!(fetch_anime(&card.url).await.expect("live Arabic series parses").episodes.len() > 20);
    }
}
