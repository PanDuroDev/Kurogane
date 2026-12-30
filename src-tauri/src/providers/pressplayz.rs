//! PressPlayZ (pressplayz.top) provider adapter: movies and series, played by
//! other sites' embedded players.
//!
//! The site is built with Astro over TMDB's data. The site map, as of December
//! 2026:
//!
//! - listings: `/movies` and `/tv` (the 20 most popular), `/explore?q=QUERY`
//!   (20 results). All of them render `a[href^="/watch/"] img` cards. Further
//!   pages and genres only come from `/api/`, which the site's robots.txt closes
//!   to programs, so the app does without them.
//! - works: `/watch/movie-<slug>` and `/watch/tv-<slug>`, an episode as
//!   `?season=<n>&episode=<n>`. The slug ends in a code of the site's own, so it
//!   is the work's id. The data is in the `props` of the page's components
//!   ([`props`]) and, for a film, in its schema.org description.
//! - playback: the players take the TMDB number the page names. Of the site's
//!   four, VidMario and VidFast are used. VidNext's advertising takes the device's
//!   fingerprint, and Vidsrc blocks browser tools; both refuse a sandboxed frame.
//!
//! The provider is on by default; `ANIME3RB_ENABLE_PRESSPLAYZ_PROVIDER=0` hides it.

use crate::providers::shared::{
    episode_items, home_of, movie_item, movies_and_series, offers_by_host, tmdb_player, TmdbVideo, VIDFAST, VIDMARIO,
};
use crate::providers::site::Site;
use crate::providers::{
    AdapterFuture, MediaKind, MediaWork, PlaybackItem, PlaybackOffer, ProviderAdapter, ProviderEntry,
};
use crate::scrape::{Anime, BrowseFilterOptions, BrowseResult, Card, Episode, EpisodeData, Home, Season};
use dom_query::Document;
use serde_json::Value;
use std::collections::HashSet;
use tauri::AppHandle;

pub const PRESSPLAYZ_PROVIDER_ID: &str = "pressplayz";
const HOST: &str = "pressplayz.top";
const BASE: &str = "https://pressplayz.top";
pub(crate) const ENABLE_FLAG: &str = "ANIME3RB_ENABLE_PRESSPLAYZ_PROVIDER";

pub(crate) const SITE: Site = Site {
    id: PRESSPLAYZ_PROVIDER_ID,
    name: "PressPlayZ",
    hosts: &[HOST],
    image_hosts: &["image.tmdb.org"],
    max_page_bytes: 6 * 1024 * 1024,
    moves_to: None,
};

/// A film's or a series' page, or one episode of a series.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Page {
    kind: MediaKind,
    slug: String,
    /// Season and episode.
    episode: Option<(u32, u32)>,
}

impl Page {
    const fn folder(&self) -> &'static str {
        match self.kind {
            MediaKind::Movie => "movie",
            _ => "tv",
        }
    }

    fn work_id(&self) -> String {
        format!("{PRESSPLAYZ_PROVIDER_ID}:{}:{}", self.folder(), self.slug)
    }

    fn title_url(&self) -> String {
        format!("{BASE}/watch/{}-{}", self.folder(), self.slug)
    }

    fn episode_url(&self, season: u32, episode: u32) -> String {
        format!("{}?season={season}&episode={episode}", self.title_url())
    }
}

fn place(value: &str) -> Option<u32> {
    (!value.starts_with('0') && value.len() <= 6 && value.bytes().all(|byte| byte.is_ascii_digit()))
        .then(|| value.parse().ok())
        .flatten()
}

/// Mirrors `pressplayz` in src/lib/provider-definitions.ts.
fn parse_page(value: &str) -> Option<Page> {
    let url = reqwest::Url::parse(BASE).ok()?.join(value).ok()?;
    if !SITE.owns(&url) || url.fragment().is_some() {
        return None;
    }
    let name = url.path().strip_prefix("/watch/")?;
    let name = name.strip_suffix('/').unwrap_or(name);
    let (folder, slug) = name.split_once('-')?;
    let kind = match folder {
        "movie" => MediaKind::Movie,
        "tv" => MediaKind::Series,
        _ => return None,
    };
    let known = |byte: u8| byte.is_ascii_alphanumeric() || b"%'._~-".contains(&byte);
    if slug.is_empty() || slug.len() > 512 || !slug.bytes().all(known) {
        return None;
    }
    let episode = match url.query() {
        None => None,
        Some(query) if kind == MediaKind::Series => {
            let (season, episode) = query.strip_prefix("season=")?.split_once("&episode=")?;
            Some((place(season)?, place(episode)?))
        }
        Some(_) => return None,
    };
    Some(Page { kind, slug: slug.to_owned(), episode })
}

/// Astro writes each value as `[0, value]` and each list as `[1, [values]]`.
fn plain(value: Value) -> Value {
    match value {
        Value::Array(pair) => {
            let mut pair = pair.into_iter();
            match (pair.next().and_then(|kind| kind.as_u64()), pair.next()) {
                (Some(0), Some(value)) => plain(value),
                (Some(1), Some(Value::Array(items))) => Value::Array(items.into_iter().map(plain).collect()),
                _ => Value::Null,
            }
        }
        Value::Object(fields) => Value::Object(fields.into_iter().map(|(key, value)| (key, plain(value))).collect()),
        other => other,
    }
}

/// What the page hands to one of its components, by the component's name.
fn props(document: &Document, component: &str) -> Option<Value> {
    let props = document
        .select(&format!("astro-island[component-url*=\"/{component}.\"]"))
        .attr("props")?;
    serde_json::from_str(&props).ok().map(plain)
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().trim().to_owned()
}

fn number(value: &Value) -> Option<u32> {
    value.as_u64().and_then(|number| u32::try_from(number).ok())
}

fn cards(document: &Document) -> Vec<Card> {
    let mut seen = HashSet::new();
    document
        .select("a[href^=\"/watch/\"]")
        .iter()
        .filter_map(|link| {
            let image = link.select("img[alt]");
            let name = image.attr("alt")?.trim().to_owned();
            let page = parse_page(&link.attr("href")?)?;
            let url = page.title_url();
            (!name.is_empty() && seen.insert(url.clone())).then(|| Card {
                name,
                url,
                image: image.attr("src").map(|value| value.to_string()).unwrap_or_default(),
                episode: None,
            })
        })
        .collect()
}

/// A listing's cards; a search that found nothing has none.
fn listing(html: &str) -> Result<Vec<Card>, String> {
    let document = Document::from(html);
    if !document.select("astro-island[component-url*=\"/Explore.\"]").exists() {
        return Err(SITE.layout_changed("listing", "the Explore component"));
    }
    Ok(cards(&document))
}

/// The film in the page's schema.org description.
fn film_node(document: &Document) -> Option<Value> {
    document.select("script[type=\"application/ld+json\"]").iter().find_map(|script| {
        let data: Value = serde_json::from_str(&script.text()).ok()?;
        data["@graph"].as_array()?.iter().find(|node| node["@type"] == "Movie").cloned()
    })
}

fn names(list: &Value) -> Vec<String> {
    list.as_array()
        .into_iter()
        .flatten()
        .map(|genre| text(genre.get("name").unwrap_or(genre)))
        .filter(|name| !name.is_empty())
        .collect()
}

/// A season as the page lists it.
struct SeasonEntry {
    number: u32,
    name: String,
    episodes: u32,
}

/// The latest episode shown.
struct EpisodeEntry {
    season: u32,
    episode: u32,
}

/// The numbers of the episodes that have been shown, for each season in order.
///
/// TMDB, whose numbers the site shows, counts long anime through (One Piece's
/// second season opens with episode 62), and knows no "season 2, episode 1" there. It only gives how many a
/// season has, and that way of counting shows in the latest episode, whose
/// number is past the count of its own season and of those before it.
fn shown_episodes<'a>(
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

fn series_episodes(page: &Page, series: &Value) -> Vec<Season> {
    let listed: Vec<SeasonEntry> = series["seasons"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|season| {
            Some(SeasonEntry {
                number: number(&season["season_number"])?,
                name: text(&season["name"]),
                episodes: number(&season["episode_count"])?,
            })
        })
        .collect();
    let last = &series["last_episode_to_air"];
    let last = number(&last["season_number"])
        .zip(number(&last["episode_number"]))
        .map(|(season, episode)| EpisodeEntry { season, episode });
    shown_episodes(&listed, last.as_ref())
        .into_iter()
        .map(|(season, numbers)| {
            let id = format!("{}:season:{}", page.work_id(), season.number);
            let title = if season.name.is_empty() { format!("Season {}", season.number) } else { season.name.clone() };
            let episodes = numbers
                .map(|number| Episode {
                    id: format!("{id}:episode:{number}"),
                    number,
                    name: format!("Episode {number}"),
                    url: page.episode_url(season.number, number),
                    season_id: Some(id.clone()),
                    season_number: Some(season.number),
                    season_title: Some(title.clone()),
                })
                .collect();
            Season { id, number: season.number, title, episodes }
        })
        .collect()
}

fn title_of(page: &Page, html: &str) -> Result<Anime, String> {
    let document = Document::from(html);
    let (name, description, image, genres, seasons) = match page.kind {
        MediaKind::Movie => {
            let film = film_node(&document).ok_or_else(|| SITE.layout_changed("movie", "a schema.org Movie"))?;
            (text(&film["name"]), text(&film["description"]), text(&film["image"]), names(&film["genre"]), Vec::new())
        }
        _ => {
            let player = props(&document, "TVShowPlayer")
                .ok_or_else(|| SITE.layout_changed("series", "the TVShowPlayer component"))?;
            let series = &player["result"];
            let poster = text(&series["poster_path"]);
            let image = if poster.is_empty() { poster } else { format!("https://image.tmdb.org/t/p/w500{poster}") };
            (text(&series["name"]), text(&series["overview"]), image, names(&series["genres"]), series_episodes(page, series))
        }
    };
    if name.is_empty() {
        return Err(SITE.layout_changed("title", "a name"));
    }
    if page.kind != MediaKind::Movie && seasons.is_empty() {
        return Err("PressPlayZ has no episodes for this series yet. Try another provider.".to_owned());
    }
    let work = MediaWork {
        id: page.work_id(),
        provider: PRESSPLAYZ_PROVIDER_ID.to_owned(),
        kind: page.kind,
        title: name.clone(),
        url: page.title_url(),
        image,
        description,
        genres,
    };
    let playback_item = (page.kind == MediaKind::Movie).then(|| movie_item(&work));
    let mut related = cards(&document);
    related.retain(|card| card.url != work.url);
    Ok(Anime {
        name,
        episodes: seasons.iter().flat_map(|season| season.episodes.iter().cloned()).collect(),
        seasons,
        playback_item,
        related,
        work,
    })
}

/// The video in the players' numbers, and its poster. `page` is a film or an episode.
fn video_of(page: &Page, html: &str) -> Result<(TmdbVideo, String), String> {
    let id = props(&Document::from(html), "WatchHistoryTracker")
        .and_then(|tracker| tracker["mediaId"].as_u64())
        .filter(|id| *id > 0)
        .ok_or_else(|| SITE.layout_changed("player", "the title's TMDB number"))?;
    let video = match (page.kind, page.episode) {
        (MediaKind::Movie, _) => TmdbVideo::Movie(id),
        (_, Some((season, episode))) => TmdbVideo::Episode { series: id, season, episode },
        _ => return Err("PressPlayZ series playback requires an episode URL".to_owned()),
    };
    // The poster only decorates the player.
    let poster = title_of(page, html).map(|title| title.work.image).unwrap_or_default();
    Ok((video, poster))
}

async fn fetch(address: &str) -> Result<String, String> {
    let url = reqwest::Url::parse(address).map_err(|_| "Unsupported PressPlayZ request URL".to_owned())?;
    SITE.get(&url).await
}

async fn fetch_listing(path: &str) -> Result<Vec<Card>, String> {
    listing(&fetch(&format!("{BASE}/{path}")).await?)
}

/// The title a link leads to, also when it is an episode's.
async fn fetch_title(url: &str) -> Result<Anime, String> {
    let page = parse_page(url).ok_or_else(|| "Unsupported PressPlayZ work URL".to_owned())?;
    title_of(&page, &fetch(&page.title_url()).await?)
}

async fn fetch_episode(url: &str) -> Result<EpisodeData, String> {
    let page = parse_page(url)
        .filter(|page| page.kind == MediaKind::Movie || page.episode.is_some())
        .ok_or_else(|| "Unsupported PressPlayZ playback URL".to_owned())?;
    let (video, poster) = video_of(&page, &fetch(&page.title_url()).await?)?;
    Ok(EpisodeData {
        sources: [&VIDMARIO, &VIDFAST]
            .into_iter()
            .map(|player| tmdb_player(PRESSPLAYZ_PROVIDER_ID, player, video))
            .collect(),
        poster,
        thumbs: String::new(),
        thumbnail_page: String::new(),
        transcript: None,
    })
}

pub struct PressPlayZAdapter;

impl ProviderAdapter for PressPlayZAdapter {
    fn entry(&self) -> ProviderEntry {
        crate::providers::catalog::entry(PRESSPLAYZ_PROVIDER_ID)
    }

    fn health_check(&self) -> AdapterFuture<'_, ()> {
        Box::pin(async { fetch_listing("movies").await.map(|_| ()) })
    }

    fn home(&self) -> AdapterFuture<'_, Home> {
        Box::pin(async {
            let (movies, series) = tokio::join!(fetch_listing("movies"), fetch_listing("tv"));
            home_of(vec![("Popular movies", movies), ("Popular series", series)], || {
                SITE.layout_changed("home", "title cards")
            })
        })
    }

    fn browse_filters(&self) -> AdapterFuture<'_, BrowseFilterOptions> {
        Box::pin(async { Ok(BrowseFilterOptions { genres: Vec::new(), types: movies_and_series() }) })
    }

    fn browse(
        &self,
        page: u32,
        _genre: Option<String>,
        catalog_type: Option<String>,
        _sort_value: Option<String>,
        _ascending: Option<bool>,
    ) -> AdapterFuture<'_, BrowseResult> {
        Box::pin(async move {
            let path = match catalog_type.as_deref().map(str::trim).filter(|value| !value.is_empty()) {
                None | Some("movies") => "movies",
                Some("series") => "tv",
                Some(_) => return Err("Unsupported PressPlayZ catalog type".to_owned()),
            };
            // The site repeats its first page for any other.
            let items = if page > 1 { Vec::new() } else { fetch_listing(path).await? };
            Ok(BrowseResult { items, sort_options: Vec::new(), selected_sort: None, ascending: None })
        })
    }

    fn search(&self, query: String) -> AdapterFuture<'_, Vec<Card>> {
        Box::pin(async move { fetch_listing(&format!("explore?q={}", urlencoding::encode(query.trim()))).await })
    }

    fn anime(&self, url: String) -> AdapterFuture<'_, Anime> {
        Box::pin(async move { fetch_title(&url).await })
    }

    fn episode(&self, _app: AppHandle, url: String) -> AdapterFuture<'_, EpisodeData> {
        Box::pin(async move { fetch_episode(&url).await })
    }

    fn image(&self, url: String) -> AdapterFuture<'_, super::ImageData> {
        Box::pin(async move { SITE.image(&url).await })
    }

    fn owns_image_host(&self, host: &str) -> bool {
        SITE.owns_image_host(host)
    }

    fn work(&self, url: String) -> AdapterFuture<'_, Option<MediaWork>> {
        Box::pin(async move { fetch_title(&url).await.map(|title| Some(title.work)) })
    }

    fn playback_items(&self, work: MediaWork) -> AdapterFuture<'_, Option<Vec<PlaybackItem>>> {
        Box::pin(async move {
            if work.kind == MediaKind::Movie {
                return Ok(Some(vec![movie_item(&work)]));
            }
            Ok(Some(episode_items(&work.id, fetch_title(&work.url).await?.episodes)))
        })
    }

    fn playback_offers(&self, _app: AppHandle, item: PlaybackItem) -> AdapterFuture<'_, Option<Vec<PlaybackOffer>>> {
        Box::pin(async move { Ok(Some(offers_by_host(fetch_episode(&item.url).await?.sources))) })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LISTING: &str = include_str!("../../tests/fixtures/pressplayz/listing.html");
    const MOVIE: &str = include_str!("../../tests/fixtures/pressplayz/movie.html");
    const SERIES: &str = include_str!("../../tests/fixtures/pressplayz/series.html");

    #[test]
    fn recognizes_only_its_own_pages() {
        let film = parse_page("https://pressplayz.top/watch/movie-howl's-moving-castle-x9y83").unwrap();
        assert_eq!(film.work_id(), "pressplayz:movie:howl's-moving-castle-x9y83");
        assert_eq!(parse_page("/watch/movie-léon-ykcy7").unwrap().slug, "l%C3%A9on-ykcy7");
        let episode = parse_page("https://pressplayz.top/watch/tv-from-aw32e?season=2&episode=3").unwrap();
        assert_eq!(episode.episode, Some((2, 3)));
        assert_eq!(episode.title_url(), "https://pressplayz.top/watch/tv-from-aw32e");
        for other in [
            "https://pressplayz.top/movies",
            "https://pressplayz.top/watch-party",
            "https://pressplayz.top/watch/dune",
            "https://pressplayz.top/watch/movie-a/b",
            "https://pressplayz.top/watch/movie-a?season=1&episode=1",
            "https://pressplayz.top/watch/tv-a?season=0&episode=1",
            "https://pressplayz.top/watch/tv-a?season=1",
            "http://pressplayz.top/watch/movie-a",
            "https://pressplayz.top.evil.test/watch/movie-a",
        ] {
            assert_eq!(parse_page(other), None, "{other}");
        }
    }

    #[test]
    fn listings_hold_each_title_once() {
        let cards = listing(LISTING).expect("cards");
        let found: Vec<(&str, &str)> = cards.iter().map(|card| (card.name.as_str(), card.url.as_str())).collect();
        assert_eq!(found, [
            ("Quiet Tide", "https://pressplayz.top/watch/movie-quiet-tide-ab12c"),
            ("Paper Lantern's Light", "https://pressplayz.top/watch/tv-paper-lantern's-light-de34f"),
        ]);
        assert_eq!(cards[0].image, "https://image.tmdb.org/t/p/w300/tide.jpg");
        assert!(listing("<html><body>Something else</body></html>").is_err());
    }

    #[test]
    fn a_film_plays_itself() {
        let page = parse_page("/watch/movie-quiet-tide-ab12c").unwrap();
        let film = title_of(&page, MOVIE).expect("a film");
        assert_eq!(film.name, "Quiet Tide");
        assert_eq!(film.work.genres, ["Drama"]);
        assert_eq!(film.work.image, "https://image.tmdb.org/t/p/w500/tide.jpg");
        assert_eq!(film.playback_item.unwrap().url, page.title_url());
        assert_eq!(film.related.len(), 1, "without itself");
        let (video, poster) = video_of(&page, MOVIE).unwrap();
        assert_eq!(video, TmdbVideo::Movie(101));
        assert_eq!(poster, "https://image.tmdb.org/t/p/w500/tide.jpg");
    }

    #[test]
    fn a_series_lists_the_episodes_that_were_shown() {
        let page = parse_page("/watch/tv-paper-lanterns-de34f").unwrap();
        let series = title_of(&page, SERIES).expect("a series");
        assert_eq!(series.name, "Paper Lanterns");
        assert_eq!(series.work.description, "A made-up \"show\".");
        // No specials, and only what was shown of the second season.
        let places: Vec<(Option<u32>, u32)> =
            series.episodes.iter().map(|episode| (episode.season_number, episode.number)).collect();
        assert_eq!(places, [(Some(1), 1), (Some(1), 2), (Some(1), 3), (Some(2), 1), (Some(2), 2)]);
        let last = series.episodes.last().unwrap();
        assert_eq!(last.id, "pressplayz:tv:paper-lanterns-de34f:season:2:episode:2");
        assert_eq!(last.url, "https://pressplayz.top/watch/tv-paper-lanterns-de34f?season=2&episode=2");

        assert!(video_of(&page, SERIES).is_err(), "a series is not one video");
        let episode = parse_page(&last.url).unwrap();
        let (video, _) = video_of(&episode, SERIES).unwrap();
        assert_eq!(video, TmdbVideo::Episode { series: 202, season: 2, episode: 2 });
    }
}
