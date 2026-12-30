/**
 * Every provider the app can open. What a provider is and can do (its name,
 * kind, addresses, abilities, players) is stated once, in
 * `provider-catalog.json`, which the Rust side reads too. Here is only what
 * needs code: how its page addresses name a work. docs/adding-a-provider.md
 * has the steps for a new one.
 *
 * Its one import is that data file, so node scripts can load this module on
 * its own. Each `identityFromUrl` mirrors the provider's Rust `work_id`.
 */

import catalog from "./provider-catalog.json" with { type: "json" };
import type { Capabilities } from "./providers";
import { t } from "./i18n.ts";

export type ProviderUrlIdentity = {
  mediaId: string;
  playbackItemId?: string;
};

/** The kinds of provider, in the order Settings lists them. */
export const PROVIDER_CATEGORIES = ["Anime", "Movies and series", "Turkish and Arabic series"] as const;

/** The app's two catalogue pages: Anime, and Movies & TV. Each has its own providers. */
export type ProviderSection = "anime" | "movies";
export const PROVIDER_SECTIONS: readonly ProviderSection[] = ["anime", "movies"];
export const SECTION_NAMES: Readonly<Record<ProviderSection, string>> = { anime: t("Anime"), movies: t("Movies & TV") };

/** One provider's entry in `provider-catalog.json`. */
export type ProviderFacts = {
  /** Kept in saved items and links, so it never changes. */
  id: string;
  name: string;
  /** Settings lists the provider under this heading. "Anime" also puts it on the Anime page. */
  category: (typeof PROVIDER_CATEGORIES)[number];
  capabilities: Capabilities;
  /** Browse `type` filter values the provider accepts. */
  catalogTypes: readonly string[];
  /**
   * A search finds everything the provider has that matches, so a longer
   * search can be answered from a shorter one. Leave it out unless that is
   * certain: sites cut their answers to a page, and Akwam even finds more
   * for "death note" than for "death n".
   */
  searchFindsAll?: boolean;
  /**
   * Where an episode's file comes from: `servers` are the ones the player
   * uses, `links` are the site's own download links (Anime3rb), and `none`
   * is for sites with only other sites' players, which give no file.
   */
  downloads: "servers" | "links" | "none";
  /** An episode's address holds its title and number the way lib/episode-url.ts reads them (Anime3rb). */
  episodeUrlNamesTitle?: boolean;
  /** Exact HTTPS hosts of the provider's title and episode pages. */
  hosts: readonly string[];
  /** Other and earlier hosts of a site that moved. Links on them become links to `hosts[0]`. */
  aliasHosts: readonly string[];
  /** Hosts the player loads streams from by itself, as the CSP's `connect-src` names them. */
  mediaHosts: readonly string[];
};

/** How a provider's page addresses name a work. */
export type ProviderAddresses = {
  /** The work (and episode, when the URL names one) a page URL points to. */
  identityFromUrl(url: URL): ProviderUrlIdentity | null;
  /** The canonical title URL for a work id, or null for a foreign id. */
  urlFromMediaId(mediaId: string): string | null;
  /** The card is an episode's, so its title has to be looked up. Leave it out when addresses can't tell. */
  isEpisode?(mediaId: string, cardName: string): boolean;
};

export type ProviderDefinition = ProviderFacts & ProviderAddresses & {
  /** Anime catalogs get anime wording and anime-only features. */
  anime: boolean;
};

const ANIME3RB_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,126}[a-z0-9])?$/i;
const WORDPRESS_SLUG = /^[a-z0-9%._~-]{1,512}$/i;

/** A post slug from a WordPress-style root path, or null for a listing. */
function postSlug(url: URL, reserved: ReadonlySet<string>): { slug: string; series: boolean } | null {
  const path = url.pathname.replace(/^\/+|\/+$/g, "");
  const series = path.match(/^series\/([^/]+)$/);
  const slug = series ? series[1] : path;
  if (!WORDPRESS_SLUG.test(slug) || slug.includes("/")) return null;
  if (!series && reserved.has(slug.toLowerCase())) return null;
  return { slug, series: Boolean(series) };
}

const anime3rb: ProviderAddresses = {
  identityFromUrl(url) {
    const title = url.pathname.match(/^\/titles\/([a-z0-9-]+)\/?$/i);
    const episode = url.pathname.match(/^\/episode\/([a-z0-9-]+)\/([0-9]+)\/?$/i);
    const slug = (title?.[1] ?? episode?.[1])?.toLowerCase();
    if (!slug) return null;
    const mediaId = "anime3rb:" + slug;
    const number = episode ? Number(episode[2]) : null;
    return {
      mediaId,
      ...(number !== null && Number.isSafeInteger(number) && number > 0
        ? { playbackItemId: mediaId + ":episode:unknown:" + number }
        : {}),
    };
  },
  urlFromMediaId(mediaId) {
    const slug = mediaId.startsWith("anime3rb:") ? mediaId.slice("anime3rb:".length) : "";
    return slug.length <= 128 && ANIME3RB_SLUG.test(slug)
      ? "https://anime3rb.com/titles/" + slug.toLowerCase()
      : null;
  },
};

/** Root paths on TopCinema that are listings, not posts. */
const TOPCINEMA_RESERVED = new Set([
  "movies", "series", "recent", "genre", "category", "page", "wp-content", "wp-json", "feed", "search", "tag", "author",
  "watch", "list",
]);

const topcinema: ProviderAddresses = {
  identityFromUrl(url) {
    const post = postSlug(url, TOPCINEMA_RESERVED);
    if (!post) return null;
    return { mediaId: post.series ? `topcinema:series:${post.slug}` : `topcinema:${post.slug}` };
  },
  urlFromMediaId(mediaId) {
    const match = mediaId.match(/^topcinema:(?:(series):)?(.+)$/);
    if (!match || !WORDPRESS_SLUG.test(match[2])) return null;
    return match[1]
      ? `https://topcineema.co/series/${match[2]}/`
      : `https://topcineema.co/${match[2]}/`;
  },
};

const akwam: ProviderAddresses = {
  // Mirrors `parse_page` in src-tauri/src/providers/akwam.rs. Movie and
  // series pages accept one optional slug; episode and watch pages accept two.
  // A watch page names its episode's id in segment three, not its watch id.
  identityFromUrl(url) {
    const title = url.pathname.match(/^\/(movie|series)\/([1-9][0-9]{0,11})(?:\/[^/]+)?\/?$/);
    if (title) return { mediaId: `akwam:${title[1]}:${title[2]}` };
    const episode = url.pathname.match(/^\/episode\/([1-9][0-9]{0,11})(?:\/[^/]+){0,2}\/?$/);
    if (episode) return { mediaId: `akwam:episode:${episode[1]}` };
    const watch = url.pathname.match(/^\/watch\/[1-9][0-9]{0,11}\/([1-9][0-9]{0,11})(?:\/[^/]+){0,2}\/?$/);
    if (watch) return { mediaId: `akwam:episode:${watch[1]}` };
    return null;
  },
  urlFromMediaId(mediaId) {
    const match = mediaId.match(/^akwam:(movie|series|episode):([1-9][0-9]{0,11})$/);
    return match
      ? `https://akwam.ss/${match[1] === "episode" ? "episode" : match[1]}/${match[2]}`
      : null;
  },
  isEpisode: (mediaId) => mediaId.startsWith("akwam:episode:"),
};

/** Root paths on ArabSeed that are listings or site pages, not posts. */
const ARABSEED_RESERVED = new Set([
  "main", "movies", "series", "recently", "trend", "orders", "myseed", "find", "search",
  "category", "genre", "release-year", "quality", "country", "selary", "page", "watch",
  "download", "feed", "tag", "author", "actor", "actors", "wp-content", "wp-admin",
  "wp-json", "videojs",
]);

/** ArabSeed ids use lower-case percent escapes, whatever case a link used. */
function lowerEscapes(value: string): string {
  return value.replace(/%[0-9a-f]{2}/gi, (escape) => escape.toLowerCase());
}

const arabseed: ProviderAddresses = {
  // Mirrors `work_url`/`work_id` in src-tauri/src/providers/arabseed.rs:
  // `/<slug>/` is a movie or episode, `/selary/<slug>/` a series.
  identityFromUrl(url) {
    if (url.search) return null;
    const path = lowerEscapes(url.pathname).replace(/^\/+|\/+$/g, "");
    const series = path.match(/^selary\/([^/]+)$/);
    const slug = series ? series[1] : path;
    if (!WORDPRESS_SLUG.test(slug) || slug.includes(".")) return null;
    if (!series && ARABSEED_RESERVED.has(slug)) return null;
    return { mediaId: series ? `arabseed:series:${slug}` : `arabseed:${slug}` };
  },
  urlFromMediaId(mediaId) {
    const match = mediaId.match(/^arabseed:(?:(series):)?([^:/]+)$/);
    if (!match || !WORDPRESS_SLUG.test(match[2]) || match[2].includes(".")) return null;
    return match[1] ? `https://myseed.tv/selary/${match[2]}/` : `https://myseed.tv/${match[2]}/`;
  },
  isEpisode: (_mediaId, cardName) => cardName.includes("الحلقة"),
};

// The letters `serie_name` accepts in src-tauri/src/providers/wyn.rs; most
// series are named in Arabic.
const WYN_SERIES_NAME = /^[A-Za-z0-9_\-\u00C0-\u024F\u0600-\u06FF\u0750-\u077F]{1,160}$/;

const wyn: ProviderAddresses = {
  // Mirrors `page`/`work_id` in src-tauri/src/providers/wyn.rs: a watch page is
  // its own video work; a series page keeps the `?name=` and `?id=` forms apart.
  identityFromUrl(url) {
    const params = [...url.searchParams];
    if (params.length !== 1) return null;
    const [key, value] = params[0];
    if (url.pathname === "/watch.php" && key === "vid") {
      return /^[A-Za-z0-9]{4,40}$/.test(value)
        ? { mediaId: `wyn:video:${value}` }
        : null;
    }
    if (url.pathname !== "/view-serie.php") return null;
    if (key === "name") {
      return WYN_SERIES_NAME.test(value)
        ? { mediaId: `wyn:series:${encodeURIComponent(value)}` }
        : null;
    }
    if (key === "id" && /^[0-9]{1,10}$/.test(value)) {
      return { mediaId: `wyn:series:id-${value}` };
    }
    return null;
  },
  urlFromMediaId(mediaId) {
    const video = mediaId.match(/^wyn:video:([A-Za-z0-9]{4,40})$/);
    if (video) return `https://wyn.ahwaktv.net/watch.php?vid=${video[1]}`;
    const id = mediaId.match(/^wyn:series:id-([0-9]{1,10})$/);
    if (id) return `https://wyn.ahwaktv.net/view-serie.php?id=${id[1]}`;
    const encoded = mediaId.match(/^wyn:series:([A-Za-z0-9_%-]+)$/);
    if (!encoded) return null;
    try {
      const name = decodeURIComponent(encoded[1]);
      return WYN_SERIES_NAME.test(name)
        ? `https://wyn.ahwaktv.net/view-serie.php?name=${encodeURIComponent(name)}`
        : null;
    } catch {
      return null;
    }
  },
  isEpisode: (mediaId) => mediaId.startsWith("wyn:video:"),
};

// Mirrors `parse_page` in src-tauri/src/providers/pressplayz.rs. The site's
// addresses end in a short code of its own, so the whole name is the id.
const PRESSPLAYZ_SLUG = /^[a-z0-9%'._~-]{1,512}$/i;

const pressplayz: ProviderAddresses = {
  identityFromUrl(url) {
    const [, kind, slug] = url.pathname.match(/^\/watch\/(movie|tv)-([^/]+)\/?$/) ?? [];
    if (!kind || !PRESSPLAYZ_SLUG.test(slug)) return null;
    const mediaId = `pressplayz:${kind}:${slug}`;
    if (!url.search) return { mediaId };
    const place = url.search.match(/^\?season=([1-9][0-9]{0,5})&episode=([1-9][0-9]{0,5})$/);
    if (kind !== "tv" || !place) return null;
    return { mediaId, playbackItemId: `${mediaId}:season:${place[1]}:episode:${place[2]}` };
  },
  urlFromMediaId(mediaId) {
    const match = mediaId.match(/^pressplayz:(movie|tv):([^:/]+)$/);
    return match && PRESSPLAYZ_SLUG.test(match[2]) ? `https://pressplayz.top/watch/${match[1]}-${match[2]}` : null;
  },
};

// The slugs `slug` accepts in src-tauri/src/providers/qesset.rs.
const QESSET_SLUG = /^[a-z0-9_%-]{1,512}$/;
const QESSET_PATHS: Readonly<Record<string, string>> = { series: "yeni-show", episode: "clarus", movie: "movies" };

const qesset: ProviderAddresses = {
  // Mirrors `page` in src-tauri/src/providers/qesset.rs. An episode URL names
  // only the episode; Rust finds its series when it is opened.
  identityFromUrl(url) {
    const [path, slug = "", ...rest] = url.pathname.replace(/^\/+|\/+$/g, "").split("/");
    const kind = Object.keys(QESSET_PATHS).find((name) => QESSET_PATHS[name] === path);
    const name = slug.toLowerCase();
    if (!kind || rest.length || url.search || !QESSET_SLUG.test(name)) return null;
    return { mediaId: `qesset:${kind}:${name}` };
  },
  urlFromMediaId(mediaId) {
    const match = mediaId.match(/^qesset:(series|movie|episode):([^:/]+)$/);
    return match && QESSET_SLUG.test(match[2])
      ? `https://qesset.net/${QESSET_PATHS[match[1]]}/${match[2]}/`
      : null;
  },
  isEpisode: (mediaId) => mediaId.startsWith("qesset:episode:"),
};

const YOUTUBE_PLAYLIST = /^[A-Za-z0-9_-]{10,64}$/;

const youtube: ProviderAddresses = {
  // Mirrors `parse_url` in src-tauri/src/providers/youtube.rs, which also
  // checks that the playlist is one of its series.
  identityFromUrl(url) {
    const params = [...url.searchParams.keys()];
    const list = url.searchParams.get("list") ?? "";
    if (!YOUTUBE_PLAYLIST.test(list)) return null;
    const mediaId = `youtube:${list}`;
    if (url.pathname === "/playlist" && params.length === 1) return { mediaId };
    const video = url.searchParams.get("v") ?? "";
    if (url.pathname !== "/watch" || params.length !== 2 || !/^[A-Za-z0-9_-]{11}$/.test(video)) return null;
    return { mediaId, playbackItemId: `${mediaId}:${video}` };
  },
  urlFromMediaId(mediaId) {
    const list = mediaId.startsWith("youtube:") ? mediaId.slice("youtube:".length) : "";
    return YOUTUBE_PLAYLIST.test(list) ? `https://www.youtube.com/playlist?list=${list}` : null;
  },
};

/** By provider id. A test fails when the catalogue names a provider that isn't here, or the reverse. */
/** Page kinds of Shahiid Anime by their id, with the site's paths for them. */
const SHAHIID_PATHS: Readonly<Record<string, string>> = {
  series: "series",
  "dubbed-series": "seriesDubbed",
  season: "seasons",
  "dubbed-season": "seasonsDubbed",
  episode: "episodes",
  "dubbed-episode": "episodesDubbed",
  movie: "anime",
};
const SHAHIID_SLUG = /^[a-z0-9_%-]{1,1024}$/;

const shahiid: ProviderAddresses = {
  // Mirrors `page` in src-tauri/src/providers/shahiid.rs. A title is a season;
  // Rust finds it when an episode or a series is opened.
  identityFromUrl(url) {
    const [path, slug = "", ...rest] = url.pathname.replace(/^\/+|\/+$/g, "").split("/");
    const kind = Object.keys(SHAHIID_PATHS).find((name) => SHAHIID_PATHS[name] === path);
    const name = slug.toLowerCase();
    if (!kind || rest.length || url.search || !SHAHIID_SLUG.test(name)) return null;
    return { mediaId: `shahiid:${kind}:${name}` };
  },
  urlFromMediaId(mediaId) {
    const match = mediaId.match(/^shahiid:([a-z-]+):([^:/]+)$/);
    const path = match && Object.keys(SHAHIID_PATHS).includes(match[1]) ? SHAHIID_PATHS[match[1]] : null;
    return match && path && SHAHIID_SLUG.test(match[2]) ? `https://shahiid-anime.net/${path}/${match[2]}/` : null;
  },
  isEpisode: (mediaId) => /^shahiid:(?:dubbed-)?(?:episode|series):/.test(mediaId),
};

export const PROVIDER_ADDRESSES: Readonly<Record<string, ProviderAddresses>> = {
  anime3rb, shahiid, topcinema, akwam, arabseed, wyn, pressplayz, qesset, youtube,
};

/**
 * Providers the app had once. Saved items from them still load and can be
 * removed; opening one says why it cannot play instead of failing.
 */
const RETIRED_PROVIDERS: Readonly<Record<string, { name: string; hosts: readonly string[]; section: ProviderSection }>> = {
  // The site was shut down by its host (December 2026).
  cno: { name: "CNo", hosts: ["cno.to"], section: "movies" },
};

const retiredProvider = (id: string | null | undefined) => {
  const key = id?.trim().toLowerCase() ?? "";
  return Object.prototype.hasOwnProperty.call(RETIRED_PROVIDERS, key) ? RETIRED_PROVIDERS[key] : undefined;
};

/** Why a saved item cannot open, when its provider (by id, or by its page's host) is gone. */
export function retiredProviderNotice(providerId?: string | null, url?: string | null): string | null {
  let retired = retiredProvider(providerId);
  if (!retired && url) {
    let host = "";
    try {
      host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
    } catch {
      return null;
    }
    retired = Object.values(RETIRED_PROVIDERS)
      .find(({ hosts }) => hosts.some((base) => host === base || host.endsWith("." + base)));
  }
  return retired ? t("{name} is no longer available: the site was shut down, so this title can't be opened.", { name: retired.name }) : null;
}

/** A provider's facts and its addresses, together. */
export const defineProvider = (facts: ProviderFacts, addresses: ProviderAddresses): ProviderDefinition =>
  ({ ...facts, ...addresses, anime: facts.capabilities.anime });

export const PROVIDER_DEFINITIONS: readonly ProviderDefinition[] = (catalog.providers as readonly ProviderFacts[])
  .map((facts) => defineProvider(facts, PROVIDER_ADDRESSES[facts.id]));

/** Everything this build knows of a provider, also one that is switched off in this run. */
export function knownProvider(id: string | null | undefined): ProviderDefinition | undefined {
  return PROVIDER_DEFINITIONS.find((definition) => definition.id === id);
}

/**
 * The page a provider's titles belong to. Saved items without a provider, or
 * with one this build does not know, are from when the app had only anime.
 */
export function providerSection(id: string | null | undefined): ProviderSection {
  const retired = retiredProvider(id);
  if (retired) return retired.section;
  const category = knownProvider(id)?.category;
  return category === undefined || category === "Anime" ? "anime" : "movies";
}

/** The section's providers that are switched on in this run, in the order of the list above. */
export function sectionProviders(section: ProviderSection): ProviderDefinition[] {
  return PROVIDER_DEFINITIONS.filter(({ id }) => providerSection(id) === section && isProviderRegistered(id));
}

let registeredProviderIds: ReadonlySet<string> | null = null;
const registryListeners = new Set<() => void>();

/**
 * The backend registry is authoritative when it has been loaded in this run.
 * App start-up sets it once; screens read it through the subscribe/snapshot pair.
 */
export function setRegisteredProviderIds(ids: readonly string[] | null): void {
  registeredProviderIds = ids === null ? null : new Set(ids);
  for (const listener of [...registryListeners]) listener();
}

/** For `useSyncExternalStore`: called when the enabled provider set changes. */
export function subscribeRegisteredProviders(listener: () => void): () => void {
  registryListeners.add(listener);
  return () => { registryListeners.delete(listener); };
}

/** The enabled provider ids, or null while this build's own list stands in. */
export function registeredProvidersSnapshot(): ReadonlySet<string> | null {
  return registeredProviderIds;
}

export function isProviderRegistered(id: string): boolean {
  return registeredProviderIds === null
    ? knownProvider(id) !== undefined
    : registeredProviderIds.has(id);
}

export function providerDefinition(id: string | null | undefined): ProviderDefinition | undefined {
  if (!id || (registeredProviderIds !== null && !registeredProviderIds.has(id))) return undefined;
  return knownProvider(id);
}

/**
 * A provider's name for display: the registry's (the backend's) when given,
 * then this build's definition, then the bare id for a provider this build
 * does not know.
 */
export function providerDisplayName(
  id: string,
  registered: readonly { id: string; name: string }[] = [],
): string {
  return registered.find((entry) => entry.id === id)?.name ?? providerDefinition(id)?.name ?? id;
}

const CURRENT_HOSTS: ReadonlyMap<string, string> = new Map(
  PROVIDER_DEFINITIONS.flatMap(({ hosts, aliasHosts }) => aliasHosts.map((alias) => [alias, hosts[0]] as const)),
);

/**
 * A page or poster link with its site's current host, or the value unchanged.
 * Saved items keep the host their site had that day, while providers return
 * the current one, so links are compared and stored in this form.
 */
export function currentProviderUrl(value: string): string {
  const host = value.match(/^https:\/\/([^/?#]+)/i)?.[1];
  const current = host && CURRENT_HOSTS.get(host.toLowerCase());
  return current ? "https://" + current + value.slice("https://".length + host.length) : value;
}

/** The provider whose page a plain HTTPS URL is, with the work it names. */
export function providerIdentityFromUrl(
  url: URL,
): (ProviderUrlIdentity & { providerId: string }) | null {
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const hostname = url.hostname.toLowerCase();
  const host = CURRENT_HOSTS.get(hostname) ?? hostname;
  for (const definition of PROVIDER_DEFINITIONS) {
    if (!definition.hosts.includes(host)) continue;
    const identity = definition.identityFromUrl(url);
    if (identity) return { providerId: definition.id, ...identity };
  }
  return null;
}

/** Every Browse `type` value some provider accepts. */
export const CATALOG_TYPES: ReadonlySet<string> = new Set(
  PROVIDER_DEFINITIONS.flatMap((definition) => definition.catalogTypes),
);
