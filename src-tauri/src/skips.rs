//! Openings, endings, recaps and previews that can be skipped. The times come
//! from two community databases, AniSkip and TheIntroDB; `pick` decides which
//! of them fit the video being watched.

mod pick;

use crate::providers::{self, Capability};
use pick::{Kind, Part, Record};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    future::Future,
    sync::{Arc, LazyLock, Mutex, OnceLock, RwLock},
    time::{Duration, Instant},
};

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
const MAL_ID_CACHE_TTL: Duration = Duration::from_secs(24 * 60 * 60);
const MAL_ID_CACHE_CAPACITY: usize = 128;

/// Anime3rb puts its logo before every episode: its files run 4 seconds longer
/// than the episodes the databases know, and everything happens 4 seconds later.
const ANIME3RB_LOGO_S: f64 = 4.0;
const RETRY_DELAYS: [Duration; 2] = [Duration::from_millis(250), Duration::from_millis(750)];

static SKIP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
static MAL_ID_CACHE: OnceLock<RwLock<MalIdCache>> = OnceLock::new();

fn client() -> &'static reqwest::Client {
    SKIP_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(REQUEST_TIMEOUT)
            .build()
            .expect("valid skip lookup HTTP client configuration")
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Skips {
    /// Everything the viewer can skip, in order and never overlapping.
    pub ranges: Vec<Part>,
    /// The openings and endings certain enough to be skipped without asking.
    pub auto_ranges: Vec<Part>,
}

impl Skips {
    fn new(parts: Vec<Part>) -> Self {
        let auto_ranges =
            parts.iter().filter(|part| part.sure && matches!(part.kind, Kind::Opening | Kind::Ending)).cloned().collect();
        Self { ranges: parts, auto_ranges }
    }
}

#[derive(Debug)]
struct LookupError {
    message: String,
    retryable: bool,
}

impl LookupError {
    fn retryable(message: impl Into<String>) -> Self {
        Self { message: message.into(), retryable: true }
    }

    fn permanent(message: impl Into<String>) -> Self {
        Self { message: message.into(), retryable: false }
    }

    fn from_status(status: reqwest::StatusCode, provider: &str) -> Self {
        let retryable = status == reqwest::StatusCode::REQUEST_TIMEOUT
            || status == reqwest::StatusCode::TOO_MANY_REQUESTS
            || status.is_server_error();
        let message = format!("{provider} returned HTTP {status}");
        if retryable { Self::retryable(message) } else { Self::permanent(message) }
    }
}

// AniSkip uses 404 when no skip records match the requested episode/duration.
fn is_aniskip_no_data_status(status: reqwest::StatusCode) -> bool {
    status == reqwest::StatusCode::NOT_FOUND
}

async fn retry_lookup<T, F, Fut>(
    mut operation: F,
    delays: &[Duration],
) -> Result<T, String>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<T, LookupError>>,
{
    for attempt in 0..=delays.len() {
        match operation().await {
            Ok(value) => return Ok(value),
            Err(error) if !error.retryable => return Err(error.message),
            Err(error) => {
                if let Some(delay) = delays.get(attempt) {
                    tokio::time::sleep(*delay).await;
                } else {
                    return Err(error.message);
                }
            }
        }
    }

    unreachable!("retry loop always returns a value or an error")
}

#[derive(Clone)]
struct MalIdCacheEntry {
    mal_id: u64,
    expires_at: Instant,
}

#[derive(Default)]
struct MalIdCache {
    entries: HashMap<String, MalIdCacheEntry>,
}

impl MalIdCache {
    fn key(title: &str) -> String {
        title.trim().to_lowercase()
    }

    fn get(&mut self, title: &str, now: Instant) -> Option<u64> {
        let key = Self::key(title);
        match self.entries.get(&key).cloned() {
            Some(entry) if entry.expires_at > now => Some(entry.mal_id),
            Some(_) => {
                self.entries.remove(&key);
                None
            }
            None => None,
        }
    }

    fn insert(&mut self, title: &str, mal_id: u64, now: Instant) {
        let key = Self::key(title);
        if key.is_empty() {
            return;
        }

        self.entries.retain(|_, entry| entry.expires_at > now);
        if !self.entries.contains_key(&key) && self.entries.len() >= MAL_ID_CACHE_CAPACITY {
            if let Some(oldest) = self.entries
                .iter()
                .min_by_key(|(_, entry)| entry.expires_at)
                .map(|(key, _)| key.clone())
            {
                self.entries.remove(&oldest);
            }
        }

        self.entries.insert(key, MalIdCacheEntry {
            mal_id,
            expires_at: now + MAL_ID_CACHE_TTL,
        });
    }
}

fn cached_mal_id(title: &str) -> Option<u64> {
    let cache = MAL_ID_CACHE.get_or_init(|| RwLock::new(MalIdCache::default()));
    let mut cache = cache.write().unwrap_or_else(|poisoned| poisoned.into_inner());
    cache.get(title, Instant::now())
}

fn cache_mal_id(title: &str, mal_id: u64) {
    let cache = MAL_ID_CACHE.get_or_init(|| RwLock::new(MalIdCache::default()));
    let mut cache = cache.write().unwrap_or_else(|poisoned| poisoned.into_inner());
    cache.insert(title, mal_id, Instant::now());
}

/// The season a title names: "Season 2", "2nd Season", "S2", "Second Season",
/// "الموسم 2", "II", or a small trailing number ("Spy x Family 2").
fn season_marker(title: &str) -> Option<u32> {
    let lower = title.to_lowercase();
    static PATTERNS: LazyLock<[Regex; 4]> = LazyLock::new(|| [
        r"\bseason\s*(\d{1,2})\b",
        r"\b(\d{1,2})(?:st|nd|rd|th)\s+season\b",
        r"\bs(\d{1,2})\b",
        r"الموسم\s*(\d{1,2})",
    ]
    .map(|source| Regex::new(source).expect("valid season pattern")));
    for pattern in PATTERNS.iter() {
        if let Some(number) = pattern
            .captures(&lower)
            .and_then(|captures| captures.get(1)?.as_str().parse::<u32>().ok())
        {
            return Some(number);
        }
    }
    let words = [("second", 2), ("third", 3), ("fourth", 4), ("fifth", 5), ("sixth", 6)];
    for (word, number) in words {
        if lower.contains(&format!("{word} season")) {
            return Some(number);
        }
    }
    let trimmed = lower.trim_end_matches(|c: char| !c.is_alphanumeric());
    let last = trimmed.rsplit(|c: char| c.is_whitespace()).next().unwrap_or("");
    match last {
        "ii" => return Some(2),
        "iii" => return Some(3),
        "iv" => return Some(4),
        _ => {}
    }
    if trimmed.contains(' ') {
        if let Ok(number) = last.parse::<u32>() {
            if (2..=9).contains(&number) {
                return Some(number);
            }
        }
    }
    None
}

/// AniList's single best `Media(search:)` hit was often another season of the
/// same show (a "Season 2" title matched season 1), so skip times landed on
/// the wrong moments. Take a page of hits and keep the one whose own titles
/// name the same season; with no such hit for a later season, report none.
fn parse_mal_id_response(body: Value, title: &str) -> Result<Option<u64>, LookupError> {
    if body.get("errors").and_then(Value::as_array).is_some_and(|errors| !errors.is_empty()) {
        return Err(LookupError::retryable("AniList returned GraphQL errors"));
    }

    let media = body.pointer("/data/Page/media")
        .and_then(Value::as_array)
        .ok_or_else(|| LookupError::retryable("AniList response did not contain data.Page.media"))?;

    let names = |item: &Value| -> Vec<String> {
        ["/title/romaji", "/title/english"]
            .iter()
            .filter_map(|pointer| item.pointer(pointer).and_then(Value::as_str))
            .chain(item.get("synonyms").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str))
            .map(str::to_owned)
            .collect()
    };
    let letters = |text: &str| text.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect::<String>();
    let named = media.iter().find(|item| {
        item.get("idMal").is_some_and(Value::is_u64) && names(item).iter().any(|name| letters(name) == letters(title))
    });
    if let Some(mal) = named.and_then(|item| item.get("idMal")?.as_u64()) {
        return Ok(Some(mal));
    }

    let wanted = season_marker(title).unwrap_or(1);
    let mut first = None;
    for item in media {
        let Some(mal) = item.get("idMal").and_then(Value::as_u64) else { continue };
        first.get_or_insert(mal);
        let season = names(item).iter().filter_map(|name| season_marker(name)).next().unwrap_or(1);
        if season == wanted {
            return Ok(Some(mal));
        }
    }
    // A first-season title keeps the old best-hit behaviour.
    Ok(if wanted == 1 { first } else { None })
}

async fn mal_id_lookup(title: &str) -> Result<Option<u64>, LookupError> {
    let response = client()
        .post("https://graphql.anilist.co")
        .json(&json!({
            "query": "query($s:String){Page(perPage:8){media(search:$s,type:ANIME){idMal title{romaji english} synonyms}}}",
            "variables": { "s": title }
        }))
        .send()
        .await
        .map_err(|error| LookupError::retryable(format!("AniList request failed: {error}")))?;

    let status = response.status();
    if !status.is_success() {
        return Err(LookupError::from_status(status, "AniList"));
    }

    let body = response.json::<Value>().await
        .map_err(|error| LookupError::retryable(format!("AniList response was invalid: {error}")))?;
    parse_mal_id_response(body, title)
}

async fn mal_id(title: &str) -> Result<Option<u64>, String> {
    if title.trim().is_empty() {
        return Ok(None);
    }

    if let Some(mal_id) = cached_mal_id(title) {
        return Ok(Some(mal_id));
    }

    let result = retry_lookup(|| mal_id_lookup(title), &RETRY_DELAYS).await?;
    if let Some(mal_id) = result {
        cache_mal_id(title, mal_id);
    }
    Ok(result)
}

fn is_valid_aniskip_result(item: &Value) -> bool {
    let has_skip_type = item
        .get("skipType")
        .and_then(Value::as_str)
        .is_some_and(|kind| matches!(kind, "op" | "ed" | "mixed-op" | "mixed-ed" | "recap"));
    let interval = item.get("interval").and_then(Value::as_object);
    let start = interval
        .and_then(|value| value.get("startTime"))
        .and_then(Value::as_f64);
    let end = interval
        .and_then(|value| value.get("endTime"))
        .and_then(Value::as_f64);

    has_skip_type
        && start.is_some_and(|value| value.is_finite() && value >= 0.0)
        && end.is_some_and(f64::is_finite)
        && matches!((start, end), (Some(start), Some(end)) if end > start)
}

fn parse_aniskip_response(body: Value) -> Result<Option<Vec<Value>>, LookupError> {
    let found = body.get("found").and_then(Value::as_bool)
        .ok_or_else(|| LookupError::retryable("AniSkip response did not contain a valid found flag"))?;
    let results = body.get("results").and_then(Value::as_array)
        .ok_or_else(|| LookupError::retryable("AniSkip response did not contain a results array"))?;

    if !found {
        if !results.is_empty() {
            return Err(LookupError::retryable("AniSkip returned results while found was false"));
        }
        return Ok(None);
    }

    if results.is_empty() {
        return Err(LookupError::retryable("AniSkip marked results as found but returned an empty array"));
    }
    if results.iter().any(|item| !is_valid_aniskip_result(item)) {
        return Err(LookupError::retryable("AniSkip returned malformed skip result data"));
    }

    Ok(Some(results.clone()))
}

/// AniSkip's records for an episode, best for a video of `length` seconds first.
async fn aniskip_records(mal: u64, episode: u32, length: f64) -> Result<Vec<Record>, String> {
    let url = format!(
        "https://api.aniskip.com/v2/skip-times/{mal}/{episode}?types[]=op&types[]=ed&types[]=recap&types[]=mixed-op&types[]=mixed-ed&episodeLength={length:.3}"
    );

    let found = retry_lookup(|| async {
        let response = client().get(&url).header("user-agent", UA).send().await
            .map_err(|error| LookupError::retryable(format!("AniSkip request failed: {error}")))?;

        let status = response.status();
        if is_aniskip_no_data_status(status) {
            return Ok(None);
        }
        if !status.is_success() {
            return Err(LookupError::from_status(status, "AniSkip"));
        }

        let body = response.json::<Value>().await
            .map_err(|error| LookupError::retryable(format!("AniSkip response was invalid: {error}")))?;
        parse_aniskip_response(body)
    }, &RETRY_DELAYS).await?;
    Ok(found.unwrap_or_default().iter().filter_map(aniskip_record).collect())
}

fn aniskip_record(item: &Value) -> Option<Record> {
    let kind = item.get("skipType").and_then(Value::as_str)?;
    Some(Record {
        kind: match kind {
            "op" | "mixed-op" => Kind::Opening,
            "ed" | "mixed-ed" => Kind::Ending,
            "recap" => Kind::Recap,
            _ => return None,
        },
        start: item.pointer("/interval/startTime").and_then(Value::as_f64)?,
        end: Some(item.pointer("/interval/endTime").and_then(Value::as_f64)?),
        length: item.get("episodeLength").and_then(Value::as_f64).filter(|length| *length > 0.0),
        mixed: kind.starts_with("mixed"),
        votes: 1,
    })
}

/// Where an anime's episodes are in TVDB, which TheIntroDB counts by: a show
/// that MyAnimeList numbers straight through has seasons there.
#[derive(Deserialize)]
struct EpisodeMap {
    #[serde(default)]
    episodes: HashMap<String, TvdbEpisode>,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct TvdbEpisode {
    tvdb_show_id: Option<u64>,
    season_number: Option<u32>,
    episode_number: Option<u32>,
}

/// The last anime's map: One Piece's is large, and episodes are watched in a row.
static EPISODE_MAP: Mutex<Option<(u64, Arc<EpisodeMap>)>> = Mutex::new(None);

async fn get_optional<T: serde::de::DeserializeOwned>(url: &str, service: &str) -> Result<Option<T>, String> {
    retry_lookup(|| async {
        let response = client().get(url).send().await
            .map_err(|error| LookupError::retryable(format!("{service} request failed: {error}")))?;
        let status = response.status();
        if matches!(status, reqwest::StatusCode::NOT_FOUND | reqwest::StatusCode::BAD_REQUEST) {
            return Ok(None);
        }
        if !status.is_success() {
            return Err(LookupError::from_status(status, service));
        }
        response.json::<T>().await.map(Some)
            .map_err(|error| LookupError::retryable(format!("{service} response was invalid: {error}")))
    }, &RETRY_DELAYS).await
}

async fn tvdb_episode(mal: u64, episode: u32) -> Result<Option<(u64, u32, u32)>, String> {
    let kept = EPISODE_MAP.lock().unwrap_or_else(|poisoned| poisoned.into_inner()).clone();
    let map = match kept {
        Some((id, map)) if id == mal => map,
        _ => {
            let url = format!("https://api.ani.zip/mappings?mal_id={mal}");
            let Some(map) = get_optional::<EpisodeMap>(&url, "AniZip").await? else { return Ok(None) };
            let map = Arc::new(map);
            *EPISODE_MAP.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some((mal, map.clone()));
            map
        }
    };
    Ok(map.episodes.get(&episode.to_string()).and_then(|found| {
        Some((found.tvdb_show_id?, found.season_number?, found.episode_number?))
    }))
}

#[derive(Deserialize)]
struct IntroDbMedia {
    group_duration_ms: Option<f64>,
    #[serde(default)]
    intro: Vec<IntroDbPart>,
    #[serde(default)]
    recap: Vec<IntroDbPart>,
    #[serde(default)]
    credits: Vec<IntroDbPart>,
    #[serde(default)]
    preview: Vec<IntroDbPart>,
}

#[derive(Deserialize)]
struct IntroDbPart {
    /// Missing: from the first second.
    start_ms: Option<f64>,
    /// Missing: until the video ends.
    end_ms: Option<f64>,
    #[serde(default)]
    submission_count: u64,
}

fn introdb_parts(media: &IntroDbMedia) -> Vec<Record> {
    [
        (Kind::Opening, &media.intro),
        (Kind::Recap, &media.recap),
        (Kind::Ending, &media.credits),
        (Kind::Preview, &media.preview),
    ]
    .into_iter()
    .flat_map(|(kind, parts)| parts.iter().map(move |part| (kind, part)))
    .map(|(kind, part)| Record {
        kind,
        start: part.start_ms.unwrap_or(0.0) / 1000.0,
        end: part.end_ms.map(|end| end / 1000.0),
        length: media.group_duration_ms.filter(|length| *length > 0.0).map(|length| length / 1000.0),
        mixed: false,
        votes: part.submission_count,
    })
    .collect()
}

async fn introdb_records(mal: u64, episode: u32, length: f64) -> Result<Vec<Record>, String> {
    let Some((show, season, number)) = tvdb_episode(mal, episode).await? else { return Ok(Vec::new()) };
    let url = format!(
        "https://api.theintrodb.org/v4/media?tvdb_id={show}&season={season}&episode={number}&duration_ms={:.0}&details=true",
        length * 1000.0
    );
    Ok(get_optional::<IntroDbMedia>(&url, "TheIntroDB").await?.map(|media| introdb_parts(&media)).unwrap_or_default())
}

#[tauri::command]
pub async fn skips(
    title: String,
    episode: u32,
    length: f64,
    provider: Option<String>,
    episode_url: Option<String>,
) -> Result<Skips, String> {
    if !providers::supports(provider.as_deref(), Capability::Anime)? || !length.is_finite() || length <= 0.0 {
        return Ok(Skips::new(Vec::new()));
    }
    let page = episode_url.as_deref().and_then(crate::scrape::anime3rb_title_page);
    let logo = if page.is_some() { ANIME3RB_LOGO_S.min(length / 2.0) } else { 0.0 };

    // The anime's own page names it on MyAnimeList; its title is only searched for without one.
    let known = match &page {
        Some(page) => page_mal_id(page).await,
        None => None,
    };
    let mal = match known {
        Some(mal) => Some(mal),
        None => mal_id(&title).await?,
    };
    // A successful AniList response without a MAL mapping is valid no-data, not a request error.
    let Some(mal) = mal else { return Ok(Skips::new(Vec::new())) };

    let original = length - logo;
    let (aniskip, introdb) = tokio::join!(aniskip_records(mal, episode, original), introdb_records(mal, episode, original));
    let failed = aniskip.as_ref().err().or(introdb.as_ref().err()).cloned();
    let parts = pick::choose(&aniskip.unwrap_or_default(), &introdb.unwrap_or_default(), length, logo);
    match failed {
        // One source is enough. With nothing from it, the player asks again.
        Some(error) if parts.is_empty() => Err(error),
        _ => Ok(Skips::new(parts)),
    }
}

/// Keeps the number found while an anime's page was read anyway.
pub(crate) fn remember_mal_id(page: &str, mal: u64) {
    cache_mal_id(page, mal);
}

async fn page_mal_id(page: &str) -> Option<u64> {
    if let Some(mal) = cached_mal_id(page) {
        return Some(mal);
    }
    let mal = crate::scrape::anime3rb_mal_id(page).await?;
    cache_mal_id(page, mal);
    Some(mal)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn mal_id_cache_hits_and_expires() {
        let now = Instant::now();
        let mut cache = MalIdCache::default();
        cache.insert("  One Piece  ", 21, now);

        assert_eq!(cache.get("one piece", now + Duration::from_secs(1)), Some(21));
        assert_eq!(cache.get("ONE PIECE", now + MAL_ID_CACHE_TTL), None);
        assert!(cache.entries.is_empty());
    }

    #[test]
    fn mal_id_cache_is_bounded_and_evicts_the_oldest_entry() {
        let now = Instant::now();
        let mut cache = MalIdCache::default();
        for id in 1..=(MAL_ID_CACHE_CAPACITY as u64 + 1) {
            cache.insert(&format!("anime {id}"), id, now + Duration::from_secs(id));
        }

        assert_eq!(cache.entries.len(), MAL_ID_CACHE_CAPACITY);
        let check_at = now + Duration::from_secs(MAL_ID_CACHE_CAPACITY as u64 + 2);
        assert_eq!(cache.get("anime 1", check_at), None);
        assert_eq!(cache.get("anime 129", check_at), Some(129));
    }

    #[test]
    fn reads_the_season_a_title_names() {
        assert_eq!(season_marker("Mushoku Tensei II: Isekai Ittara Honki Dasu"), None);
        assert_eq!(season_marker("Mushoku Tensei: Jobless Reincarnation Season 2"), Some(2));
        assert_eq!(season_marker("Shingeki no Kyojin 3rd Season"), Some(3));
        assert_eq!(season_marker("Kaguya-sama: Love is War Second Season"), Some(2));
        assert_eq!(season_marker("Overlord III"), Some(3));
        assert_eq!(season_marker("Spy x Family 2"), Some(2));
        assert_eq!(season_marker("Jujutsu Kaisen S2"), Some(2));
        assert_eq!(season_marker("الموسم 4"), Some(4));
        assert_eq!(season_marker("Mob Psycho 100"), None);
        assert_eq!(season_marker("Frieren: Beyond Journey's End"), None);
    }

    #[test]
    fn picks_the_anilist_hit_for_the_same_season() {
        let page = json!({ "data": { "Page": { "media": [
            { "idMal": 101, "title": { "romaji": "Kimetsu no Yaiba", "english": "Demon Slayer" }, "synonyms": [] },
            { "idMal": 202, "title": { "romaji": "Kimetsu no Yaiba: Yuukaku-hen", "english": "Demon Slayer Season 2" }, "synonyms": [] },
            { "idMal": 303, "title": { "romaji": "Kimetsu no Yaiba 3rd Season", "english": null }, "synonyms": ["Demon Slayer Season 3"] }
        ] } } });
        assert_eq!(parse_mal_id_response(page.clone(), "Demon Slayer Season 2").unwrap(), Some(202));
        assert_eq!(parse_mal_id_response(page.clone(), "Demon Slayer 3rd Season").unwrap(), Some(303));
        assert_eq!(parse_mal_id_response(page.clone(), "Demon Slayer").unwrap(), Some(101));
        // The very title wins, whatever season its other names count.
        assert_eq!(parse_mal_id_response(page.clone(), "Kimetsu no Yaiba: Yuukaku-hen").unwrap(), Some(202));
        // No hit names season 5: no skip times rather than another season's.
        assert_eq!(parse_mal_id_response(page, "Demon Slayer Season 5").unwrap(), None);
    }

    #[test]
    fn valid_no_data_responses_are_not_errors() {
        assert_eq!(
            parse_mal_id_response(json!({ "data": { "Page": { "media": [] } } }), "Frieren").unwrap(),
            None
        );
        assert_eq!(
            parse_aniskip_response(json!({ "found": false, "results": [] })).unwrap(),
            None
        );
        assert!(is_aniskip_no_data_status(reqwest::StatusCode::NOT_FOUND));
        assert!(!is_aniskip_no_data_status(reqwest::StatusCode::TOO_MANY_REQUESTS));
        assert!(!is_aniskip_no_data_status(reqwest::StatusCode::INTERNAL_SERVER_ERROR));
        assert!(
            parse_aniskip_response(json!({ "found": true, "results": [] }))
                .unwrap_err()
                .retryable
        );
        assert!(
            parse_aniskip_response(json!({ "found": false, "results": [{ "unexpected": true }] }))
                .unwrap_err()
                .retryable
        );
    }

    #[test]
    fn malformed_provider_responses_are_retryable_errors() {
        assert!(parse_mal_id_response(json!({}), "Frieren").unwrap_err().retryable);
        assert!(parse_aniskip_response(json!({ "results": [] })).unwrap_err().retryable);
        assert!(parse_aniskip_response(json!({ "found": false })).unwrap_err().retryable);
        assert!(
            parse_aniskip_response(json!({
                "found": true,
                "results": [{
                    "skipType": "op",
                    "interval": { "startTime": 10.0 }
                }]
            }))
            .unwrap_err()
            .retryable
        );
    }

    #[test]
    fn valid_aniskip_results_are_preserved() {
        let parsed = parse_aniskip_response(json!({
            "found": true,
            "results": [{
                "skipType": "op",
                "interval": { "startTime": 90.5, "endTime": 180.3 }
            }]
        }))
        .unwrap()
        .unwrap();

        assert_eq!(parsed.len(), 1);
    }

    #[test]
    fn unsupported_types_and_negative_intervals_are_rejected() {
        let unsupported_type = json!({
            "found": true,
            "results": [{
                "skipType": "unknown",
                "interval": { "startTime": 10.0, "endTime": 20.0 }
            }]
        });
        let negative_start = json!({
            "found": true,
            "results": [{
                "skipType": "op",
                "interval": { "startTime": -1.0, "endTime": 20.0 }
            }]
        });

        assert!(parse_aniskip_response(unsupported_type).unwrap_err().retryable);
        assert!(parse_aniskip_response(negative_start).unwrap_err().retryable);
    }

    #[test]
    fn only_transient_http_statuses_are_retried() {
        for status in [
            reqwest::StatusCode::REQUEST_TIMEOUT,
            reqwest::StatusCode::TOO_MANY_REQUESTS,
            reqwest::StatusCode::INTERNAL_SERVER_ERROR,
            reqwest::StatusCode::BAD_GATEWAY,
            reqwest::StatusCode::SERVICE_UNAVAILABLE,
        ] {
            assert!(LookupError::from_status(status, "provider").retryable);
        }

        for status in [
            reqwest::StatusCode::BAD_REQUEST,
            reqwest::StatusCode::UNAUTHORIZED,
            reqwest::StatusCode::NOT_FOUND,
        ] {
            assert!(!LookupError::from_status(status, "provider").retryable);
        }
    }

    #[tokio::test]
    async fn retries_transient_failures_then_returns_success() {
        let attempts = AtomicUsize::new(0);
        let result = retry_lookup(|| async {
            if attempts.fetch_add(1, Ordering::SeqCst) < 2 {
                Err(LookupError::retryable("temporary failure"))
            } else {
                Ok(Some(42_u64))
            }
        }, &[Duration::ZERO, Duration::ZERO]).await;

        assert_eq!(result.unwrap(), Some(42));
        assert_eq!(attempts.load(Ordering::SeqCst), 3);
    }

    #[tokio::test]
    async fn retry_exhaustion_returns_an_error_instead_of_empty_data() {
        let attempts = AtomicUsize::new(0);
        let result: Result<(), String> = retry_lookup(|| async {
            attempts.fetch_add(1, Ordering::SeqCst);
            Err(LookupError::retryable("upstream unavailable"))
        }, &[Duration::ZERO, Duration::ZERO]).await;

        assert_eq!(result.unwrap_err(), "upstream unavailable");
        assert_eq!(attempts.load(Ordering::SeqCst), 3);
    }

    #[tokio::test]
    async fn permanent_errors_are_not_retried() {
        let attempts = AtomicUsize::new(0);
        let result: Result<(), String> = retry_lookup(|| async {
            attempts.fetch_add(1, Ordering::SeqCst);
            Err(LookupError::permanent("bad request"))
        }, &[Duration::ZERO, Duration::ZERO]).await;

        assert_eq!(result.unwrap_err(), "bad request");
        assert_eq!(attempts.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn reads_both_sources_records() {
        let mixed = aniskip_record(&json!({
            "skipType": "mixed-ed", "episodeLength": 1430.8, "interval": { "startTime": 1216.0, "endTime": 1306.0 }
        })).unwrap();
        assert_eq!((mixed.kind, mixed.mixed, mixed.length), (Kind::Ending, true, Some(1430.8)));

        let media: IntroDbMedia = serde_json::from_value(json!({
            "tvdb_id": 81797, "group_duration_ms": 1430000,
            "intro": [{ "start_ms": null, "end_ms": 90000, "confidence": 0.9, "submission_count": 3 }],
            "preview": [{ "start_ms": 1415000, "end_ms": null, "submission_count": 1 }]
        })).unwrap();
        let parts = introdb_parts(&media);
        assert_eq!((parts[0].kind, parts[0].start, parts[0].end, parts[0].votes), (Kind::Opening, 0.0, Some(90.0), 3));
        assert_eq!((parts[1].kind, parts[1].start, parts[1].end, parts[1].length), (Kind::Preview, 1415.0, None, Some(1430.0)));
    }

    #[test]
    fn only_certain_openings_and_endings_are_skipped_unasked() {
        let part = |kind, start: f64, sure| Part { kind, start, end: start + 90.0, sure };
        let skips = Skips::new(vec![part(Kind::Opening, 0.0, false), part(Kind::Recap, 100.0, true), part(Kind::Ending, 1300.0, true)]);
        assert_eq!(skips.ranges.len(), 3);
        assert_eq!(skips.auto_ranges.iter().map(|part| part.kind).collect::<Vec<_>>(), [Kind::Ending]);
        assert_eq!(serde_json::to_value(&skips).unwrap()["autoRanges"][0], json!({ "kind": "ending", "start": 1300.0, "end": 1390.0 }));
    }

    #[tokio::test]
    async fn skips_invalid_lengths_without_network_requests() {
        for length in [0.0, -1.0, f64::NAN, f64::INFINITY] {
            let result = super::skips("One Piece".into(), 1071, length, None, None).await.unwrap();
            assert!(result.ranges.is_empty());
            assert!(result.auto_ranges.is_empty());
        }
    }

    // Keep real upstream checks available for manual use, not as flaky unit-test dependencies.
    #[tokio::test]
    #[ignore = "manual live AniList/AniSkip integration check"]
    async fn finds_one_piece_1071_opening() {
        let result = super::skips("One Piece".into(), 1071, 1430.87, None, None).await.unwrap();
        assert!(result.ranges.iter().any(|r| r.start < 5.0 && r.end > 60.0), "no opening found");
    }
}
