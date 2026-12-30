//! What providers that read a website do the same way: reading text and
//! numbers from a page, running a few requests at a time, and turning what
//! they found into the app's own models. Requests themselves are in
//! [`super::site`].

use super::{MediaWork, PlaybackItem, PlaybackOffer};
use crate::scrape::parsing::sources::{PlaybackTarget, Source};
use crate::scrape::{BrowseFilterOption, Card, Episode, Home, Rail};
use dom_query::{Document, Selection};
use std::collections::BTreeMap;
use std::future::Future;

// --- Text -------------------------------------------------------------------

/// `value` without its percent escapes, or as it was when they are not text.
pub(crate) fn decode(value: &str) -> String {
    urlencoding::decode(value)
        .map(|decoded| decoded.into_owned())
        .unwrap_or_else(|_| value.to_owned())
}

pub(crate) fn clean_text(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub(crate) fn text_of(node: &Selection<'_>) -> String {
    clean_text(&node.text())
}

/// The first non-empty text among `selectors`, tried in order. One combined
/// selector would return the first match in document order instead, which on
/// some themes is an empty schema.org `h1`.
pub(crate) fn first_text(document: &Document, selectors: &[&str]) -> Option<String> {
    selectors.iter().find_map(|selector| {
        document
            .select(selector)
            .iter()
            .map(|node| text_of(&node))
            .find(|text| !text.is_empty())
    })
}

pub(crate) fn first_attr(document: &Document, selector: &str, attribute: &str) -> Option<String> {
    document.select(selector).iter().find_map(|node| {
        node.attr(attribute)
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
    })
}

// --- Numbers ----------------------------------------------------------------

/// Arabic-Indic and Persian digits as ASCII ones.
pub(crate) fn ascii_digit(character: char) -> Option<char> {
    match character {
        '0'..='9' => Some(character),
        '٠'..='٩' => char::from_u32(character as u32 - 0x0660 + 0x30),
        '۰'..='۹' => char::from_u32(character as u32 - 0x06f0 + 0x30),
        _ => None,
    }
}

/// The first run of digits in `value`, Arabic-Indic digits included.
pub(crate) fn digits(value: &str) -> Option<u32> {
    let number: String = value
        .chars()
        .skip_while(|character| ascii_digit(*character).is_none())
        .map_while(ascii_digit)
        .collect();
    number.parse().ok()
}

/// The number written right after a marker word ("الحلقة 12", "الحلقة-7-…").
/// Only the first run of digits counts, and only when it follows the marker
/// directly: "الحلقة 7 الموسم 2" is 7 and "-7-مترجمة-1080p" is 7. For "12.5"
/// this reads 12.
pub(crate) fn leading_number(value: &str) -> Option<u32> {
    let rest = value.trim_start_matches(|character: char| {
        character.is_whitespace() || matches!(character, '-' | '_' | ':' | '.')
    });
    let number: String = rest.chars().map_while(ascii_digit).collect();
    number.parse::<u32>().ok().filter(|number| *number > 0)
}

fn ordinal_unit(word: &str) -> Option<u32> {
    Some(match word {
        "الاول" | "الحادي" => 1,
        "الثاني" => 2,
        "الثالث" => 3,
        "الرابع" => 4,
        "الخامس" => 5,
        "السادس" => 6,
        "السابع" => 7,
        "الثامن" => 8,
        "التاسع" => 9,
        _ => return None,
    })
}

/// Reads "الموسم 2", "الموسم الثاني", "الموسم-الثاني-عشر" (12) and so on from
/// a title, a slug or a URL; `None` when it names no season. Whole words are
/// matched: "الثاني عشر" is not season 2.
pub(crate) fn season_number(value: &str) -> Option<u32> {
    let decoded = decode(value);
    let (_, rest) = decoded.split_once("الموسم")?;
    let mut words = rest
        .split(|character: char| character.is_whitespace() || matches!(character, '-' | '_' | '/'))
        .filter(|word| !word.is_empty());
    let first = words.next()?.replace(['أ', 'إ', 'آ'], "ا");
    if let Some(number) = leading_number(&first) {
        return Some(number);
    }
    match first.as_str() {
        "العاشر" => return Some(10),
        "العشرون" | "العشرين" => return Some(20),
        _ => {}
    }
    match (ordinal_unit(&first), words.next()) {
        (Some(unit), Some("عشر")) => Some(10 + unit),
        (Some(unit), _) if first != "الحادي" => Some(unit),
        _ => None,
    }
}

// --- Requests ---------------------------------------------------------------

/// Page and server lookups run this many requests at a time.
const PARALLEL_REQUESTS: usize = 4;

/// Runs `tasks` a few at a time and returns their results in order; a task
/// that panicked yields `None`.
pub(crate) async fn parallel<T, F>(tasks: Vec<F>) -> Vec<Option<T>>
where
    T: Send + 'static,
    F: Future<Output = T> + Send + 'static,
{
    let mut results: Vec<Option<T>> = (0..tasks.len()).map(|_| None).collect();
    let mut pending = tasks.into_iter().enumerate();
    let mut running = tokio::task::JoinSet::new();
    loop {
        while running.len() < PARALLEL_REQUESTS {
            let Some((position, task)) = pending.next() else {
                break;
            };
            running.spawn(async move { (position, task.await) });
        }
        match running.join_next().await {
            Some(Ok((position, value))) => results[position] = Some(value),
            Some(Err(_)) => {}
            None => break,
        }
    }
    results
}

// --- The app's models -------------------------------------------------------

/// Home from its shelves, in order. A shelf that failed becomes a warning, so
/// the others still show; Home fails only when nothing at all came. `empty`
/// is the error when the shelves answered but hold no titles.
pub(crate) fn home_of(
    shelves: Vec<(&str, Result<Vec<Card>, String>)>,
    empty: impl FnOnce() -> String,
) -> Result<Home, String> {
    let mut rails = Vec::new();
    let mut warnings: Vec<String> = Vec::new();
    for (title, shelf) in shelves {
        match shelf {
            Ok(items) if items.is_empty() => {}
            Ok(items) => rails.push(Rail { title: title.to_owned(), items }),
            Err(error) => {
                if !warnings.contains(&error) {
                    warnings.push(error);
                }
            }
        }
    }
    if rails.is_empty() {
        return Err(warnings.into_iter().next().unwrap_or_else(empty));
    }
    Ok(Home { rails, warnings })
}

/// The Browse types of a site that keeps its movies and series apart.
pub(crate) fn movies_and_series() -> Vec<BrowseFilterOption> {
    [("movies", "Movies"), ("series", "Series")]
        .into_iter()
        .map(|(value, label)| BrowseFilterOption { value: value.to_owned(), label: label.to_owned() })
        .collect()
}

/// What a movie plays: its own page.
pub(crate) fn movie_item(work: &MediaWork) -> PlaybackItem {
    PlaybackItem {
        id: format!("{}:movie", work.id),
        work_id: work.id.clone(),
        number: 1,
        title: work.title.clone(),
        url: work.url.clone(),
    }
}

/// What a series plays: its episodes.
pub(crate) fn episode_items(work_id: &str, episodes: Vec<Episode>) -> Vec<PlaybackItem> {
    episodes
        .into_iter()
        .map(|episode| PlaybackItem {
            id: episode.id,
            work_id: work_id.to_owned(),
            number: episode.number,
            title: episode.name,
            url: episode.url,
        })
        .collect()
}

/// Offers for servers that are known by the host of their player.
pub(crate) fn offers_by_host(sources: Vec<Source>) -> Vec<PlaybackOffer> {
    sources
        .into_iter()
        .map(|source| {
            let server = reqwest::Url::parse(&source.src)
                .ok()
                .and_then(|url| url.host_str().map(str::to_owned));
            let embed = matches!(source.target, PlaybackTarget::Embed { .. });
            PlaybackOffer {
                label: source.label,
                resolution: None,
                url: source.src,
                mime: source.mime,
                headers: source.headers,
                referer: source.referer,
                server,
                embed,
                subtitles: source.subtitles,
                audio_tracks: source.audio_tracks,
                transcript: source.transcript,
            }
        })
        .collect()
}

// --- Players that take a TMDB number -----------------------------------------

/// What to play, in TMDB's numbers. Several embedded players need no more.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TmdbVideo {
    Movie(u64),
    Episode { series: u64, season: u32, episode: u32 },
}

/// Such a player. `group` is its name in `embeds` of provider-catalog.json.
pub(crate) struct TmdbPlayer {
    pub group: &'static str,
    pub name: &'static str,
    /// The address before `/movie/<id>` or `/tv/<id>/<season>/<episode>`.
    pub base: &'static str,
    pub query: &'static str,
}

/// Its site offers the player to any page that embeds it, and says how to
/// follow and seek it (`src/lib/embed-messages.ts`). It does not start in a
/// sandboxed frame (tried on 2026-12-23).
pub(crate) const VIDMARIO: TmdbPlayer =
    TmdbPlayer { group: "vidmario", name: "VidMario", base: "https://player.vidmario.net/embed", query: "autoplay=true" };
pub(crate) const VIDFAST: TmdbPlayer =
    TmdbPlayer { group: "vidfast", name: "VidFast", base: "https://vidfast.vc", query: "autoPlay=true" };

pub(crate) fn tmdb_player(provider_id: &str, player: &TmdbPlayer, video: TmdbVideo) -> Source {
    let path = match video {
        TmdbVideo::Movie(id) => format!("movie/{id}"),
        TmdbVideo::Episode { series, season, episode } => format!("tv/{series}/{season}/{episode}"),
    };
    let url = format!("{}/{path}?{}", player.base, player.query);
    Source {
        label: player.name.to_owned(),
        res: None,
        premium: false,
        src: url.clone(),
        provider_id: provider_id.to_owned(),
        server_id: player.group.to_owned(),
        server_name: player.name.to_owned(),
        target: PlaybackTarget::Embed { url, provider: player.group.to_owned() },
        mime: None,
        headers: BTreeMap::new(),
        referer: None,
        subtitles: Vec::new(),
        audio_tracks: Vec::new(),
        transcript: None,
        proxied: false,
    }
}

// --- Errors -----------------------------------------------------------------

/// Part of the error for a site its web host has switched off. [`for_people`]
/// matches on it.
pub(crate) const SHUT_DOWN: &str = "has been shut down by its web host";

/// Whether a refused page is Cloudflare's notice that it blocked the whole
/// site (seen on cno.to, 2026-12-30). Unlike a browser check, it does not
/// clear by waiting.
pub(crate) fn host_shut_down(body: &str) -> bool {
    let sample: String = body.chars().take(16 * 1024).collect::<String>().to_ascii_lowercase();
    sample.contains("website access blocked") || sample.contains("restricted access to this website")
}

/// The status code in "… HTTP 503 Service Unavailable".
fn http_status(error: &str) -> Option<u16> {
    let (_, rest) = error.split_once("HTTP ")?;
    let code: String = rest.chars().take_while(char::is_ascii_digit).collect();
    (code.len() == 3).then(|| code.parse().ok()).flatten()
}

/// A request's error in words that say what to do next. The commands use it on
/// the way out; inside the app errors keep their own wording, which some
/// callers read. An error that already gives advice, or that is not about a
/// request, stays as it is.
pub(crate) fn for_people(provider: &str, error: String) -> String {
    if error.contains("Try again") || error.contains("Try another") {
        return error;
    }
    if error.contains("circuit open") || error.contains("whether service has recovered") {
        return format!("{provider} keeps failing, so the app is giving it a short break. Try again in half a minute, or pick another provider.");
    }
    if error.contains(SHUT_DOWN) {
        return format!("{provider} has been shut down by its web host, so it cannot be reached. Pick another provider.");
    }
    if error.contains("Cloudflare browser check") {
        return format!("{provider} is showing a browser check right now. Try again in a few minutes, or pick another provider.");
    }
    if error.contains("error sending request") {
        return format!("{provider} could not be reached. Check your connection and try again, or pick another provider.");
    }
    let Some(status) = http_status(&error) else {
        return error;
    };
    match status {
        404 | 410 => format!("{provider} no longer has this page (HTTP {status})."),
        429 => format!("{provider} is getting too many requests right now (HTTP 429). Try again in a few minutes."),
        401 | 403 => format!("{provider} refused the request (HTTP {status}). Try again later, or pick another provider."),
        300..=399 => format!("{provider} seems to have moved to another address (HTTP {status}). Pick another provider until the app is updated."),
        500..=599 => format!("{provider} is having trouble right now (HTTP {status}). Try again in a few minutes, or pick another provider."),
        _ => error,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(name: &str) -> Card {
        Card {
            name: name.to_owned(),
            url: format!("https://harbor.example/film/{name}/"),
            image: String::new(),
            episode: None,
        }
    }

    #[test]
    fn seasons_are_read_from_titles_and_slugs() {
        for (value, season) in [
            ("Harbor الموسم 2", Some(2)),
            ("Harbor الموسم الثالث", Some(3)),
            ("harbor-الموسم-الأول-مترجم", Some(1)),
            ("harbor-الموسم-الثاني-عشر", Some(12)),
            ("Harbor الموسم الحادي عشر", Some(11)),
            ("Harbor الموسم العاشر", Some(10)),
            ("Harbor الموسم الأخير", None),
            ("Harbor", None),
        ] {
            assert_eq!(season_number(value), season, "{value}");
        }
    }

    #[test]
    fn tmdb_players_get_the_address_they_document() {
        let film = tmdb_player("harbor", &VIDMARIO, TmdbVideo::Movie(155));
        assert_eq!(film.src, "https://player.vidmario.net/embed/movie/155?autoplay=true");
        assert_eq!(film.target, PlaybackTarget::Embed { url: film.src.clone(), provider: "vidmario".to_owned() });
        let episode = tmdb_player("harbor", &VIDFAST, TmdbVideo::Episode { series: 1396, season: 1, episode: 2 });
        assert_eq!(episode.src, "https://vidfast.vc/tv/1396/1/2?autoPlay=true");
        assert_eq!(episode.provider_id, "harbor");
    }

    #[test]
    fn home_keeps_the_shelves_that_answered() {
        let down = || Err("Harbor request failed with HTTP 503".to_owned());
        let empty = || "Harbor home returned no titles".to_owned();

        let home = home_of(vec![("Movies", Ok(vec![card("a")])), ("Series", down())], empty).unwrap();
        assert_eq!(home.rails.len(), 1);
        assert_eq!(home.rails[0].title, "Movies");
        assert_eq!(home.warnings, ["Harbor request failed with HTTP 503"]);

        let failed = home_of(vec![("Movies", down()), ("Series", down())], empty);
        assert_eq!(failed.err().as_deref(), Some("Harbor request failed with HTTP 503"));
        let nothing = home_of(vec![("Movies", Ok(Vec::new()))], empty);
        assert_eq!(nothing.err().as_deref(), Some("Harbor home returned no titles"));
    }

    #[tokio::test]
    async fn parallel_keeps_the_order_of_its_tasks() {
        let tasks = (0..9u64)
            .map(|number| async move {
                tokio::time::sleep(std::time::Duration::from_millis(9 - number)).await;
                number
            })
            .collect();
        let results: Vec<u64> = parallel(tasks).await.into_iter().flatten().collect();
        assert_eq!(results, (0..9).collect::<Vec<_>>());
    }

    #[test]
    fn a_site_switched_off_by_its_host_is_told_apart_from_a_refusal() {
        let notice = include_str!("../../tests/fixtures/site/host-blocked.html");
        assert!(host_shut_down(notice));
        for other in [
            "<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>",
            "<html><body><h1>403 Forbidden</h1><hr><center>nginx</center></body></html>",
            "{\"error\":\"forbidden\"}",
        ] {
            assert!(!host_shut_down(other), "{other}");
        }
    }

    #[test]
    fn request_errors_say_what_to_do() {
        let said = |error: &str| for_people("Harbor", error.to_owned());
        assert!(said("Provider 'harbor' is temporarily unavailable (circuit open)").contains("half a minute"));
        assert!(said("Harbor is behind a Cloudflare browser check right now").contains("browser check"));
        assert!(said("Harbor has been shut down by its web host (HTTP 403 Forbidden)").contains("Pick another provider"));
        assert!(!said("Harbor has been shut down by its web host (HTTP 403 Forbidden)").contains("Try again"));
        assert!(said("Harbor request failed: error sending request for url (https://harbor.example/)").contains("could not be reached"));
        assert!(said("Harbor request failed with HTTP 404 Not Found").contains("no longer has this page"));
        assert!(said("HTTP 429 Too Many Requests").contains("too many requests"));
        assert!(said("Harbor request failed with HTTP 301 Moved Permanently").contains("moved"));
        assert!(said("Harbor request failed with HTTP 503 Service Unavailable").contains("(HTTP 503)"));
        for kept in [
            "Unsupported Harbor work URL",
            "The video server is not responding right now (HTTP 522). Try again in a few minutes, or pick another provider.",
            "Harbor no longer has a working video for this title. Try another provider.",
        ] {
            assert_eq!(said(kept), kept);
        }
    }
}
