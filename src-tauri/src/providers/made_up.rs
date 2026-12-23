//! A provider for a site that does not exist, used only in tests.
//!
//! It shows the least a website provider needs, and proves that the shared
//! contract is enough to add one: docs/adding-a-provider.md walks through it.
//! Its pages are in this file, so nothing is requested. A real provider reads
//! them with [`super::site::Site::get`] and takes its entry from the catalogue
//! ([`super::catalog::entry`]).

use super::shared::{
    clean_text, episode_items, first_attr, first_text, home_of, leading_number, movie_item,
    movies_and_series, season_number, text_of,
};
use super::site::Site;
use super::{
    AdapterFuture, Capabilities, MediaKind, MediaWork, PlaybackItem, ProviderAdapter, ProviderEntry,
};
use crate::scrape::{Anime, BrowseFilterOptions, BrowseResult, Card, Episode, Home, Season};
use dom_query::Document;

const ID: &str = "harbor";
const BASE: &str = "https://harbor.example";

const SITE: Site = Site {
    id: ID,
    name: "Harbor",
    hosts: &["harbor.example"],
    image_hosts: &["img.harbor.example"],
    max_page_bytes: 1024 * 1024,
    moves_to: None,
};

const FILMS: &str = r#"
<main><a class="card" href="/film/quiet-tide/"><img src="https://img.harbor.example/quiet-tide.jpg"><b>Quiet Tide</b></a></main>"#;
const SHOWS: &str = r#"
<main><a class="card" href="/show/paper-lanterns/"><img src="https://img.harbor.example/paper-lanterns.jpg"><b>Paper  Lanterns</b></a></main>"#;
const FILM: &str = r#"
<h1>Quiet Tide</h1><p class="story">A made-up film.</p>"#;
const SHOW: &str = r#"
<h1>Paper Lanterns الموسم الثاني</h1><p class="story">A made-up show.</p>
<ul><li><a href="/watch/paper-lanterns-1/">الحلقة 1</a></li><li><a href="/watch/paper-lanterns-2/">الحلقة ٢</a></li></ul>"#;

/// Stands for the site's answers. One listing can be down.
fn get(path: &str, shows_are_down: bool) -> Result<&'static str, String> {
    match path {
        "/films/" => Ok(FILMS),
        "/shows/" if shows_are_down => Err("Harbor request failed with HTTP 503 Service Unavailable".to_owned()),
        "/shows/" => Ok(SHOWS),
        "/film/quiet-tide/" => Ok(FILM),
        "/show/paper-lanterns/" => Ok(SHOW),
        _ => Err("Harbor request failed with HTTP 404 Not Found".to_owned()),
    }
}

fn site_url(value: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(BASE).ok()?.join(value).ok()?;
    SITE.owns(&url).then_some(url)
}

/// A title's kind and work id: `/film/<slug>/` or `/show/<slug>/`.
fn title(url: &reqwest::Url) -> Option<(MediaKind, String)> {
    let (folder, slug) = url.path().trim_matches('/').split_once('/')?;
    let kind = match folder {
        "film" => MediaKind::Movie,
        "show" => MediaKind::Series,
        _ => return None,
    };
    Some((kind, format!("{ID}:{folder}:{slug}")))
}

fn cards(html: &str) -> Result<Vec<Card>, String> {
    let document = Document::from(html);
    if !document.select("main").exists() {
        return Err(SITE.layout_changed("listing", "main"));
    }
    Ok(document
        .select("main a.card[href]")
        .iter()
        .filter_map(|link| {
            Some(Card {
                name: text_of(&link.select("b")),
                url: site_url(&link.attr("href")?)?.to_string(),
                image: link.select("img").attr("src").map(|value| value.to_string()).unwrap_or_default(),
                episode: None,
            })
        })
        .collect())
}

pub(super) struct HarborAdapter {
    pub shows_are_down: bool,
}

impl HarborAdapter {
    fn listing(&self, path: &str) -> Result<Vec<Card>, String> {
        cards(get(path, self.shows_are_down)?)
    }

    fn detail(&self, url: &str) -> Result<Anime, String> {
        let unsupported = || "Unsupported Harbor work URL".to_owned();
        let url = site_url(url).ok_or_else(unsupported)?;
        let (kind, id) = title(&url).ok_or_else(unsupported)?;
        let document = Document::from(get(url.path(), self.shows_are_down)?);
        let name = first_text(&document, &["h1"]).ok_or_else(|| SITE.layout_changed("title", "h1"))?;
        let work = MediaWork {
            id,
            provider: ID.to_owned(),
            kind,
            title: name.clone(),
            url: url.to_string(),
            image: first_attr(&document, "img", "src").unwrap_or_default(),
            description: first_text(&document, &["p.story"]).unwrap_or_default(),
            genres: Vec::new(),
        };
        if kind == MediaKind::Movie {
            let playback_item = Some(movie_item(&work));
            return Ok(Anime { work, name, episodes: Vec::new(), seasons: Vec::new(), playback_item, related: Vec::new() });
        }
        let season = season_number(&name).unwrap_or(1);
        let episodes: Vec<Episode> = document
            .select("li a[href]")
            .iter()
            .filter_map(|link| {
                let label = clean_text(&link.text());
                let number = leading_number(label.split_once("الحلقة")?.1)?;
                Some(Episode {
                    id: format!("{}:season:{season}:episode:{number}", work.id),
                    number,
                    url: site_url(&link.attr("href")?)?.to_string(),
                    name: label,
                    season_id: None,
                    season_number: Some(season),
                    season_title: None,
                })
            })
            .collect();
        let seasons = vec![Season {
            id: format!("{}:season:{season}", work.id),
            number: season,
            title: format!("Season {season}"),
            episodes: episodes.clone(),
        }];
        Ok(Anime { work, name, episodes, seasons, playback_item: None, related: Vec::new() })
    }
}

impl ProviderAdapter for HarborAdapter {
    fn entry(&self) -> ProviderEntry {
        ProviderEntry {
            id: ID.to_owned(),
            name: SITE.name.to_owned(),
            capabilities: Capabilities {
                movies: true,
                series: true,
                anime: false,
                subtitles: false,
                servers: true,
                embeds: false,
            },
        }
    }

    fn health_check(&self) -> AdapterFuture<'_, ()> {
        Box::pin(async { self.listing("/films/").map(|_| ()) })
    }

    fn home(&self) -> AdapterFuture<'_, Home> {
        Box::pin(async {
            home_of(
                vec![("Movies", self.listing("/films/")), ("Series", self.listing("/shows/"))],
                || "Harbor home returned no titles".to_owned(),
            )
        })
    }

    fn browse_filters(&self) -> AdapterFuture<'_, BrowseFilterOptions> {
        Box::pin(async { Ok(BrowseFilterOptions { genres: Vec::new(), types: movies_and_series() }) })
    }

    fn browse(
        &self,
        _page: u32,
        _genre: Option<String>,
        catalog_type: Option<String>,
        _sort_value: Option<String>,
        _ascending: Option<bool>,
    ) -> AdapterFuture<'_, BrowseResult> {
        Box::pin(async move {
            let items = match catalog_type.as_deref() {
                None | Some("movies") => self.listing("/films/")?,
                Some("series") => self.listing("/shows/")?,
                Some(_) => return Err("Unsupported Harbor catalog type".to_owned()),
            };
            Ok(BrowseResult { items, sort_options: Vec::new(), selected_sort: None, ascending: None })
        })
    }

    fn search(&self, query: String) -> AdapterFuture<'_, Vec<Card>> {
        Box::pin(async move {
            let mut found = self.listing("/films/")?;
            found.extend(self.listing("/shows/")?);
            found.retain(|card| card.name.to_lowercase().contains(&query.to_lowercase()));
            Ok(found)
        })
    }

    fn anime(&self, url: String) -> AdapterFuture<'_, Anime> {
        Box::pin(async move { self.detail(&url) })
    }

    fn owns_image_host(&self, host: &str) -> bool {
        SITE.owns_image_host(host)
    }

    fn work(&self, url: String) -> AdapterFuture<'_, Option<MediaWork>> {
        Box::pin(async move { self.detail(&url).map(|detail| Some(detail.work)) })
    }

    fn playback_items(&self, work: MediaWork) -> AdapterFuture<'_, Option<Vec<PlaybackItem>>> {
        Box::pin(async move {
            if work.kind == MediaKind::Movie {
                return Ok(Some(vec![movie_item(&work)]));
            }
            Ok(Some(episode_items(&work.id, self.detail(&work.url)?.episodes)))
        })
    }
}
