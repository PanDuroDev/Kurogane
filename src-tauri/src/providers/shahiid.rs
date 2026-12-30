//! Shahiid Anime (shahiid-anime.net) provider adapter: anime with Arabic
//! subtitles in the picture, and some of it dubbed into Arabic.
//!
//! The site is a server-rendered WordPress theme. The site map, as of
//! December 2026:
//!
//! - listings: `/episodes/` (latest episodes), `/series/`, `/anime/` (films)
//!   and `/seriesDubbed/`, each with `page/<n>/`. Search is `/?s=QUERY`. All of
//!   them render `.one-poster` cards.
//! - works: `/seasons/<slug>/` is one season with its episodes, 20 a page
//!   (`?epp=<n>`), and `/anime/<slug>/` a film. A season is a work of its own
//!   here, as it is in anime catalogues. `/series/<slug>/` redirects to the
//!   list of a series' seasons, and opens as the first one, with the others as
//!   related titles. Dubbed series have the same pages under other names.
//! - playback: an episode's page has a button for each server, whose iframe
//!   the site's own script asks `admin-ajax.php` for. A film's buttons carry
//!   their iframes.
//!
//! Doodstream and Streamtape ask in their robots.txt that programs leave their
//! player pages alone, so those are shown in their own frame and never read.
//! Megamax and Leech ask that of their whole site and were not reviewed, so they
//! are left out. "TunePk" and "Shahiid-Anime" buttons are of hosts that closed.
//!
//! The provider is on by default; `ANIME3RB_ENABLE_SHAHIID_PROVIDER=0` hides it.

use crate::providers::shared::{
    clean_text, episode_items, first_text, home_of, leading_number, movie_item, offers_by_host, parallel,
    season_number, text_of,
};
use crate::providers::site::Site;
use crate::providers::{
    AdapterFuture, MediaKind, MediaWork, PlaybackItem, PlaybackOffer, ProviderAdapter, ProviderEntry,
};
use crate::scrape::parsing::sources::{PlaybackTarget, Source};
use crate::scrape::parsing::urls::{embedded_player_provider, plain_https};
use crate::scrape::{Anime, Card, Episode, EpisodeData, Home};
use dom_query::{Document, Selection};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{LazyLock, Mutex, PoisonError};
use tauri::AppHandle;

pub const SHAHIID_PROVIDER_ID: &str = "shahiid";
const HOST: &str = "shahiid-anime.net";
const BASE: &str = "https://shahiid-anime.net";
pub(crate) const ENABLE_FLAG: &str = "ANIME3RB_ENABLE_SHAHIID_PROVIDER";

pub(crate) const SITE: Site = Site {
    id: SHAHIID_PROVIDER_ID,
    name: "Shahiid Anime",
    hosts: &[HOST],
    image_hosts: &[HOST],
    max_page_bytes: 4 * 1024 * 1024,
    moves_to: None,
};

/// The browse types: value, label and the listing's path.
const TYPES: [(&str, &str, &str); 4] = [
    ("latest", "Latest episodes", "episodes"),
    ("series", "Series", "series"),
    ("movies", "Movies", "anime"),
    ("dubbed", "Dubbed series", "seriesDubbed"),
];

/// The genres of Browse: value and label, with the names of its lists of series
/// and of films. A genre lists both.
const GENRES: [(&str, &str, &str, &str); 32] = [
    ("action", "Action", "أكشن", "أكشن"),
    ("adventure", "Adventure", "مغامرات", "مغامرات"),
    ("comedy", "Comedy", "كوميدي", "كوميدي"),
    ("drama", "Drama", "دراما", "دراما"),
    ("fantasy", "Fantasy", "خيال", "خيال"),
    ("isekai", "Isekai", "إيسكاي", "إسيكاي"),
    ("reincarnation", "Reincarnation", "إعادة-تجسد", "إعادة-تجسد"),
    ("science-fiction", "Science Fiction", "خيال-علمي", "خيال-علمي"),
    ("supernatural", "Supernatural", "خارق-للطبيعة", "خارق-للطبيعة"),
    ("super-power", "Super Power", "قوى-خارقة", "قوى-خارقة"),
    ("mystery", "Mystery", "غموض", "غموض"),
    ("detective", "Detective", "تحقيق", "تحقيق"),
    ("suspense", "Suspense", "تشويق", "تشويق"),
    ("psychological", "Psychological", "نفسي", "نفسي"),
    ("horror", "Horror", "رعب", "رعب"),
    ("romance", "Romance", "رومنسي", "رومنسي"),
    ("slice-of-life", "Slice of Life", "شريحة-من-الحياة", "شريحة-من-الحياة"),
    ("school", "School", "مدرسي", "مدرسي"),
    ("sport", "Sport", "رياضي", "رياضي"),
    ("racing", "Racing", "سباق", "سباق"),
    ("music", "Music", "موسيقي", "موسيقي"),
    ("mecha", "Mecha", "ميكا", "ميكا"),
    ("space", "Space", "فضاء", "فضاء"),
    ("military", "Military", "عسكري", "عسكري"),
    ("martial-arts", "Martial Arts", "فنون-قتال", "فنون-قتال"),
    ("samurai", "Samurai", "ساموراي", "ساموراي"),
    ("historical", "Historical", "تاريخي", "تاريخي"),
    ("magic", "Magic", "سحر", "سحر"),
    ("shounen", "Shounen", "شونين", "شونين"),
    ("shoujo", "Shoujo", "شوجو", "شوجو"),
    ("seinen", "Seinen", "سينين", "سنين"),
    ("kids", "Kids", "أطفال", "أطفال"),
];

/// A player that is used.
struct Player {
    host: &'static str,
    name: &'static str,
    /// Its page may be read for a stream of its own; else it is only framed.
    readable: bool,
}

/// By exact host, in the order they are offered in.
const PLAYERS: [Player; 6] = [
    Player { host: "ok.ru", name: "Ok", readable: true },
    Player { host: "sendvid.com", name: "Sendvid", readable: true },
    Player { host: "videa.hu", name: "Videa", readable: true },
    Player { host: "dood.to", name: "Doodstream", readable: false },
    Player { host: "dood.wf", name: "Doodstream", readable: false },
    Player { host: "streamtape.com", name: "Streamtape", readable: false },
];

/// Buttons whose players are never used, so their iframes are not asked for.
const UNUSED_SERVERS: [&str; 4] = ["megamax", "leech", "tunepk", "shahiid-anime"];

/// How many more pages of a long season are read before looking for its end again.
const PAGE_BATCH: u32 = 8;
const MAX_SEASON_PAGES: u32 = 150;
/// How many episodes a full page has. Such a page, once another follows it,
/// stays as it is, so it is kept while the app is open.
const FULL_PAGE: usize = 20;
const MAX_KEPT_PAGES: usize = 400;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum PageKind {
    Series,
    DubbedSeries,
    Season,
    DubbedSeason,
    Episode,
    DubbedEpisode,
    Movie,
}

impl PageKind {
    const ALL: [Self; 7] = [
        Self::Series,
        Self::DubbedSeries,
        Self::Season,
        Self::DubbedSeason,
        Self::Episode,
        Self::DubbedEpisode,
        Self::Movie,
    ];

    /// The path of such pages, in the site's own upper and lower case.
    const fn path(self) -> &'static str {
        match self {
            Self::Series => "series",
            Self::DubbedSeries => "seriesDubbed",
            Self::Season => "seasons",
            Self::DubbedSeason => "seasonsDubbed",
            Self::Episode => "episodes",
            Self::DubbedEpisode => "episodesDubbed",
            Self::Movie => "anime",
        }
    }

    const fn id(self) -> &'static str {
        match self {
            Self::Series => "series",
            Self::DubbedSeries => "dubbed-series",
            Self::Season => "season",
            Self::DubbedSeason => "dubbed-season",
            Self::Episode => "episode",
            Self::DubbedEpisode => "dubbed-episode",
            Self::Movie => "movie",
        }
    }

    const fn is_series(self) -> bool {
        matches!(self, Self::Series | Self::DubbedSeries)
    }

    const fn is_season(self) -> bool {
        matches!(self, Self::Season | Self::DubbedSeason)
    }

    const fn is_episode(self) -> bool {
        matches!(self, Self::Episode | Self::DubbedEpisode)
    }
}

/// One page of the site. `slug` keeps the URL's percent escapes, in lower case.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Page {
    kind: PageKind,
    slug: String,
}

impl Page {
    fn url(&self) -> String {
        format!("{BASE}/{}/{}/", self.kind.path(), self.slug)
    }

    fn work_id(&self) -> String {
        format!("{SHAHIID_PROVIDER_ID}:{}:{}", self.kind.id(), self.slug)
    }
}

fn site_url(value: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(BASE).ok()?.join(value.trim()).ok()?;
    (plain_https(&url) && SITE.owns(&url)).then_some(url)
}

/// The same slugs are accepted by `SHAHIID_SLUG` in
/// src/lib/provider-definitions.ts.
fn slug(value: &str) -> Option<String> {
    let allowed = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'%');
    ((1..=1024).contains(&value.len()) && value.bytes().all(allowed)).then(|| value.to_ascii_lowercase())
}

fn page(value: &str) -> Option<Page> {
    let url = site_url(value)?;
    if url.query().is_some() {
        return None;
    }
    let (kind, rest) = url.path().trim_matches('/').split_once('/')?;
    let kind = PageKind::ALL.into_iter().find(|candidate| candidate.path() == kind)?;
    // "/series/page/2/" is a listing; the slash in it is not a slug's.
    Some(Page { kind, slug: slug(rest)? })
}

// --- Titles -----------------------------------------------------------------

fn is_arabic(character: char) -> bool {
    matches!(character, '\u{600}'..='\u{6ff}' | '\u{750}'..='\u{77f}' | '\u{fb50}'..='\u{fdff}' | '\u{fe70}'..='\u{feff}')
}

/// Whether a Latin title says which season it is: "2nd Season", "Part 2", "II".
fn names_its_season(title: &str, season: u32) -> bool {
    let number = season.to_string();
    let numeral = ["", "I", "II", "III", "IV", "V", "VI", "VII"].get(season as usize).copied().unwrap_or("");
    title.to_ascii_lowercase().contains("season")
        || title
            .split(|character: char| !character.is_alphanumeric())
            .any(|word| word == number || (season > 1 && word == numeral))
}

/// The site writes a title's name in Latin letters among Arabic words: "أنمي
/// Fool Night الموسم الثاني مترجم". That name, which is also what anime
/// catalogues know it by, is kept, with its season and whether it is dubbed. A
/// title with no Latin name keeps its Arabic one.
fn display_title(value: &str) -> String {
    let value = clean_text(value);
    let work = value.split("الحلقة").next().unwrap_or_default();
    let mut latin: Vec<&str> = Vec::new();
    let mut after_arabic = false;
    // "الاسم | Name": the Arabic half may hold a number of its own.
    let half = work
        .split('|')
        .max_by_key(|half| half.chars().filter(char::is_ascii_alphabetic).count())
        .unwrap_or_default();
    for word in half.split_whitespace() {
        if word.chars().any(is_arabic) {
            // "أنمي" is only the kind of title, not a name the number belongs to.
            after_arabic = !matches!(word, "أنمي" | "انمي" | "أونا" | "اونا" | "فيلم" | "مشاهدة" | "وتحميل");
            continue;
        }
        // "كونان 29": the number belongs to the Arabic name.
        if after_arabic && word.chars().all(|character| character.is_ascii_digit()) {
            continue;
        }
        after_arabic = false;
        latin.push(word);
    }
    let edge = |character: char| character.is_whitespace() || matches!(character, '-' | '–' | '|' | ':' | ',' | '+' | '&');
    let latin = latin.join(" ").trim_matches(edge).to_owned();
    let mut title = if latin.chars().filter(char::is_ascii_alphanumeric).count() >= 2 {
        match season_number(work) {
            Some(season) if season > 1 && !names_its_season(&latin, season) => format!("{latin} Season {season}"),
            _ => latin,
        }
    } else {
        let labels = ["أنمي", "انمي", "أونا", "اونا", "مترجم", "مترجمة", "مدبلج", "مدبلجة", "بلوراي"];
        let words: Vec<&str> = work.split_whitespace().filter(|word| !labels.contains(word)).collect();
        words.join(" ").trim_matches(edge).to_owned()
    };
    if title.is_empty() {
        return value;
    }
    if value.contains("مدبلج") {
        title.push_str(" (Dubbed)");
    }
    title
}

/// The number after "الحلقة". An episode between two others ("12.5") has none:
/// 12 is another's.
fn episode_number(value: &str) -> Option<u32> {
    let (_, rest) = value.split_once("الحلقة")?;
    let number = leading_number(rest)?;
    let after = rest.trim_start().trim_start_matches(|character: char| character.is_ascii_digit());
    let half = after.strip_prefix('.').is_some_and(|rest| rest.starts_with(|character: char| character.is_ascii_digit()));
    (!half).then_some(number)
}

// --- Listings ---------------------------------------------------------------

/// A picture the site hosts.
fn picture(value: &str) -> Option<String> {
    site_url(value).filter(|url| url.path().starts_with("/wp-content/uploads/")).map(|url| url.to_string())
}

/// The sharpest copy of a poster that is still a poster's size.
fn poster(scope: &Selection<'_>) -> Option<String> {
    const WIDEST: u32 = 600;
    scope.select("img[src]").iter().find_map(|image| {
        let copies = image.attr("srcset").unwrap_or_default().to_string();
        copies
            .split(", ")
            .filter_map(|copy| {
                let (url, width) = copy.trim().rsplit_once(' ')?;
                let width: u32 = width.strip_suffix('w')?.parse().ok()?;
                Some((width, picture(url)?))
            })
            .filter(|(width, _)| *width <= WIDEST)
            .max_by_key(|(width, _)| *width)
            .map(|(_, url)| url)
            .or_else(|| picture(&image.attr("src")?))
    })
}

fn cards(document: &Document) -> Vec<(Page, Card)> {
    let mut seen = HashSet::new();
    document
        .select(".one-poster")
        .iter()
        .filter_map(|item| {
            let link = item.select("h2 a[href]").iter().next()?;
            let page = page(&link.attr("href")?)?;
            let text = text_of(&link);
            let name = display_title(&text);
            let episode = if page.kind.is_episode() { episode_number(&text) } else { None };
            (!name.is_empty()).then(|| {
                let card = Card { name, url: page.url(), image: poster(&item).unwrap_or_default(), episode };
                (page, card)
            })
        })
        .filter(|(_, card)| seen.insert(card.url.clone()))
        .collect()
}

/// The cards of a listing. The page after the last one has none, which only
/// the caller can tell from a changed layout.
fn listing(html: &str) -> Vec<Card> {
    cards(&Document::from(html)).into_iter().map(|(_, card)| card).collect()
}

fn search_results(html: &str) -> Result<Vec<Card>, String> {
    let document = Document::from(html);
    let found = cards(&document);
    if found.is_empty() && !document.select("body.search-no-results").exists() {
        return Err(SITE.layout_changed("search", ".one-poster cards"));
    }
    // A series is found along with its seasons, which say more.
    let seasons: Vec<String> = found
        .iter()
        .filter(|(page, _)| page.kind.is_season())
        .map(|(_, card)| card.name.clone())
        .collect();
    let base = |name: &str| name.trim_end_matches(" (Dubbed)").to_owned();
    Ok(found
        .into_iter()
        .filter(|(page, card)| {
            !page.kind.is_episode()
                && !(page.kind.is_series() && seasons.iter().any(|season| season.starts_with(&base(&card.name))))
        })
        .map(|(_, card)| card)
        .collect())
}

async fn fetch_listing(path: &str, page: u32) -> Result<Vec<Card>, String> {
    let address = if page > 1 { format!("{BASE}/{path}/page/{page}/") } else { format!("{BASE}/{path}/") };
    let url = reqwest::Url::parse(&address).map_err(|error| format!("Unsupported Shahiid Anime request URL: {error}"))?;
    match SITE.get(&url).await {
        // The page after the last one.
        Err(error) if page > 1 && error.contains("HTTP 404") => Ok(Vec::new()),
        Err(error) => Err(error),
        Ok(html) => {
            let found = listing(&html);
            if found.is_empty() && page == 1 {
                return Err(SITE.layout_changed(path, ".one-poster cards"));
            }
            Ok(found)
        }
    }
}

async fn fetch_home() -> Result<Home, String> {
    let (latest, series, movies, dubbed) = tokio::join!(
        fetch_listing("episodes", 1),
        fetch_listing("series", 1),
        fetch_listing("anime", 1),
        fetch_listing("seriesDubbed", 1),
    );
    home_of(
        vec![("Latest episodes", latest), ("Series", series), ("Movies", movies), ("Dubbed series", dubbed)],
        || SITE.layout_changed("home", ".one-poster cards"),
    )
}

/// A genre's series and films, a page of each at a time. One of the two may
/// have fewer pages, or none.
async fn fetch_genre(page: u32, genre: &str) -> Result<Vec<Card>, String> {
    let (.., series, films) = GENRES
        .iter()
        .find(|(value, ..)| *value == genre)
        .ok_or_else(|| "Unsupported Shahiid Anime genre".to_owned())?;
    let (series, films) = (format!("series-cats/{series}"), format!("movies-cats/{films}"));
    let (series, films) = tokio::join!(fetch_listing(&series, page), fetch_listing(&films, page));
    match (series, films) {
        (Err(error), Err(_)) => Err(error),
        (series, films) => Ok(series.into_iter().chain(films).flatten().collect()),
    }
}

async fn fetch_browse(
    page: u32,
    genre: Option<String>,
    catalog_type: Option<String>,
) -> Result<crate::scrape::BrowseResult, String> {
    if let Some(genre) = genre {
        let items = fetch_genre(page.max(1), &genre).await?;
        return Ok(crate::scrape::BrowseResult { items, sort_options: Vec::new(), selected_sort: None, ascending: None });
    }
    let wanted = catalog_type.as_deref().unwrap_or("latest");
    let (_, _, path) = TYPES
        .iter()
        .find(|(value, ..)| *value == wanted)
        .ok_or_else(|| "Unsupported Shahiid Anime catalog type".to_owned())?;
    let items = fetch_listing(path, page.max(1)).await?;
    Ok(crate::scrape::BrowseResult { items, sort_options: Vec::new(), selected_sort: None, ascending: None })
}

fn filters() -> crate::scrape::BrowseFilterOptions {
    let option = |value: &str, label: &str| crate::scrape::BrowseFilterOption {
        value: value.to_owned(),
        label: label.to_owned(),
    };
    crate::scrape::BrowseFilterOptions {
        genres: GENRES.iter().map(|(value, label, ..)| option(value, label)).collect(),
        types: TYPES.iter().map(|(value, label, _)| option(value, label)).collect(),
    }
}

async fn fetch_search(query: &str) -> Result<Vec<Card>, String> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    if query.chars().count() > 200 {
        return Err("Shahiid Anime search query is too long".to_owned());
    }
    let url = reqwest::Url::parse_with_params(&format!("{BASE}/"), [("s", query)])
        .map_err(|error| format!("Unsupported Shahiid Anime request URL: {error}"))?;
    search_results(&SITE.get(&url).await?)
}

// --- Works ------------------------------------------------------------------

fn parse_work(page: &Page, html: &str) -> Result<MediaWork, String> {
    let document = Document::from(html);
    let title = first_text(&document, &[".head-s-movie-cntn h1", "h1"])
        .map(|title| display_title(&title))
        .ok_or_else(|| SITE.layout_changed(page.kind.id(), "a title in h1"))?;
    let story = document.select(".head-s-story");
    let label = first_text(&document, &[".head-s-story b"]).unwrap_or_default();
    let description = text_of(&story);
    let description = description.strip_prefix(&label).unwrap_or(&description);
    let image = poster(&document.select(".head-s-movie-thumb")).unwrap_or_default();
    Ok(MediaWork {
        id: page.work_id(),
        provider: SHAHIID_PROVIDER_ID.to_owned(),
        kind: if page.kind == PageKind::Movie { MediaKind::Movie } else { MediaKind::Anime },
        title,
        url: page.url(),
        image,
        description: description.trim_start_matches([' ', ':']).to_owned(),
        genres: document
            .select(".head-s-meta-ctas a")
            .iter()
            .map(|genre| text_of(&genre))
            .filter(|genre| !genre.is_empty())
            .collect(),
    })
}

/// An episode as a season's page lists it: its number, text and address.
type Found = (Option<u32>, String, String);

/// The episodes on one page of a season, with their numbers where they have
/// one, and the last page it links to.
fn season_page(html: &str) -> (Vec<Found>, u32) {
    let document = Document::from(html);
    let episodes = document
        .select(".page-box nav p a[href]")
        .iter()
        .filter_map(|link| {
            let page = page(&link.attr("href")?).filter(|page| page.kind.is_episode())?;
            let text = text_of(&link);
            Some((episode_number(&text), text, page.url()))
        })
        .collect();
    let furthest = document
        .select("#pagination a[href]")
        .iter()
        .filter_map(|link| {
            let url = site_url(&link.attr("href")?)?;
            let number = url.query_pairs().find(|(name, _)| name == "epp")?.1.parse().ok();
            number
        })
        .max()
        .unwrap_or(1);
    (episodes, furthest)
}

/// A season's episodes in order. Those without a number of their own (specials,
/// "12.5") come after the others, as the next numbers.
fn number_episodes(work: &MediaWork, found: Vec<Found>) -> Vec<Episode> {
    let mut urls = HashSet::new();
    let mut numbers = HashSet::new();
    let (mut numbered, mut others) = (Vec::new(), Vec::new());
    for (number, text, url) in found {
        if !urls.insert(url.clone()) {
            continue;
        }
        match number {
            // The same episode posted twice: the first is kept.
            Some(number) if numbers.insert(number) => numbered.push((number, format!("Episode {number}"), url)),
            Some(_) => {}
            None => others.push((text, url)),
        }
    }
    numbered.sort_by_key(|(number, ..)| *number);
    let mut last = numbered.last().map_or(0, |(number, ..)| *number);
    for (text, url) in others {
        last += 1;
        numbered.push((last, text, url));
    }
    numbered
        .into_iter()
        .map(|(number, name, url)| Episode {
            id: format!("{}:episode:{number}", work.id),
            number,
            name,
            url,
            season_id: None,
            season_number: None,
            season_title: None,
        })
        .collect()
}

/// The link of a kind in the page's trail: an episode's names its season, a
/// season's its series.
fn trail(html: &str, wanted: fn(PageKind) -> bool) -> Option<Page> {
    let document = Document::from(html);
    let found = document
        .select(".breadcrumb-list a[href]")
        .iter()
        .find_map(|link| page(&link.attr("href")?).filter(|page| wanted(page.kind)));
    found
}

/// Whether a season's page offers other seasons of its series.
fn has_other_seasons(season: &Page, html: &str) -> bool {
    let document = Document::from(html);
    let found = document
        .select("#show-more-seasons option[value]")
        .iter()
        .filter_map(|option| page(&option.attr("value")?))
        .any(|other| other.kind.is_season() && other != *season);
    found
}

async fn fetch(page: &Page) -> Result<String, String> {
    let url = reqwest::Url::parse(&page.url()).map_err(|_| "Unsupported Shahiid Anime URL".to_owned())?;
    SITE.get(&url).await
}

/// The seasons of a series, whose own address redirects to their list.
async fn fetch_seasons(series: &Page) -> Result<Vec<(Page, Card)>, String> {
    let url = reqwest::Url::parse(&series.url()).map_err(|_| "Unsupported Shahiid Anime URL".to_owned())?;
    let url = SITE.redirect_of(&url).await?.unwrap_or(url);
    let html = SITE.get(&url).await?;
    Ok(cards(&Document::from(html.as_str())).into_iter().filter(|(page, _)| page.kind.is_season()).collect())
}

/// The page of the title a URL leads to: an episode's leads to its season, and
/// a series' to its first one.
async fn work_page(url: &str) -> Result<(Page, String), String> {
    let page = page(url).ok_or_else(|| "Unsupported Shahiid Anime work URL".to_owned())?;
    let season = if page.kind.is_series() {
        let seasons = fetch_seasons(&page).await?;
        seasons.into_iter().next().map(|(season, _)| season).ok_or_else(|| {
            "Shahiid Anime has no episodes for this title yet. Try another provider.".to_owned()
        })?
    } else {
        let html = fetch(&page).await?;
        if !page.kind.is_episode() {
            return Ok((page, html));
        }
        trail(&html, PageKind::is_season).ok_or_else(|| SITE.layout_changed("episode", "a link to its season"))?
    };
    let html = fetch(&season).await?;
    Ok((season, html))
}

static KEPT_PAGES: LazyLock<Mutex<HashMap<String, (Vec<Found>, u32)>>> = LazyLock::new(Mutex::default);

/// One of a season's later pages, from the last time if it can't have changed.
async fn fetch_season_page(address: String, number: u32) -> Result<(Vec<Found>, u32), String> {
    let kept = KEPT_PAGES.lock().unwrap_or_else(PoisonError::into_inner).get(&address).cloned();
    if let Some(kept) = kept {
        return Ok(kept);
    }
    let url = reqwest::Url::parse(&address).map_err(|_| "Unsupported Shahiid Anime URL".to_owned())?;
    let found = season_page(&SITE.get(&url).await?);
    if found.0.len() >= FULL_PAGE && found.1 > number {
        let mut pages = KEPT_PAGES.lock().unwrap_or_else(PoisonError::into_inner);
        if pages.len() >= MAX_KEPT_PAGES {
            pages.clear();
        }
        pages.insert(address, found.clone());
    }
    Ok(found)
}

/// Every episode of a season, whose first page is `html`.
async fn fetch_episodes(season: &Page, work: &MediaWork, html: &str) -> Result<Vec<Episode>, String> {
    let (mut found, mut until) = season_page(html);
    let mut next = 2;
    // A page links only the next few, so a long season's last page is known
    // once it is reached. The pages after it are empty.
    while next <= until {
        let requests = (next..=until)
            .map(|number| fetch_season_page(format!("{}?epp={number}", season.url()), number))
            .collect();
        let mut furthest = 1;
        for answer in parallel(requests).await {
            let (episodes, linked) =
                answer.ok_or_else(|| "Shahiid Anime's episode list could not be read".to_owned())??;
            found.extend(episodes);
            furthest = furthest.max(linked);
        }
        next = until + 1;
        if furthest > until {
            until = (until + PAGE_BATCH).min(MAX_SEASON_PAGES);
        }
    }
    Ok(number_episodes(work, found))
}

/// The other seasons of a season's series.
async fn fetch_related(season: &Page, html: &str) -> Vec<Card> {
    if !has_other_seasons(season, html) {
        return Vec::new();
    }
    let Some(series) = trail(html, PageKind::is_series) else {
        return Vec::new();
    };
    // The title itself is what was asked for: it opens without them too.
    let seasons = fetch_seasons(&series).await.unwrap_or_default();
    seasons.into_iter().filter(|(page, _)| page != season).map(|(_, card)| card).collect()
}

async fn fetch_anime(url: &str) -> Result<Anime, String> {
    let (page, html) = work_page(url).await?;
    let work = parse_work(&page, &html)?;
    if page.kind == PageKind::Movie {
        return Ok(Anime {
            name: work.title.clone(),
            playback_item: Some(movie_item(&work)),
            work,
            episodes: Vec::new(),
            seasons: Vec::new(),
            related: Vec::new(),
        });
    }
    let (episodes, related) = tokio::join!(fetch_episodes(&page, &work, &html), fetch_related(&page, &html));
    Ok(Anime {
        name: work.title.clone(),
        work,
        episodes: episodes?,
        seasons: Vec::new(),
        playback_item: None,
        related,
    })
}

// --- Playback ---------------------------------------------------------------

/// A button of the servers' row.
#[derive(Debug, PartialEq, Eq)]
enum Server {
    /// It carries its iframe's address, or the page already shows it.
    Known(String),
    /// Its iframe is asked for with these values.
    Asked { post: String, id: String, name: String },
}

/// The address of the iframe in a piece of the site's HTML.
fn iframe(html: &str) -> Option<String> {
    let document = Document::from(html);
    let found = document.select("iframe[src]").iter().find_map(|frame| frame.attr("src").map(|src| src.to_string()));
    found
}

fn servers(html: &str) -> Result<Vec<Server>, String> {
    let document = Document::from(html);
    let digits = |value: &str| (1..=12).contains(&value.len()) && value.bytes().all(|byte| byte.is_ascii_digit());
    let word = |value: &str| {
        (1..=64).contains(&value.len()) && value.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
    };
    let buttons = document.select(".movies-servers a.buttosn, .tabs-ul a.buttosn");
    if !buttons.exists() {
        return Err("Shahiid Anime has no video for this title yet. Try another provider.".to_owned());
    }
    // The first server's iframe is on the page.
    let mut shown = document
        .select("#services-cntn-ajax iframe[src]")
        .iter()
        .find_map(|frame| frame.attr("src").map(|src| src.to_string()));
    let mut found = Vec::new();
    for button in buttons.iter() {
        let shown = shown.take();
        let label = text_of(&button).to_lowercase();
        if UNUSED_SERVERS.iter().any(|name| label.contains(name)) {
            continue;
        }
        let attribute = |name: &str| button.attr(name).unwrap_or_default().to_string();
        let server = if let Some(address) = iframe(&attribute("data-frameserver")).or(shown) {
            Server::Known(address)
        } else {
            let (post, id, name) = (attribute("data-post"), attribute("data-server-id"), attribute("data-serv"));
            if !digits(&post) || !digits(&id) || !word(&name) {
                continue;
            }
            Server::Asked { post, id, name }
        };
        if !found.contains(&server) {
            found.push(server);
        }
    }
    Ok(found)
}

/// The request the site's own script makes for a server's iframe.
fn iframe_request(post: &str, id: &str, name: &str) -> Result<reqwest::Url, String> {
    reqwest::Url::parse_with_params(
        &format!("{BASE}/wp-admin/admin-ajax.php"),
        [("action", "codecanal_ajax_request"), ("post", post), ("server_id", id), ("serv", name)],
    )
    .map_err(|error| format!("Unsupported Shahiid Anime request URL: {error}"))
}

fn source(address: &str) -> Option<Source> {
    let address = address.trim();
    let address = if address.starts_with("//") { format!("https:{address}") } else { address.to_owned() };
    let mut url = reqwest::Url::parse(&address).ok()?;
    url.set_fragment(None);
    let url = crate::scrape::parsing::urls::without_www(url);
    let Player { host, name: label, .. } = PLAYERS.into_iter().find(|player| url.host_str() == Some(player.host))?;
    let url = url.to_string();
    let provider = embedded_player_provider(&url)?;
    Some(Source {
        label: label.to_owned(),
        res: None,
        premium: false,
        src: url.clone(),
        provider_id: SHAHIID_PROVIDER_ID.to_owned(),
        server_id: host.to_owned(),
        server_name: label.to_owned(),
        target: PlaybackTarget::Embed { url, provider: provider.to_owned() },
        mime: None,
        headers: BTreeMap::new(),
        referer: Some(format!("{BASE}/")),
        subtitles: Vec::new(),
        audio_tracks: Vec::new(),
        transcript: None,
        proxied: false,
    })
}

fn player_position(source: &Source) -> usize {
    PLAYERS.iter().position(|player| player.host == source.server_id).unwrap_or(PLAYERS.len())
}

/// The sources of a title: those whose page may be read, and those that are
/// only framed. A second video on the same host is a server of its own.
fn sources_of(addresses: &[String]) -> (Vec<Source>, Vec<Source>) {
    let mut seen = HashSet::new();
    let mut sources: Vec<Source> = addresses
        .iter()
        .filter_map(|address| source(address))
        .filter(|source| seen.insert(source.src.clone()))
        .collect();
    sources.sort_by_key(player_position);
    let (mut readable, mut framed): (Vec<Source>, Vec<Source>) =
        sources.into_iter().partition(|source| PLAYERS.get(player_position(source)).is_some_and(|player| player.readable));
    let mut copies: HashMap<String, u32> = HashMap::new();
    for source in readable.iter_mut().chain(framed.iter_mut()) {
        let copy = copies.entry(source.server_name.clone()).or_default();
        *copy += 1;
        if *copy > 1 {
            source.label = format!("{} {copy}", source.server_name);
            source.server_name = source.label.clone();
            source.server_id = format!("{}-{copy}", source.server_id);
        }
    }
    (readable, framed)
}

async fn fetch_episode(url: &str) -> Result<EpisodeData, String> {
    let page = page(url)
        .filter(|page| page.kind.is_episode() || page.kind == PageKind::Movie)
        .ok_or_else(|| "Unsupported Shahiid Anime playback URL".to_owned())?;
    let html = fetch(&page).await?;
    let requests = servers(&html)?
        .into_iter()
        .map(|server| {
            let opened_from = page.url();
            async move {
                match server {
                    Server::Known(address) => Ok(Some(address)),
                    Server::Asked { post, id, name } => {
                        let referer = reqwest::Url::parse(&opened_from).map_err(|error| error.to_string())?;
                        let answer = SITE.get_with_referer(&iframe_request(&post, &id, &name)?, &referer).await?;
                        Ok::<_, String>(iframe(&answer))
                    }
                }
            }
        })
        .collect();
    let mut addresses = Vec::new();
    let mut failure = None;
    for answer in parallel(requests).await.into_iter().flatten() {
        match answer {
            Ok(address) => addresses.extend(address),
            Err(error) => failure = Some(error),
        }
    }
    let referer = format!("{BASE}/");
    let (readable, framed) = sources_of(&addresses);
    let mut sources = crate::providers::embeds::prefer_own_player(readable, &referer).await;
    sources.extend(framed);
    if sources.is_empty() {
        return Err(failure.unwrap_or_else(|| {
            "Shahiid Anime has no server the app can use for this title. Try another provider.".to_owned()
        }));
    }
    Ok(EpisodeData {
        sources,
        poster: parse_work(&page, &html).map(|work| work.image).unwrap_or_default(),
        thumbs: String::new(),
        thumbnail_page: String::new(),
        transcript: None,
    })
}

pub struct ShahiidAdapter;

impl ProviderAdapter for ShahiidAdapter {
    fn entry(&self) -> ProviderEntry {
        crate::providers::catalog::entry(SHAHIID_PROVIDER_ID)
    }

    fn health_check(&self) -> AdapterFuture<'_, ()> {
        Box::pin(async { fetch_listing("episodes", 1).await.map(|_| ()) })
    }

    fn home(&self) -> AdapterFuture<'_, Home> {
        Box::pin(fetch_home())
    }

    fn browse_filters(&self) -> AdapterFuture<'_, crate::scrape::BrowseFilterOptions> {
        Box::pin(async { Ok(filters()) })
    }

    fn browse(
        &self,
        page: u32,
        genre: Option<String>,
        catalog_type: Option<String>,
        _sort_value: Option<String>,
        _ascending: Option<bool>,
    ) -> AdapterFuture<'_, crate::scrape::BrowseResult> {
        Box::pin(fetch_browse(page, genre, catalog_type))
    }

    fn search(&self, query: String) -> AdapterFuture<'_, Vec<Card>> {
        Box::pin(async move { fetch_search(&query).await })
    }

    fn anime(&self, url: String) -> AdapterFuture<'_, Anime> {
        Box::pin(async move { fetch_anime(&url).await })
    }

    fn episode(&self, _app: AppHandle, url: String) -> AdapterFuture<'_, EpisodeData> {
        Box::pin(async move { fetch_episode(&url).await })
    }

    fn image(&self, url: String) -> AdapterFuture<'_, super::ImageData> {
        Box::pin(async move {
            let url = picture(&url).ok_or_else(|| "Unsupported Shahiid Anime image URL".to_owned())?;
            SITE.image(&url).await
        })
    }

    fn owns_image_host(&self, host: &str) -> bool {
        SITE.owns_image_host(host)
    }

    fn work(&self, url: String) -> AdapterFuture<'_, Option<MediaWork>> {
        Box::pin(async move {
            let (page, html) = work_page(&url).await?;
            parse_work(&page, &html).map(Some)
        })
    }

    fn playback_items(&self, work: MediaWork) -> AdapterFuture<'_, Option<Vec<PlaybackItem>>> {
        Box::pin(async move {
            if work.kind == MediaKind::Movie {
                return Ok(Some(vec![movie_item(&work)]));
            }
            let (page, html) = work_page(&work.url).await?;
            let episodes = fetch_episodes(&page, &work, &html).await?;
            Ok(Some(episode_items(&work.id, episodes)))
        })
    }

    fn playback_offers(&self, _app: AppHandle, item: PlaybackItem) -> AdapterFuture<'_, Option<Vec<PlaybackOffer>>> {
        Box::pin(async move {
            let sources = fetch_episode(&item.url).await?.sources;
            // A stream's own host changes from one time to the next; the server's name does not.
            let servers: Vec<String> = sources.iter().map(|source| source.server_id.clone()).collect();
            let mut offers = offers_by_host(sources);
            for (offer, server) in offers.iter_mut().zip(servers) {
                offer.server = Some(server);
            }
            Ok(Some(offers))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LISTING: &str = include_str!("../../tests/fixtures/shahiid/listing.html");
    const SEASON: &str = include_str!("../../tests/fixtures/shahiid/season.html");
    const EPISODE: &str = include_str!("../../tests/fixtures/shahiid/episode.html");
    const MOVIE: &str = include_str!("../../tests/fixtures/shahiid/movie.html");

    fn season() -> Page {
        page("https://shahiid-anime.net/seasons/paper-harbor-2/").expect("a season")
    }

    #[test]
    fn recognizes_only_its_own_pages() {
        assert_eq!(season().work_id(), "shahiid:season:paper-harbor-2");
        let dubbed = page("https://shahiid-anime.net/seasonsDubbed/paper-harbor").expect("a dubbed season");
        assert_eq!(dubbed.work_id(), "shahiid:dubbed-season:paper-harbor");
        assert_eq!(dubbed.url(), "https://shahiid-anime.net/seasonsDubbed/paper-harbor/");
        // Arabic slugs come escaped in either case, or as they are.
        for url in ["https://shahiid-anime.net/episodes/%D9%85-1/", "https://shahiid-anime.net/episodes/م-1/"] {
            assert_eq!(page(url).unwrap().url(), "https://shahiid-anime.net/episodes/%d9%85-1/");
        }
        for url in [
            "http://shahiid-anime.net/anime/quiet-tide/",
            "https://shahiid-anime.net:8443/anime/quiet-tide/",
            "https://user@shahiid-anime.net/anime/quiet-tide/",
            "https://shahiid-anime.net.evil.test/anime/quiet-tide/",
            "https://shahiid-anime.net/anime/page/2/",
            "https://shahiid-anime.net/anime/",
            "https://shahiid-anime.net/seasons/?serie=1",
            "https://shahiid-anime.net/studio/someone/",
        ] {
            assert_eq!(page(url), None, "{url}");
        }
    }

    #[test]
    fn titles_keep_the_name_anime_catalogues_use() {
        for (value, title) in [
            ("أنمي Paper Harbor مترجم", "Paper Harbor"),
            ("انمي Paper Harbor ميناء الورق مترجم", "Paper Harbor"),
            ("أنمي Paper Harbor الموسم الثاني مترجم", "Paper Harbor Season 2"),
            ("أنمي Paper Harbor 2nd Season الموسم الثاني مترجم", "Paper Harbor 2nd Season"),
            ("أنمي Paper Harbor II الموسم الثاني مترجم", "Paper Harbor II"),
            ("أنمي Paper Harbor الموسم الأول مدبلج", "Paper Harbor (Dubbed)"),
            ("أنمي Paper Harbor (2011) مدبلج (نسخة ثانية)", "Paper Harbor (2011) (Dubbed)"),
            ("فيلم ميناء الورق 29 Paper Harbor Movie 29: Tide مترجم بلوراي", "Paper Harbor Movie 29: Tide"),
            ("مشاهدة وتحميل أنمي ميناء رقم 8 الموسم الثاني مدبلج | Harbor No. 8 Season 2", "Harbor No. 8 Season 2 (Dubbed)"),
            ("أنمي 86 Harbors مترجم", "86 Harbors"),
            ("أنمي Paper Harbor الحلقة 11 والأخيرة مترجمة", "Paper Harbor"),
            ("أنمي ميناء الورق مدبلج", "ميناء الورق (Dubbed)"),
        ] {
            assert_eq!(display_title(value), title, "{value}");
        }
    }

    #[test]
    fn episode_numbers_are_whole() {
        assert_eq!(episode_number("Paper Harbor الحلقة 01 مترجمة"), Some(1));
        assert_eq!(episode_number("Paper Harbor الحلقة 12 والأخيرة"), Some(12));
        assert_eq!(episode_number("Paper Harbor الحلقة 12.5 مترجمة"), None);
        assert_eq!(episode_number("Paper Harbor حلقة خاصة"), None);
    }

    #[test]
    fn listings_become_cards() {
        let found = listing(LISTING);
        assert_eq!(found.len(), 5);
        assert_eq!(found[0].name, "Paper Harbor");
        assert_eq!(found[0].url, "https://shahiid-anime.net/series/paper-harbor/");
        // The widest poster, not the full picture.
        assert_eq!(found[0].image, "https://shahiid-anime.net/wp-content/uploads/harbor-350x496.jpg");
        assert_eq!(found[3].episode, Some(4));
        assert_eq!(found[4].image, "", "a picture from elsewhere is not shown");
    }

    #[test]
    fn search_prefers_seasons_to_their_series_and_leaves_episodes_out() {
        let names: Vec<String> = search_results(LISTING).unwrap().into_iter().map(|card| card.name).collect();
        assert_eq!(names, ["Paper Harbor Season 2", "Quiet Tide"]);
        assert!(search_results("<body class=\"rtl search-no-results\"></body>").unwrap().is_empty());
        assert!(search_results("<body></body>").unwrap_err().contains("layout changed"));
    }

    #[test]
    fn a_season_has_its_story_and_episodes() {
        let work = parse_work(&season(), SEASON).unwrap();
        assert_eq!(work.title, "Paper Harbor Season 2");
        assert_eq!(work.kind, MediaKind::Anime);
        assert_eq!(work.description, "A made-up story.");
        assert_eq!(work.genres, ["مغامرات"]);
        let (found, furthest) = season_page(SEASON);
        assert_eq!(furthest, 2);
        let episodes = number_episodes(&work, found);
        let listed: Vec<(u32, &str)> = episodes.iter().map(|episode| (episode.number, episode.name.as_str())).collect();
        assert_eq!(listed, [(1, "Episode 1"), (2, "Episode 2"), (3, "Paper Harbor حلقة خاصة مترجمة")]);
        assert_eq!(episodes[0].url, "https://shahiid-anime.net/episodes/paper-harbor-2-ep-1/");
        assert_eq!(episodes[0].id, "shahiid:season:paper-harbor-2:episode:1");
    }

    #[test]
    fn pages_lead_to_the_titles_above_them() {
        assert_eq!(trail(SEASON, PageKind::is_series).unwrap().work_id(), "shahiid:series:paper-harbor");
        assert_eq!(trail(EPISODE, PageKind::is_season).unwrap(), season());
        assert!(has_other_seasons(&season(), SEASON));
        assert!(!has_other_seasons(&season(), EPISODE));
    }

    #[test]
    fn an_episode_asks_only_for_servers_it_can_use() {
        // Megamax is first, and what the page shows is its player.
        assert_eq!(
            servers(EPISODE).unwrap(),
            [
                Server::Asked { post: "501".into(), id: "12".into(), name: "_server_movie_12".into() },
                Server::Asked { post: "501".into(), id: "14".into(), name: "_server_movie_14".into() },
            ]
        );
        assert_eq!(
            iframe_request("501", "12", "_server_movie_12").unwrap().as_str(),
            "https://shahiid-anime.net/wp-admin/admin-ajax.php?action=codecanal_ajax_request&post=501&server_id=12&serv=_server_movie_12"
        );
        assert!(servers("<body></body>").unwrap_err().contains("no video"));
    }

    #[test]
    fn a_film_carries_its_servers() {
        let film = page("https://shahiid-anime.net/anime/quiet-tide/").unwrap();
        assert_eq!(parse_work(&film, MOVIE).unwrap().kind, MediaKind::Movie);
        let addresses: Vec<String> = servers(MOVIE)
            .unwrap()
            .into_iter()
            .map(|server| match server {
                Server::Known(address) => address,
                asked => panic!("{asked:?}"),
            })
            .collect();
        let (readable, framed) = sources_of(&addresses);
        let hosts: Vec<&str> = readable.iter().map(|source| source.server_id.as_str()).collect();
        assert_eq!(hosts, ["ok.ru", "videa.hu"]);
        assert_eq!(readable[1].src, "https://videa.hu/player?v=madeup1");
        assert!(framed.is_empty());
    }

    #[test]
    fn copies_on_one_host_are_servers_of_their_own() {
        let addresses = [
            "https://dood.to/e/a",
            "//sendvid.com/embed/a",
            "//ok.ru/videoembed/1",
            "//sendvid.com/embed/b",
            "//sendvid.com/embed/a",
            "https://dood.wf/e/b",
        ]
        .map(str::to_owned);
        let (readable, framed) = sources_of(&addresses);
        let shown = |sources: &[Source]| -> Vec<(String, String)> {
            sources.iter().map(|source| (source.label.clone(), source.server_id.clone())).collect()
        };
        let pair = |label: &str, id: &str| (label.to_owned(), id.to_owned());
        assert_eq!(
            shown(&readable),
            [pair("Ok", "ok.ru"), pair("Sendvid", "sendvid.com"), pair("Sendvid 2", "sendvid.com-2")]
        );
        assert_eq!(shown(&framed), [pair("Doodstream", "dood.to"), pair("Doodstream 2", "dood.wf-2")]);
    }

    #[test]
    fn every_genre_has_a_name_and_two_lists() {
        let values: HashSet<&str> = GENRES.iter().map(|(value, ..)| *value).collect();
        assert_eq!(values.len(), GENRES.len());
        assert_eq!(filters().genres.len(), GENRES.len());
        for (.., series, films) in GENRES {
            for name in [series, films] {
                let url = reqwest::Url::parse(&format!("{BASE}/series-cats/{name}/")).unwrap();
                assert!(SITE.owns(&url) && !name.contains([' ', '/']), "{name}");
            }
        }
    }

    #[test]
    fn only_reviewed_players_are_used() {
        assert_eq!(source("//ok.ru/videoembed/1").unwrap().src, "https://ok.ru/videoembed/1");
        for address in [
            "https://share4max.com/iframe/a",
            "https://www.file-up.org/embed-a.html",
            "https://ok.ru.evil.test/videoembed/1",
            "http://ok.ru/videoembed/1",
            "javascript:alert(1)",
        ] {
            assert!(source(address).is_none(), "{address}");
        }
    }
}
