//! CNo (cno.to) provider adapter.
//!
//! CNo is a React SPA backed by a JSON API. This module only maps that API into
//! the shared provider contracts; no CNo URL, parser or source shape leaks into
//! the generic command dispatchers.
//!
//! The provider is on by default; `ANIME3RB_ENABLE_CNO_PROVIDER=0` hides it.
//! CNo's own HLS servers: "Server 20" answers any visitor and plays in the
//! app's player. The others (18, 19, 21, 22, 23) open only for a connection
//! whose browser has passed the site's own check (seen on 2026-12-23), so the app
//! leaves them out (`GATED_SERVERS`). Server 20's files are on `cno.to`; that host
//! and `v.lumenbox.top` are on the frontend media allowlist, and playback from
//! any other host fails closed. The embed players (cinesrc.st, vidfast.vc, and
//! ani.pm for anime) play through the embedded-player allowlist.
//! VidMario is the app's own addition, last in the list: it takes the same TMDB
//! numbers as CNo's pages.

use crate::providers::arabseed::parallel;
use super::shared::{tmdb_player, TmdbVideo, VIDMARIO};
use crate::scrape::parsing::urls::plain_https;
use crate::providers::{
    AdapterFuture, Capabilities, MediaKind, MediaWork, PlaybackItem, PlaybackOffer, ProviderAdapter,
    ProviderEntry, SubtitleTrack,
};
use crate::scrape::parsing::sources::{PlaybackTarget, Source};
use crate::scrape::{Anime, Card, Episode, EpisodeData, Home, Rail, Season};
use serde::Deserialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::OnceLock;
use tauri::AppHandle;

pub const CNO_PROVIDER_ID: &str = "cno";
const BASE: &str = "https://cno.to";
const TMDB_IMAGE_BASE: &str = "https://image.tmdb.org/t/p/w500";
const MAX_PAYLOAD_BYTES: usize = 8 * 1024 * 1024;
const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();

fn client() -> Result<&'static reqwest::Client, String> {
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .user_agent(UA)
                .connect_timeout(std::time::Duration::from_secs(8))
                .timeout(std::time::Duration::from_secs(30))
                .build()
                .map_err(|error| error.to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

const CHALLENGE_MESSAGE: &str =
    "CNo is behind a Cloudflare/JavaScript challenge; the provider is unavailable until it clears";

/// CNo normally answers the JSON API directly, but Cloudflare can interpose an
/// HTML interstitial. Detect it so the UI gets an honest reason instead of a
/// generic JSON parsing error.
fn is_challenge(
    status: reqwest::StatusCode,
    headers: &reqwest::header::HeaderMap,
    body: &[u8],
) -> bool {
    let mitigated = headers
        .get("cf-mitigated")
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.eq_ignore_ascii_case("challenge"));
    if mitigated {
        return true;
    }

    let sample = String::from_utf8_lossy(&body[..body.len().min(4096)]).to_ascii_lowercase();
    let marker = ["just a moment", "enable javascript and cookies", "cf-challenge", "cf_chl_opt"]
        .iter()
        .any(|needle| sample.contains(needle));
    let html = sample.trim_start().starts_with('<');
    marker && (html || matches!(status.as_u16(), 403 | 429 | 503))
}

async fn get_json(path: &str) -> Result<Value, String> {
    let result = get_json_inner(path).await;
    match &result {
        Ok(_) => crate::provider_reliability::record_success(CNO_PROVIDER_ID),
        Err(error) => crate::provider_reliability::record_failure(CNO_PROVIDER_ID, error),
    }
    result
}

async fn get_json_inner(path: &str) -> Result<Value, String> {
    let response = client()?
        .get(format!("{BASE}{path}"))
        .header("accept", "application/json")
        .send()
        .await
        .map_err(|error| format!("CNo request failed: {error}"))?;
    if response
        .content_length()
        .is_some_and(|length| length > MAX_PAYLOAD_BYTES as u64)
    {
        return Err("CNo response exceeds the 8 MiB limit".to_owned());
    }
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("CNo response could not be read: {error}"))?;
    if bytes.len() > MAX_PAYLOAD_BYTES {
        return Err("CNo response exceeds the 8 MiB limit".to_owned());
    }
    if is_challenge(status, &headers, &bytes) {
        return Err(CHALLENGE_MESSAGE.to_owned());
    }
    if !status.is_success() {
        return Err(format!("CNo request failed with HTTP {status}"));
    }
    serde_json::from_slice(&bytes).map_err(|error| format!("CNo returned invalid JSON: {error}"))
}

pub(crate) const ENABLE_FLAG: &str = "ANIME3RB_ENABLE_CNO_PROVIDER";


#[derive(Debug, Deserialize)]
struct Title {
    #[serde(rename = "type")]
    kind: String,
    id: u64,
    title: String,
    #[serde(default)]
    overview: String,
    #[serde(default)]
    poster: String,
    #[serde(default)]
    genres: Vec<String>,
    #[serde(default)]
    year: Option<u32>,
    #[serde(default)]
    playable: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct Shelf {
    #[serde(default)]
    title: String,
    /// Where the shelf's "See all" leads.
    #[serde(default)]
    href: String,
    #[serde(default)]
    items: Vec<Title>,
}

#[derive(Debug, Deserialize)]
struct HomeResponse {
    #[serde(default)]
    hero: Vec<Title>,
    #[serde(default)]
    shelves: Vec<Shelf>,
}

#[derive(Debug, Deserialize)]
struct SearchResponse {
    #[serde(default)]
    results: Vec<Title>,
    #[serde(default, rename = "totalPages")]
    total_pages: u32,
}

#[derive(Debug, Deserialize)]
struct MovieDetail {
    #[serde(flatten)]
    title: Title,
    #[serde(default)]
    sources: Vec<SourceEntry>,
    #[serde(default)]
    recommendations: Vec<Title>,
}

#[derive(Debug, Deserialize)]
pub(super) struct SeasonEntry {
    pub number: u32,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub episodes: u32,
}

/// An episode's place in its series. `title` is only sent in a season's own answer.
#[derive(Debug, Clone, Deserialize)]
pub(super) struct EpisodeEntry {
    #[serde(default)]
    pub season: u32,
    pub episode: u32,
    #[serde(default)]
    pub title: String,
}

#[derive(Debug, Deserialize)]
struct SeasonDetail {
    #[serde(default)]
    episodes: Vec<EpisodeEntry>,
}

#[derive(Debug, Deserialize)]
struct TvDetail {
    #[serde(flatten)]
    title: Title,
    #[serde(default, rename = "seasonList")]
    season_list: Vec<SeasonEntry>,
    /// The latest episode that has been shown.
    #[serde(default, rename = "lastEpisode")]
    last_episode: Option<EpisodeEntry>,
    #[serde(default)]
    recommendations: Vec<Title>,
}

#[derive(Debug, Deserialize)]
struct SourceEntry {
    #[serde(default)]
    id: String,
    kind: String,
    #[serde(default)]
    label: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct EpisodeResponse {
    #[serde(default)]
    sources: Vec<SourceEntry>,
    #[serde(default)]
    show: Option<Title>,
    /// Kept for the shared episode payload; tests assert it parses even though
    /// playback only needs the sources and the show poster.
    #[allow(dead_code)]
    #[serde(default)]
    episode: Option<Value>,
}

#[derive(Debug, Deserialize)]
struct SubtitleFile {
    id: String,
    lang: String,
    label: String,
    #[serde(default)]
    rank: Option<f64>,
    #[serde(default)]
    downloads: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct SubtitleList {
    #[serde(default)]
    files: Vec<SubtitleFile>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WorkRef {
    Movie(u64),
    Series(u64),
    Episode { series: u64, season: u32, episode: u32 },
}

fn parse_positive(value: &str) -> Option<u32> {
    value.parse::<u32>().ok().filter(|number| *number > 0)
}

fn parse_tmdb_id(value: &str) -> Option<u64> {
    value.parse::<u64>().ok().filter(|id| *id > 0)
}

fn parse_work_ref(value: &str) -> Option<WorkRef> {
    let url = reqwest::Url::parse(value).ok()?;
    if url.scheme() != "https"
        || url.host_str()? != "cno.to"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return None;
    }

    let segments: Vec<&str> = url.path_segments()?.filter(|part| !part.is_empty()).collect();
    match segments.as_slice() {
        ["movie", id] => parse_tmdb_id(id).map(WorkRef::Movie),
        ["tv", id] => parse_tmdb_id(id).map(WorkRef::Series),
        ["tv", id, season, episode] => Some(WorkRef::Episode {
            series: parse_tmdb_id(id)?,
            season: parse_positive(season)?,
            episode: parse_positive(episode)?,
        }),
        _ => None,
    }
}

fn media_kind(kind: &str) -> Option<MediaKind> {
    match kind {
        "movie" => Some(MediaKind::Movie),
        "tv" => Some(MediaKind::Series),
        _ => None,
    }
}

fn title_url(kind: &str, id: u64) -> String {
    format!("{BASE}/{kind}/{id}")
}

fn episode_url(series: u64, season: u32, episode: u32) -> String {
    format!("{BASE}/tv/{series}/{season}/{episode}")
}

fn title_key(kind: &str, id: u64) -> String {
    format!("{kind}/{id}")
}


fn validate_image_url(value: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(value).map_err(|_| "Unsupported CNo image URL".to_owned())?;
    let host = url.host_str().unwrap_or_default();
    if !plain_https(&url)
        || !matches!(host, "image.tmdb.org" | "media.themoviedb.org")
    {
        return Err("Unsupported CNo image URL".to_owned());
    }
    Ok(url)
}

async fn fetch_image(url: &str) -> Result<super::ImageData, String> {
    let url = validate_image_url(url)?;
    let response = client()?
        .get(url)
        .send()
        .await
        .map_err(|error| format!("CNo image request failed: {error}"))?;
    super::site::read_image("CNo", response).await
}

const MEDIA_MAX_BYTES: usize = 32 * 1024 * 1024;

fn validate_media_url(value: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(value).map_err(|_| "Unsupported CNo media URL".to_owned())?;
    let host = url.host_str().unwrap_or_default().trim_end_matches('.');
    let allowed = host == "cno.to"
        || host.ends_with(".cno.to")
        || host == "lumenbox.top"
        || host.ends_with(".lumenbox.top");
    if !plain_https(&url)
        || !allowed
    {
        return Err("Unsupported CNo media URL".to_owned());
    }
    Ok(url)
}

/// CNo's HLS CDN rejects the webview's tauri.localhost Origin, so playlists,
/// keys and segments are fetched here with CNo's own Origin and Referer.
#[tauri::command]
pub async fn cno_media(url: String, range: Option<String>) -> Result<tauri::ipc::Response, String> {
    let url = validate_media_url(&url)?;
    let mut request = client()?
        .get(url)
        .header("origin", "https://cno.to")
        .header("referer", "https://cno.to/")
        .header("accept", "*/*");
    if let Some(range) = range {
        let valid = range
            .strip_prefix("bytes=")
            .and_then(|value| value.split('-').next())
            .is_some_and(|start| !start.is_empty() && start.chars().all(|c| c.is_ascii_digit()));
        if !valid {
            return Err("Unsupported range header".to_owned());
        }
        request = request.header("range", range);
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("CNo media request failed: {error}"))?;
    if response
        .content_length()
        .is_some_and(|length| length > MEDIA_MAX_BYTES as u64)
    {
        return Err("CNo media response exceeds the 32 MiB limit".to_owned());
    }
    if !response.status().is_success() {
        return Err(format!("CNo media request failed with HTTP {}", response.status()));
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("CNo media response could not be read: {error}"))?;
    if bytes.len() > MEDIA_MAX_BYTES {
        return Err("CNo media response exceeds the 32 MiB limit".to_owned());
    }
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}

fn poster_url(poster: &str) -> String {
    let poster = poster.trim();
    if poster.starts_with("https://") {
        poster.to_owned()
    } else if poster.starts_with('/') {
        format!("{TMDB_IMAGE_BASE}{poster}")
    } else if poster.is_empty() {
        String::new()
    } else {
        format!("{TMDB_IMAGE_BASE}/{poster}")
    }
}

fn media_work(title: &Title) -> Option<MediaWork> {
    let kind = media_kind(&title.kind)?;
    Some(MediaWork {
        id: format!("{CNO_PROVIDER_ID}:{}:{}", title.kind, title.id),
        provider: CNO_PROVIDER_ID.to_owned(),
        kind,
        title: title.title.clone(),
        url: title_url(&title.kind, title.id),
        image: poster_url(&title.poster),
        description: title.overview.clone(),
        genres: title.genres.clone(),
    })
}

fn card(title: &Title) -> Option<Card> {
    let _ = media_kind(&title.kind)?;
    Some(Card {
        name: title.title.clone(),
        url: title_url(&title.kind, title.id),
        image: poster_url(&title.poster),
        episode: None,
    })
}

/// The titles that can be watched, each once. Different titles of one name
/// ("The Office" has seven) carry their year, or nothing tells them apart.
fn cards(titles: impl IntoIterator<Item = Title>) -> Vec<Card> {
    let mut seen = HashSet::new();
    let titles: Vec<Title> = titles
        .into_iter()
        .filter(|title| title.playable != Some(false) && seen.insert(title_key(&title.kind, title.id)))
        .collect();
    let mut names: HashMap<String, usize> = HashMap::new();
    for title in &titles {
        *names.entry(title.title.to_lowercase()).or_default() += 1;
    }
    titles
        .iter()
        .filter_map(|title| {
            let mut card = card(title)?;
            if let (Some(year), true) = (title.year, names[&title.title.to_lowercase()] > 1) {
                card.name = format!("{} ({year})", card.name);
            }
            Some(card)
        })
        .collect()
}

fn parse_home(value: &Value) -> Result<Home, String> {
    let response: HomeResponse =
        serde_json::from_value(value.clone()).map_err(|error| format!("Invalid CNo home payload: {error}"))?;
    let mut rails = Vec::new();
    let hero = cards(response.hero);
    if !hero.is_empty() {
        rails.push(Rail { title: "Featured".to_owned(), items: hero });
    }
    for shelf in response.shelves {
        // Nothing on it is out yet, so nothing on it plays.
        if shelf.href == "/coming-soon" {
            continue;
        }
        let items = cards(shelf.items);
        if !items.is_empty() {
            rails.push(Rail { title: shelf.title, items });
        }
    }
    if rails.is_empty() {
        return Err("CNo home returned no playable titles".to_owned());
    }
    Ok(Home { rails, warnings: Vec::new() })
}

fn parse_search(value: &Value) -> Result<Vec<Card>, String> {
    let response: SearchResponse =
        serde_json::from_value(value.clone()).map_err(|error| format!("Invalid CNo search payload: {error}"))?;
    Ok(cards(response.results))
}

#[derive(Debug, Deserialize)]
struct Genre {
    id: u64,
    name: String,
}

/// Browse genres are `movie-<id>` or `tv-<id>`: CNo numbers movie and TV
/// genres separately, and the app's route allows a genre or a type, not both.
fn parse_genre_filter(value: &str) -> Option<(&'static str, u64)> {
    let (kind, id) = value.split_once('-')?;
    let kind = match kind {
        "movie" => "movie",
        "tv" => "tv",
        _ => return None,
    };
    let id = id.parse().ok().filter(|id| *id > 0)?;
    Some((kind, id))
}

fn browse_kind(catalog_type: Option<&str>) -> Result<&'static str, String> {
    match catalog_type.map(str::trim).filter(|value| !value.is_empty()) {
        None | Some("movies") => Ok("movie"),
        Some("series") => Ok("tv"),
        Some(_) => Err("Unsupported CNo catalog type".to_owned()),
    }
}

/// CNo's own orders. Without one it lists what is popular.
const SORTS: &[(&str, &str)] = &[("popular", "Popular"), ("new", "Newest"), ("top", "Top rated")];

/// The order asked for, or CNo's own when it is not one of these.
fn browse_sort(requested: Option<&str>) -> &'static str {
    SORTS.iter().map(|(value, _)| *value).find(|value| requested == Some(*value)).unwrap_or("popular")
}

fn browse_path(page: u32, genre: Option<&str>, catalog_type: Option<&str>, sort: &str) -> Result<String, String> {
    let page = page.max(1);
    let sort = if sort == "popular" { String::new() } else { format!("&sort={sort}") };
    match genre.map(str::trim).filter(|value| !value.is_empty()) {
        Some(genre) => {
            let (kind, id) = parse_genre_filter(genre).ok_or_else(|| "Unsupported CNo genre filter".to_owned())?;
            Ok(format!("/api/browse?type={kind}&genre={id}{sort}&page={page}"))
        }
        None => Ok(format!("/api/browse?type={}{sort}&page={page}", browse_kind(catalog_type)?)),
    }
}

fn genre_options(kind: &str, label_suffix: &str, value: &Value) -> Vec<crate::scrape::BrowseFilterOption> {
    serde_json::from_value::<Vec<Genre>>(value.clone())
        .unwrap_or_default()
        .into_iter()
        .filter(|genre| !genre.name.trim().is_empty())
        .map(|genre| crate::scrape::BrowseFilterOption {
            value: format!("{kind}-{}", genre.id),
            label: format!("{}{label_suffix}", genre.name.trim()),
        })
        .collect()
}

async fn fetch_browse_filters() -> Result<crate::scrape::BrowseFilterOptions, String> {
    let movies = get_json("/api/genres/movie").await?;
    let mut genres = genre_options("movie", "", &movies);
    // TV genres are listed too, marked so they read apart from movie ones.
    if let Ok(tv) = get_json("/api/genres/tv").await {
        genres.extend(genre_options("tv", " (series)", &tv));
    }
    Ok(crate::scrape::BrowseFilterOptions {
        genres,
        types: vec![
            crate::scrape::BrowseFilterOption { value: "movies".to_owned(), label: "Movies".to_owned() },
            crate::scrape::BrowseFilterOption { value: "series".to_owned(), label: "Series".to_owned() },
        ],
    })
}

async fn fetch_browse(
    page: u32,
    genre: Option<String>,
    catalog_type: Option<String>,
    sort_value: Option<String>,
) -> Result<crate::scrape::BrowseResult, String> {
    let sort = browse_sort(sort_value.as_deref());
    let path = browse_path(page, genre.as_deref(), catalog_type.as_deref(), sort)?;
    let items = parse_search(&get_json(&path).await?)?;
    Ok(crate::scrape::BrowseResult {
        items,
        sort_options: SORTS
            .iter()
            .map(|(value, label)| crate::scrape::BrowseSortOption {
                value: (*value).to_owned(),
                label: (*label).to_owned(),
            })
            .collect(),
        selected_sort: Some(sort.to_owned()),
        ascending: None,
    })
}

fn parse_movie(value: &Value) -> Result<Anime, String> {
    let detail: MovieDetail =
        serde_json::from_value(value.clone()).map_err(|error| format!("Invalid CNo movie payload: {error}"))?;
    let work = media_work(&detail.title).ok_or_else(|| "CNo movie has an unsupported type".to_owned())?;
    let playback_item = PlaybackItem {
        id: format!("{}:movie", work.id),
        work_id: work.id.clone(),
        number: 1,
        title: work.title.clone(),
        url: work.url.clone(),
    };
    Ok(Anime {
        name: work.title.clone(),
        work,
        episodes: Vec::new(),
        seasons: Vec::new(),
        playback_item: Some(playback_item),
        related: cards(detail.recommendations),
    })
}

/// The numbers of the episodes that have been shown, for each season in order.
///
/// CNo counts long anime through (One Piece's second season opens with episode
/// 62), and knows no "season 2, episode 1" there. It only gives how many a
/// season has, and that way of counting shows in the latest episode, whose
/// number is past the count of its own season and of those before it.
pub(super) fn shown_episodes<'a>(
    season_list: &'a [SeasonEntry],
    last_episode: Option<&EpisodeEntry>,
) -> Vec<(&'a SeasonEntry, std::ops::RangeInclusive<u32>)> {
    // Season 0 is TMDB "Specials"; the app's season route only accepts
    // positive numbers, so keep specials out instead of exposing a link
    // that cannot be opened.
    let mut seasons: Vec<&SeasonEntry> =
        season_list.iter().filter(|season| season.number > 0 && season.episodes > 0).collect();
    seasons.sort_by_key(|season| season.number);
    let last = last_episode.filter(|last| last.season > 0);
    let counted_through = last.is_some_and(|last| {
        let own = seasons.iter().find(|season| season.number == last.season).map_or(0, |season| season.episodes);
        let earlier: u32 = seasons.iter().filter(|season| season.number < last.season).map(|season| season.episodes).sum();
        own > 0 && earlier > 0 && last.episode > own.max(earlier)
    });
    let mut before = 0;
    seasons
        .into_iter()
        .filter_map(|season| {
            let first = if counted_through { before + 1 } else { 1 };
            before += season.episodes;
            let mut end = first + season.episodes - 1;
            if let Some(last) = last {
                if season.number > last.season {
                    return None;
                }
                if season.number == last.season {
                    end = end.min(last.episode);
                }
            }
            (first <= end).then_some((season, first..=end))
        })
        .collect()
}

/// "Episode 3 - The Name", or just the number when the name says no more.
fn episode_name(number: u32, title: Option<&str>) -> String {
    let title = title.map(str::trim).unwrap_or_default();
    if title.is_empty() || title.eq_ignore_ascii_case(&format!("Episode {number}")) {
        format!("Episode {number}")
    } else {
        format!("Episode {number} - {title}")
    }
}

/// `names` holds the episodes' titles by season and number, where they are known.
fn parse_tv(value: &Value, names: &HashMap<(u32, u32), String>) -> Result<Anime, String> {
    let detail: TvDetail =
        serde_json::from_value(value.clone()).map_err(|error| format!("Invalid CNo tv payload: {error}"))?;
    let work = media_work(&detail.title).ok_or_else(|| "CNo series has an unsupported type".to_owned())?;

    let mut seasons = Vec::new();
    let mut episodes = Vec::new();
    for (entry, numbers) in shown_episodes(&detail.season_list, detail.last_episode.as_ref()) {
        let season_id = format!("{}:season:{}", work.id, entry.number);
        let title = if entry.name.trim().is_empty() {
            format!("Season {}", entry.number)
        } else {
            entry.name.clone()
        };
        let season_episodes: Vec<Episode> = numbers
            .map(|number| Episode {
                id: format!("{season_id}:episode:{number}"),
                number,
                name: episode_name(number, names.get(&(entry.number, number)).map(String::as_str)),
                url: episode_url(detail.title.id, entry.number, number),
                season_id: Some(season_id.clone()),
                season_number: Some(entry.number),
                season_title: Some(title.clone()),
            })
            .collect();
        episodes.extend(season_episodes.iter().cloned());
        seasons.push(Season {
            id: season_id,
            number: entry.number,
            title,
            episodes: season_episodes,
        });
    }

    if seasons.is_empty() {
        return Err("CNo series returned no seasons".to_owned());
    }

    Ok(Anime {
        name: work.title.clone(),
        work,
        episodes,
        seasons,
        playback_item: None,
        related: cards(detail.recommendations),
    })
}

fn resolve_source_url(value: &str) -> Option<String> {
    let url = reqwest::Url::parse(value)
        .or_else(|_| reqwest::Url::parse(&format!("{BASE}{value}")))
        .ok()?;
    if url.scheme() != "https"
        || url.host_str()? != "cno.to"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    Some(url.to_string())
}

fn embed_provider(value: &str) -> Option<String> {
    let url = reqwest::Url::parse(value).ok()?;
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    url.host_str()
        .and_then(|host| host.split('.').next())
        .filter(|provider| !provider.is_empty())
        .map(str::to_owned)
}

fn source_from_entry(entry: SourceEntry) -> Option<Source> {
    let (src, target, mime) = match entry.kind.as_str() {
        "hls" => {
            let url = resolve_source_url(&entry.url)?;
            (
                url.clone(),
                PlaybackTarget::Direct { url },
                Some("application/vnd.apple.mpegurl".to_owned()),
            )
        }
        // The player only opens the hosts in EMBEDDED_PLAYER_HOSTS
        // (src/lib/embedded-player.ts); `provider` is the key there.
        "embed" => {
            let provider = embed_provider(&entry.url)?;
            (
                entry.url.clone(),
                PlaybackTarget::Embed { url: entry.url.clone(), provider },
                None,
            )
        }
        _ => return None,
    };

    Some(Source {
        label: if entry.label.trim().is_empty() {
            "Server".to_owned()
        } else {
            entry.label.clone()
        },
        res: None,
        premium: false,
        src,
        provider_id: CNO_PROVIDER_ID.to_owned(),
        server_id: entry.id.clone(),
        server_name: entry.label,
        target,
        mime,
        headers: BTreeMap::new(),
        referer: None,
        subtitles: Vec::new(),
        audio_tracks: Vec::new(),
        transcript: None,
        proxied: false,
    })
}

fn parse_sources(entries: Vec<SourceEntry>) -> Vec<Source> {
    entries.into_iter().filter_map(source_from_entry).collect()
}

const SERVER_PROBE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(6);

/// CNo's own servers behind the site's browser-only check. The app does not work
/// around it. They must not be asked either: after a visit to the site in a
/// browser on the same connection they answer for a while, and one then led the
/// list although its files are on hosts the app does not open.
const GATED_SERVERS: &[&str] = &["18", "19", "21", "22", "23"];

fn is_gated_server(url: &str) -> bool {
    url.strip_prefix("https://cno.to/api/s/")
        .and_then(|rest| rest.split('/').next())
        .is_some_and(|server| GATED_SERVERS.contains(&server))
}

/// The other servers of CNo's own are listed for titles they do not have, and
/// say so only when asked.
async fn server_answers(url: &str) -> bool {
    let Ok(client) = client() else { return false };
    let request = client
        .get(url)
        .header("origin", BASE)
        .header("referer", format!("{BASE}/"))
        .header("accept", "*/*")
        .timeout(SERVER_PROBE_TIMEOUT)
        .send();
    matches!(request.await, Ok(response) if response.status().is_success())
}

async fn keep_answering_servers(sources: Vec<Source>) -> Vec<Source> {
    // Asked together: anime lists three or four of them.
    let checks = sources
        .into_iter()
        .map(|source| async move {
            let keep = !is_own_server(&source) || (!is_gated_server(&source.src) && server_answers(&source.src).await);
            keep.then_some(source)
        })
        .collect();
    parallel(checks).await.into_iter().flatten().flatten().collect()
}

fn is_own_server(source: &Source) -> bool {
    matches!(source.target, PlaybackTarget::Direct { .. })
}

fn subtitle_tracks(value: &Value, kind: &str, id: u64, season: Option<u32>, episode: Option<u32>) -> Vec<SubtitleTrack> {
    let Ok(list) = serde_json::from_value::<SubtitleList>(value.clone()) else {
        return Vec::new();
    };
    let path = match (season, episode) {
        (Some(season), Some(episode)) => format!("{}/{season}/{episode}", title_key(kind, id)),
        _ => title_key(kind, id),
    };

    let mut chosen: Vec<SubtitleFile> = Vec::new();
    for file in list.files {
        let language = file.lang.trim();
        if language.is_empty() || file.id.trim().is_empty() {
            continue;
        }
        match chosen.iter_mut().find(|existing| existing.lang == file.lang) {
            Some(existing) => {
                let existing_rank = existing.rank.unwrap_or(0.0);
                let rank = file.rank.unwrap_or(0.0);
                let better = rank > existing_rank
                    || (rank == existing_rank
                        && file.downloads.unwrap_or(0) > existing.downloads.unwrap_or(0));
                if better {
                    *existing = file;
                }
            }
            None => chosen.push(file),
        }
    }

    let mut tracks: Vec<SubtitleTrack> = chosen
        .into_iter()
        .filter_map(|file| {
            let safe_id = file.id.trim();
            if !safe_id
                .chars()
                .all(|character| character.is_ascii_alphanumeric() || character == '-' || character == '_')
            {
                return None;
            }
            Some(SubtitleTrack {
                id: safe_id.to_owned(),
                label: if file.label.trim().is_empty() {
                    file.lang.clone()
                } else {
                    file.label
                },
                language: file.lang,
                url: format!("{BASE}/api/subs/file/{path}/{safe_id}.vtt"),
                format: "vtt".to_owned(),
                is_default: false,
            })
        })
        .collect();

    if let Some(default) = tracks.iter_mut().find(|track| track.language == "en") {
        default.is_default = true;
    }
    tracks
}

async fn fetch_home() -> Result<Home, String> {
    parse_home(&get_json("/api/home").await?)
}

async fn fetch_search(query: &str) -> Result<Vec<Card>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    if query.chars().count() > 200 {
        return Err("CNo search query is too long".to_owned());
    }
    let found = search_titles(query).await?;
    if !found.is_empty() {
        return Ok(cards(found));
    }
    // CNo looks for the whole text in its titles, so "Dune 2021", "breaking bad
    // season 2" and "فيلم العراب" find nothing. Its titles are whole works.
    let Some((title, year)) = crate::scrape::search_query::title_only(query) else {
        return Ok(Vec::new());
    };
    let mut found = search_titles(&title).await?;
    if year.is_some() {
        found.sort_by_key(|title| title.year != year);
    }
    Ok(cards(found))
}

/// The first two pages of a search; one page is 20 titles.
async fn search_titles(query: &str) -> Result<Vec<Title>, String> {
    let page = |number: u32| format!("/api/search?q={}&page={number}", urlencoding::encode(query));
    let read = |value: Value| {
        serde_json::from_value::<SearchResponse>(value).map_err(|error| format!("Invalid CNo search payload: {error}"))
    };
    let first = read(get_json(&page(1)).await?)?;
    let mut titles = first.results;
    // A word of one or two letters fits hundreds of titles: more of them say nothing.
    if first.total_pages > 1 && query.chars().count() > 2 {
        if let Ok(second) = get_json(&page(2)).await.and_then(read) {
            titles.extend(second.results);
        }
    }
    Ok(titles)
}

/// Each season's names take a request of their own. Longer series go without.
const NAMED_SEASONS_MAX: usize = 8;
const SEASON_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

async fn fetch_episode_names(series: u64, value: &Value) -> HashMap<(u32, u32), String> {
    let Ok(detail) = serde_json::from_value::<TvDetail>(value.clone()) else {
        return HashMap::new();
    };
    let seasons: Vec<u32> =
        shown_episodes(&detail.season_list, detail.last_episode.as_ref()).into_iter().map(|(season, _)| season.number).collect();
    if seasons.len() > NAMED_SEASONS_MAX {
        return HashMap::new();
    }
    let requests = seasons
        .into_iter()
        .map(|season| async move {
            let path = format!("/api/tv/{series}/season/{season}");
            // The page opens without names rather than wait for them or fail.
            let answer = tokio::time::timeout(SEASON_TIMEOUT, get_json(&path)).await.ok()?.ok()?;
            let detail: SeasonDetail = serde_json::from_value(answer).ok()?;
            Some(detail.episodes.into_iter().map(move |entry| ((season, entry.episode), entry.title)).collect::<Vec<_>>())
        })
        .collect();
    parallel(requests).await.into_iter().flatten().flatten().flatten().collect()
}

async fn fetch_detail(reference: WorkRef) -> Result<Anime, String> {
    match reference {
        WorkRef::Movie(id) => parse_movie(&get_json(&format!("/api/movie/{id}")).await?),
        WorkRef::Series(id) => {
            let value = get_json(&format!("/api/tv/{id}")).await?;
            let names = fetch_episode_names(id, &value).await;
            parse_tv(&value, &names)
        }
        WorkRef::Episode { .. } => Err("CNo episode URLs are not work details".to_owned()),
    }
}

async fn fetch_subtitles(kind: &str, id: u64, season: Option<u32>, episode: Option<u32>) -> Vec<SubtitleTrack> {
    // Movie and episode-scoped lists were both verified live on 2026-12-04;
    // an empty list with `pending: true` simply means no tracks are ready.
    let path = match (season, episode) {
        (Some(season), Some(episode)) => format!("/api/subs/list/{kind}/{id}/{season}/{episode}"),
        _ => format!("/api/subs/list/{kind}/{id}"),
    };
    match get_json(&path).await {
        Ok(value) => subtitle_tracks(&value, kind, id, season, episode),
        Err(_) => Vec::new(),
    }
}

async fn fetch_episode_sources(reference: WorkRef) -> Result<(Vec<Source>, String), String> {
    match reference {
        WorkRef::Movie(id) => {
            // Both at once: the film waits for its subtitles either way.
            let path = format!("/api/movie/{id}");
            let (value, subtitles) = tokio::join!(get_json(&path), fetch_subtitles("movie", id, None, None));
            let value = value?;
            let detail: MovieDetail = serde_json::from_value(value.clone())
                .map_err(|error| format!("Invalid CNo movie payload: {error}"))?;
            let mut sources = keep_answering_servers(parse_sources(detail.sources)).await;
            if sources.is_empty() {
                return Err("CNo returned no playable sources for this movie".to_owned());
            }
            sources.push(tmdb_player(CNO_PROVIDER_ID, &VIDMARIO, TmdbVideo::Movie(id)));
            if !subtitles.is_empty() {
                for source in &mut sources {
                    source.subtitles = subtitles.clone();
                }
            }
            Ok((sources, poster_url(&detail.title.poster)))
        }
        WorkRef::Episode { series, season, episode } => {
            // Verified live on 2026-12-04: this endpoint returns the show,
            // episode metadata and per-episode sources (the bare
            // `/api/tv/<id>/<season>/<episode>` path is a 404).
            let path = format!("/api/tv/{series}/episode/{season}/{episode}");
            let (value, subtitles) =
                tokio::join!(get_json(&path), fetch_subtitles("tv", series, Some(season), Some(episode)));
            let value = value?;
            let response: EpisodeResponse = serde_json::from_value(value)
                .map_err(|error| format!("Invalid CNo episode payload: {error}"))?;
            let mut sources = keep_answering_servers(parse_sources(response.sources)).await;
            if sources.is_empty() {
                return Err("CNo returned no playable sources for this episode".to_owned());
            }
            sources.push(tmdb_player(CNO_PROVIDER_ID, &VIDMARIO, TmdbVideo::Episode { series, season, episode }));
            if !subtitles.is_empty() {
                for source in &mut sources {
                    source.subtitles = subtitles.clone();
                }
            }
            let poster = response.show.map(|show| poster_url(&show.poster)).unwrap_or_default();
            Ok((sources, poster))
        }
        WorkRef::Series(_) => Err("CNo series playback requires an episode URL".to_owned()),
    }
}

async fn fetch_episode(url: &str) -> Result<EpisodeData, String> {
    let reference = parse_work_ref(url).ok_or_else(|| "Unsupported CNo playback URL".to_owned())?;
    let (sources, poster) = fetch_episode_sources(reference).await?;
    Ok(EpisodeData {
        sources,
        poster,
        thumbs: String::new(),
        thumbnail_page: String::new(),
        transcript: None,
    })
}

async fn build_playback_items(work: &MediaWork) -> Result<Vec<PlaybackItem>, String> {
    let reference = parse_work_ref(&work.url).ok_or_else(|| "Unsupported CNo work URL".to_owned())?;
    match reference {
        WorkRef::Movie(_) => Ok(vec![PlaybackItem {
            id: format!("{}:movie", work.id),
            work_id: work.id.clone(),
            number: 1,
            title: work.title.clone(),
            url: work.url.clone(),
        }]),
        WorkRef::Series(series) => {
            let detail = get_json(&format!("/api/tv/{series}")).await?;
            let response: TvDetail = serde_json::from_value(detail)
                .map_err(|error| format!("Invalid CNo tv payload: {error}"))?;
            Ok(shown_episodes(&response.season_list, response.last_episode.as_ref())
                .into_iter()
                .flat_map(|(season, numbers)| {
                    numbers.map(move |number| PlaybackItem {
                        id: format!("{}:season:{}:episode:{}", work.id, season.number, number),
                        work_id: work.id.clone(),
                        number,
                        title: format!("Episode {number}"),
                        url: episode_url(series, season.number, number),
                    })
                })
                .collect())
        }
        WorkRef::Episode { .. } => Err("CNo episode URLs are not work details".to_owned()),
    }
}

fn playback_offers_from_sources(sources: Vec<Source>) -> Vec<PlaybackOffer> {
    sources
        .into_iter()
        .map(|source| {
            let server = reqwest::Url::parse(&source.src)
                .ok()
                .and_then(|url| url.host_str().map(str::to_owned));
            let embed = matches!(source.target, PlaybackTarget::Embed { .. });
            PlaybackOffer {
                label: source.label,
                resolution: source.res,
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

fn validate_subtitle_url(url: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(url).map_err(|_| "Unsupported CNo subtitle URL".to_owned())?;
    if parsed.scheme() != "https"
        || parsed.host_str() != Some("cno.to")
        || parsed.port().is_some()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
        || !parsed.path().starts_with("/api/subs/file/")
    {
        return Err("Unsupported CNo subtitle URL".to_owned());
    }
    Ok(parsed)
}

async fn fetch_subtitle_track(url: &str, format: &str) -> Result<String, String> {
    let parsed = validate_subtitle_url(url)?;

    let format = format.trim().to_ascii_lowercase();
    if !matches!(format.as_str(), "vtt" | "text/vtt") {
        return Err("Unsupported CNo subtitle format; expected VTT".to_owned());
    }

    let response = client()?
        .get(parsed)
        .header("accept", "text/vtt, text/plain")
        .send()
        .await
        .map_err(|error| format!("CNo subtitle request failed: {error}"))?;
    if response
        .content_length()
        .is_some_and(|length| length > 2 * 1024 * 1024)
    {
        return Err("Subtitle file exceeds the 2 MiB limit".to_owned());
    }
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("CNo subtitle response could not be read: {error}"))?;
    if is_challenge(status, &headers, &bytes) {
        return Err(CHALLENGE_MESSAGE.to_owned());
    }
    if !status.is_success() {
        return Err(format!("CNo subtitle request failed with HTTP {status}"));
    }
    let body = String::from_utf8_lossy(&bytes);
    crate::scrape::parsing::tracks::normalize_subtitle_payload(&body, &format)
}

pub struct CnoAdapter;

impl ProviderAdapter for CnoAdapter {
    fn entry(&self) -> ProviderEntry {
        ProviderEntry {
            id: CNO_PROVIDER_ID.to_owned(),
            name: "CNo".to_owned(),
            capabilities: Capabilities::cno(),
        }
    }

    fn health_check(&self) -> AdapterFuture<'_, ()> {
        Box::pin(async { fetch_home().await.map(|_| ()) })
    }

    fn home(&self) -> AdapterFuture<'_, Home> {
        Box::pin(async {
            let mut home = fetch_home().await?;
            crate::providers::clean_provider_home(&mut home);
            Ok(home)
        })
    }

    fn browse_filters(&self) -> AdapterFuture<'_, crate::scrape::BrowseFilterOptions> {
        Box::pin(fetch_browse_filters())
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
            let reference = parse_work_ref(&url).ok_or_else(|| "Unsupported CNo work URL".to_owned())?;
            let mut anime = fetch_detail(reference).await?;
            crate::providers::clean_provider_anime(&mut anime);
            Ok(anime)
        })
    }

    fn episode(&self, _app: AppHandle, url: String) -> AdapterFuture<'_, EpisodeData> {
        Box::pin(async move { fetch_episode(&url).await })
    }

    fn image(&self, url: String) -> AdapterFuture<'_, super::ImageData> {
        Box::pin(async move { fetch_image(&url).await })
    }

    fn owns_image_host(&self, host: &str) -> bool {
        matches!(host, "image.tmdb.org" | "media.themoviedb.org")
    }

    fn subtitle_track(&self, url: String, format: String) -> AdapterFuture<'_, String> {
        Box::pin(async move { fetch_subtitle_track(&url, &format).await })
    }

    fn work(&self, url: String) -> AdapterFuture<'_, Option<MediaWork>> {
        Box::pin(async move {
            let reference = parse_work_ref(&url).ok_or_else(|| "Unsupported CNo work URL".to_owned())?;
            let detail = fetch_detail(reference).await?;
            let mut work = detail.work;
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
            Ok(Some(playback_offers_from_sources(playback.sources)))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const HOME: &str = include_str!("../../tests/fixtures/cno/home.json");
    const SEARCH: &str = include_str!("../../tests/fixtures/cno/search.json");
    const MOVIE: &str = include_str!("../../tests/fixtures/cno/movie.json");
    const TV: &str = include_str!("../../tests/fixtures/cno/tv.json");
    const TV_EPISODE: &str = include_str!("../../tests/fixtures/cno/tv-episode.json");
    const SUBTITLES: &str = include_str!("../../tests/fixtures/cno/subtitles.json");
    const SUBTITLES_TV: &str = include_str!("../../tests/fixtures/cno/subtitles-tv.json");
    const MOVIE_AR_VTT: &str = include_str!("../../tests/fixtures/cno/movie-ar.vtt");

    #[test]
    fn image_urls_are_limited_to_tmdb_hosts() {
        assert!(validate_image_url("https://image.tmdb.org/t/p/w500/poster.jpg").is_ok());
        assert!(validate_image_url("https://media.themoviedb.org/t/p/w500/poster.jpg").is_ok());
        assert!(validate_image_url("http://image.tmdb.org/t/p/w500/poster.jpg").is_err());
        assert!(validate_image_url("https://image.tmdb.org.evil.test/poster.jpg").is_err());
        assert!(validate_image_url("https://image.tmdb.org:8443/poster.jpg").is_err());
    }

    #[test]
    fn media_urls_are_limited_to_cno_hosts() {
        assert!(validate_media_url("https://cno.to/api/s/21/movie/1?v=3").is_ok());
        assert!(validate_media_url("https://v.lumenbox.top/hls/master.m3u8").is_ok());
        assert!(validate_media_url("https://evilcno.to/hls/master.m3u8").is_err());
        assert!(validate_media_url("http://v.lumenbox.top/hls/master.m3u8").is_err());
        assert!(validate_media_url("https://v.lumenbox.top/hls/master.m3u8#frag").is_err());
    }

    fn value(source: &str) -> Value {
        serde_json::from_str(source).expect("fixture is valid JSON")
    }

    #[test]
    fn home_maps_hero_and_shelves_to_cards() {
        let home = parse_home(&value(HOME)).expect("home parses");
        assert_eq!(home.rails[0].title, "Featured");
        assert!(home.rails.iter().any(|rail| rail.title == "Top 10 Movies Today"));
        let first = &home.rails[0].items[0];
        assert_eq!(first.name, "No Country for Old Men");
        assert_eq!(first.url, "https://cno.to/movie/6977");
        assert_eq!(first.image, "https://image.tmdb.org/t/p/w500/6d5XOczc226jECq0LIX0siKtgHR.jpg");
    }

    #[test]
    fn search_keeps_movies_and_series_with_stable_urls() {
        let results = parse_search(&value(SEARCH)).expect("search parses");
        assert_eq!(results.len(), 5);
        assert_eq!(results[0].url, "https://cno.to/tv/2287");
        assert_eq!(results[1].url, "https://cno.to/movie/414906");
    }

    #[test]
    fn movie_detail_exposes_one_playback_item_and_all_sources() {
        let movie = parse_movie(&value(MOVIE)).expect("movie parses");
        assert_eq!(movie.work.id, "cno:movie:414906");
        assert_eq!(movie.work.kind, MediaKind::Movie);
        assert_eq!(movie.name, "The Batman");
        assert_eq!(movie.playback_item.as_ref().unwrap().number, 1);
        assert_eq!(movie.playback_item.as_ref().unwrap().url, "https://cno.to/movie/414906");

        let detail: MovieDetail = serde_json::from_value(value(MOVIE)).unwrap();
        let sources = parse_sources(detail.sources);
        assert_eq!(sources.len(), 3);
        assert_eq!(sources[0].label, "Server 21");
        assert_eq!(sources[0].mime.as_deref(), Some("application/vnd.apple.mpegurl"));
        assert_eq!(sources[0].src, "https://cno.to/api/s/21/movie/414906?v=3");
        assert_eq!(sources[0].provider_id, "cno");
        assert!(matches!(
            &sources[0].target,
            PlaybackTarget::Direct { url } if url == "https://cno.to/api/s/21/movie/414906?v=3"
        ));
        assert_eq!(
            &sources[1].target,
            &PlaybackTarget::Embed {
                url: "https://vidfast.vc/movie/414906?autoPlay=true".to_owned(),
                provider: "vidfast".to_owned(),
            }
        );
        assert!(matches!(
            &sources[2].target,
            PlaybackTarget::Embed { provider, .. } if provider == "cinesrc"
        ));
    }

    #[test]
    fn series_detail_builds_seasons_and_episode_urls_from_season_list() {
        let series = parse_tv(&value(TV), &HashMap::new()).expect("tv parses");
        assert_eq!(series.work.id, "cno:tv:2287");
        assert_eq!(series.work.kind, MediaKind::Series);
        assert_eq!(series.seasons.len(), 3);
        assert_eq!(series.seasons[0].number, 1);
        assert_eq!(series.seasons[0].episodes.len(), 34);
        assert_eq!(series.episodes.len(), 120);
        assert_eq!(series.episodes[0].url, "https://cno.to/tv/2287/1/1");
        assert_eq!(
            series.episodes[0].id,
            "cno:tv:2287:season:1:episode:1"
        );
        assert!(series.playback_item.is_none());
    }

    #[test]
    fn tv_episode_sources_are_mapped_to_embeds() {
        let response: EpisodeResponse = serde_json::from_value(value(TV_EPISODE)).unwrap();
        assert_eq!(response.show.as_ref().unwrap().title, "Batman");
        assert_eq!(response.episode.as_ref().unwrap()["season"].as_u64(), Some(1));
        let sources = parse_sources(response.sources);
        assert_eq!(sources.len(), 2);
        assert!(matches!(
            &sources[0].target,
            PlaybackTarget::Embed { url, provider }
                if url == "https://vidfast.vc/tv/2287/1/1?autoPlay=true&nextButton=true&autoNext=true"
                    && provider == "vidfast"
        ));
        assert_eq!(sources[0].label, "Player 2");
        assert_eq!(sources[0].server_id, "p1-tv-2287-1-1");
        assert!(matches!(
            &sources[1].target,
            PlaybackTarget::Embed { provider, .. } if provider == "cinesrc"
        ));
    }

    #[test]
    fn sources_map_to_offers_without_inventing_metadata() {
        let detail: MovieDetail = serde_json::from_value(value(MOVIE)).unwrap();
        let offers = playback_offers_from_sources(parse_sources(detail.sources));
        assert_eq!(offers.len(), 3);
        assert!(!offers[0].embed);
        assert_eq!(offers[0].resolution, None);
        assert_eq!(offers[0].server.as_deref(), Some("cno.to"));
        assert_eq!(offers[0].mime.as_deref(), Some("application/vnd.apple.mpegurl"));
        assert!(offers[1].embed);
        assert_eq!(offers[1].server.as_deref(), Some("vidfast.vc"));
        assert!(offers.iter().all(|offer| offer.subtitles.is_empty()));
    }

    #[test]
    fn subtitles_are_deduplicated_per_language_with_provider_urls() {
        let tracks = subtitle_tracks(&value(SUBTITLES), "movie", 414906, None, None);
        let english: Vec<_> = tracks.iter().filter(|track| track.language == "en").collect();
        assert_eq!(english.len(), 1);
        assert_eq!(english[0].id, "os-1957626204");
        assert_eq!(
            english[0].url,
            "https://cno.to/api/subs/file/movie/414906/os-1957626204.vtt"
        );
        assert!(english[0].is_default);
        assert!(tracks.iter().any(|track| track.language == "ar"));
    }

    #[test]
    fn browse_paths_map_types_and_genres() {
        assert_eq!(browse_path(1, None, None, "popular").unwrap(), "/api/browse?type=movie&page=1");
        assert_eq!(browse_path(3, None, Some("series"), "popular").unwrap(), "/api/browse?type=tv&page=3");
        assert_eq!(browse_path(2, Some("movie-16"), None, "popular").unwrap(), "/api/browse?type=movie&genre=16&page=2");
        assert_eq!(browse_path(1, Some("tv-10759"), None, "new").unwrap(), "/api/browse?type=tv&genre=10759&sort=new&page=1");
        assert!(browse_path(1, Some("anime-1"), None, "popular").is_err());
        assert!(browse_path(1, Some("movie-x"), None, "popular").is_err());
        assert!(browse_path(1, None, Some("ova"), "popular").is_err());
        assert_eq!(browse_sort(Some("top")), "top");
        assert_eq!(browse_sort(Some("box&x=1")), "popular");
        assert_eq!(browse_sort(None), "popular");
    }

    fn series(seasons: Value, last: Value) -> Value {
        json!({
            "type": "tv", "id": 7, "title": "Made up", "seasonList": seasons, "lastEpisode": last,
            "recommendations": [
                { "type": "movie", "id": 8, "title": "Also made up" },
                { "type": "movie", "id": 9, "title": "Not out", "playable": false }
            ]
        })
    }

    #[test]
    fn a_series_counted_through_keeps_its_own_numbers() {
        let value = series(
            json!([
                { "number": 0, "name": "Specials", "episodes": 5 },
                { "number": 1, "episodes": 60 },
                { "number": 2, "episodes": 16 },
                { "number": 3, "episodes": 10 }
            ]),
            json!({ "season": 3, "episode": 80 }),
        );
        let anime = parse_tv(&value, &HashMap::new()).unwrap();
        let ends: Vec<_> = anime
            .seasons
            .iter()
            .map(|season| (season.episodes[0].number, season.episodes.last().unwrap().number))
            .collect();
        assert_eq!(ends, [(1, 60), (61, 76), (77, 80)]);
        assert_eq!(anime.seasons[1].episodes[0].url, "https://cno.to/tv/7/2/61");
    }

    #[test]
    fn episodes_not_shown_yet_are_left_out_and_names_are_kept() {
        let value = series(
            json!([
                { "number": 1, "episodes": 3 }, { "number": 2, "episodes": 4 }, { "number": 3, "episodes": 1 }
            ]),
            json!({ "season": 2, "episode": 2 }),
        );
        let names = HashMap::from([((1, 1), "The Start".to_owned()), ((1, 2), "Episode 2".to_owned())]);
        let anime = parse_tv(&value, &names).unwrap();
        assert_eq!(anime.seasons.iter().map(|season| season.episodes.len()).collect::<Vec<_>>(), [3, 2]);
        assert_eq!(anime.episodes[0].name, "Episode 1 - The Start");
        assert_eq!(anime.episodes[1].name, "Episode 2");
        assert_eq!(anime.episodes[3].url, "https://cno.to/tv/7/2/1");
        assert_eq!(anime.related.iter().map(|card| card.name.as_str()).collect::<Vec<_>>(), ["Also made up"]);
        // Without a latest episode every listed one stays.
        let unknown = series(json!([{ "number": 1, "episodes": 3 }]), Value::Null);
        assert_eq!(parse_tv(&unknown, &HashMap::new()).unwrap().episodes.len(), 3);
    }

    #[test]
    fn titles_of_one_name_show_their_year_and_none_repeats() {
        let found = parse_search(&json!({ "results": [
            { "type": "tv", "id": 1, "title": "Harbour", "year": 2005 },
            { "type": "tv", "id": 2, "title": "Harbour", "year": 2001 },
            { "type": "tv", "id": 1, "title": "Harbour", "year": 2005 },
            { "type": "movie", "id": 1, "title": "Harbour Nights", "year": 1999 },
            { "type": "movie", "id": 3, "title": "Unreleased", "playable": false }
        ] }))
        .unwrap();
        let names: Vec<_> = found.iter().map(|card| card.name.as_str()).collect();
        assert_eq!(names, ["Harbour (2005)", "Harbour (2001)", "Harbour Nights"]);
    }

    #[test]
    fn home_leaves_out_what_is_not_out_yet() {
        let item = json!([{ "type": "movie", "id": 1, "title": "Harbour" }]);
        let home = parse_home(&json!({ "shelves": [
            { "title": "Soon", "href": "/coming-soon", "items": item },
            { "title": "Popular", "href": "/tv", "items": item }
        ] }))
        .unwrap();
        assert_eq!(home.rails.iter().map(|rail| rail.title.as_str()).collect::<Vec<_>>(), ["Popular"]);
    }

    #[test]
    fn servers_behind_the_sites_check_are_left_out() {
        assert!(is_gated_server("https://cno.to/api/s/21/movie/1?v=3"));
        assert!(is_gated_server("https://cno.to/api/s/18/tv/1/1/1"));
        assert!(!is_gated_server("https://cno.to/api/s/20/movie/1"));
        assert!(!is_gated_server("https://cinesrc.st/embed/movie/1"));
    }

    #[test]
    fn the_anime_player_is_named_for_the_frontend_allowlist() {
        let sources = parse_sources(
            serde_json::from_value(json!([
                { "id": "a", "kind": "embed", "label": "Anime Player", "url": "https://ani.pm/embed/ani/1/1/sub" }
            ]))
            .unwrap(),
        );
        assert!(matches!(&sources[0].target, PlaybackTarget::Embed { provider, .. } if provider == "ani"));
    }

    #[test]
    fn browse_genres_are_scoped_by_kind() {
        let options = genre_options("tv", " (series)", &value(r#"[{"id":10759,"name":"Action & Adventure"},{"id":1,"name":" "}]"#));
        assert_eq!(options.len(), 1);
        assert_eq!(options[0].value, "tv-10759");
        assert_eq!(options[0].label, "Action & Adventure (series)");
    }

    #[test]
    fn work_refs_accept_only_canonical_cno_urls() {
        assert_eq!(parse_work_ref("https://cno.to/movie/414906"), Some(WorkRef::Movie(414906)));
        assert_eq!(parse_work_ref("https://cno.to/tv/2287"), Some(WorkRef::Series(2287)));
        assert_eq!(
            parse_work_ref("https://cno.to/tv/2287/1/2"),
            Some(WorkRef::Episode { series: 2287, season: 1, episode: 2 })
        );
        assert_eq!(parse_work_ref("https://evil.example/movie/1"), None);
        assert_eq!(parse_work_ref("http://cno.to/movie/1"), None);
        assert_eq!(parse_work_ref("https://cno.to/movie/1?x=1"), None);
        assert_eq!(parse_work_ref("https://cno.to/tv/2287/0/1"), None);
    }

    #[test]
    fn subtitle_track_rejects_urls_outside_the_cno_subtitle_api() {
        for url in [
            "https://evil.example/api/subs/file/movie/1/a.vtt",
            "http://cno.to/api/subs/file/movie/1/a.vtt",
            "https://cno.to:8443/api/subs/file/movie/1/a.vtt",
            "https://cno.to/api/movie/1",
            "https://cno.to/api/subs/file/movie/1/a.vtt?redirect=https://evil.example",
        ] {
            assert!(validate_subtitle_url(url).is_err(), "{url}");
        }
        assert!(validate_subtitle_url("https://cno.to/api/subs/file/movie/1/os-1.vtt").is_ok());
    }

    #[test]
    fn cloudflare_challenges_are_reported_as_such() {
        use reqwest::header::{HeaderMap, HeaderValue};

        let mut mitigated = HeaderMap::new();
        mitigated.insert("cf-mitigated", HeaderValue::from_static("challenge"));
        assert!(is_challenge(
            reqwest::StatusCode::FORBIDDEN,
            &mitigated,
            b"{}"
        ));

        let html = b"<html><head><title>Just a moment...</title></head></html>";
        assert!(is_challenge(
            reqwest::StatusCode::FORBIDDEN,
            &HeaderMap::new(),
            html
        ));

        // A successful JSON payload that merely mentions the marker is not a challenge.
        assert!(!is_challenge(
            reqwest::StatusCode::OK,
            &HeaderMap::new(),
            br#"{"title":"Just a moment","type":"movie","id":1}"#
        ));
    }

    #[test]
    fn tv_subtitles_use_episode_scoped_urls() {
        let tracks = subtitle_tracks(&value(SUBTITLES_TV), "tv", 76479, Some(1), Some(1));
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].id, "os-1956414629");
        assert_eq!(
            tracks[0].url,
            "https://cno.to/api/subs/file/tv/76479/1/1/os-1956414629.vtt"
        );
        assert!(tracks[0].is_default);
    }

    #[test]
    fn real_arabic_vtt_is_normalized_and_provider_errors_are_rejected() {
        let normalized =
            crate::scrape::parsing::tracks::normalize_subtitle_payload(MOVIE_AR_VTT, "vtt")
                .expect("the recorded Arabic track is valid VTT");
        assert!(normalized.starts_with("WEBVTT\n"));
        assert!(normalized.contains("ستوديوهات مارفل"));

        // CNo answers a missing subtitle track with a JSON error body; the
        // normalizer must reject it instead of showing broken captions.
        assert!(crate::scrape::parsing::tracks::normalize_subtitle_payload(
            r#"{"error":"No such subtitle"}"#,
            "vtt"
        )
        .is_err());
    }

    #[test]
    fn provider_entry_reports_cno_capabilities() {
        let entry = CnoAdapter.entry();
        assert_eq!(entry.id, "cno");
        assert!(entry.capabilities.movies);
        assert!(entry.capabilities.series);
        assert!(!entry.capabilities.anime);
        assert!(entry.capabilities.subtitles);
        assert!(entry.capabilities.servers);
        assert!(entry.capabilities.embeds);
    }

    #[test]
    fn unsupported_source_kinds_and_relative_embeds_are_dropped() {
        let entries: Vec<SourceEntry> = serde_json::from_value(json!([
            { "id": "x", "kind": "dash", "label": "DASH", "url": "/api/x" },
            { "id": "y", "kind": "embed", "label": "Bad", "url": "/relative" },
            { "id": "z", "kind": "hls", "label": "HLS", "url": "https://evil.example/m.m3u8" }
        ]))
        .unwrap();
        assert!(parse_sources(entries).is_empty());
    }

}
