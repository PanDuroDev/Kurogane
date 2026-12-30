import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { SelectOverlay, type Selection } from "../../ui/Selection";
import { ContextMenu, contextMenuPoint, type ContextMenuPoint } from "../../ui/ContextMenu";
import EpisodeDownloadMenu, { useDownloadItems } from "./EpisodeDownloadMenu";
import { EmptyState } from "../../ui/EmptyState";
import { notify } from "../../lib/toasts";
import { Icon } from "../../ui/Icon";
import { Poster } from "../../ui/Poster";
import { ShelfArrows, useShelfScroller } from "../../ui/Shelf";
import { Img } from "../Img";
import { anime, animeMetadata, type Card, type Progress } from "../../lib/api";
import { getPreference } from "../../lib/preferences";
import { filterFromRememberedVerdicts, filterLabeledAdultItems } from "../../lib/content-visibility";
import { canonicalAnimeUrlFromEpisode } from "../../lib/continue-watching";
import { animeUrlForEpisode } from "../../lib/episode-url";
import { knownProvider, retiredProviderNotice } from "../../lib/provider-definitions";
import { DEFAULT_PROVIDER_ID } from "../../lib/provider-selection";
import { animeSlugFromUrl } from "../../lib/routes";
import { usePersonalLibrary } from "../../lib/use-personal-library";
import type { PersonalLibraryAnime } from "../../lib/use-personal-library";
import FavoriteButton from "./FavoriteButton";
import { isOpenableProvider, mediaIdentityFromUrl, mediaIdentityKey, providerIdFromUrl } from "../../lib/media-identity";
import { useRegisteredProviders } from "../../lib/use-registered-providers";
import { said, t } from "../../lib/i18n";

function SkeletonCards({ count }: { count: number }) {
  return Array.from({ length: count }, (_, index) => (
    <div className="card-skeleton" aria-hidden="true" key={index}>
      <span className="skeleton-poster" />
      <span className="skeleton-line" />
    </div>
  ));
}

export function CardSkeletonGrid({ count }: { count: number }) {
  return (
    <div className="grid skeleton-grid" aria-hidden="true">
      <SkeletonCards count={count} />
    </div>
  );
}

export function HomeSkeleton() {
  return (
    <div className="home-skeleton" role="status" aria-label={t("Loading home page")}>
      {[0, 1, 2].map((row) => (
        <section className="rail" key={row} aria-hidden="true">
          <div className="section-head"><span className="skeleton-heading" /></div>
          <div className="skeleton-row"><SkeletonCards count={7} /></div>
        </section>
      ))}
    </div>
  );
}

export function cardNeedsWorkResolution(item: Card): boolean {
  const identity = mediaIdentityFromUrl(item.url);
  const provider = knownProvider(identity.providerId);
  if (!provider || provider.episodeUrlNamesTitle) return false;
  return item.episode !== undefined && item.episode !== null
    || provider.isEpisode?.(identity.mediaId, item.name) === true;
}

/** The URL identity before resolving an episode to the work it belongs to. */
function animeIdentityForCard(item: Card): PersonalLibraryAnime | null {
  if (item.providerId && item.mediaId) {
    return {
      url: item.url,
      name: item.name,
      image: item.image,
      providerId: item.providerId,
      mediaId: item.mediaId,
      canonicalWorkId: item.canonicalWorkId,
    };
  }
  const url = animeSlugFromUrl(item.url) ? item.url : canonicalAnimeUrlFromEpisode(item.url);
  if (url) return { url, name: item.name, image: item.image };
  const providerId = providerIdFromUrl(item.url);
  if (!providerId || knownProvider(providerId)?.episodeUrlNamesTitle) return null;
  const identity = mediaIdentityFromUrl(item.url);
  return {
    url: item.url,
    name: item.name,
    image: item.image,
    providerId: identity.providerId,
    mediaId: identity.mediaId,
  };
}

/** Never save an episode card under its episode-page identity. */
export function watchlistAnimeForCard(item: Card): PersonalLibraryAnime | null {
  return cardNeedsWorkResolution(item) ? null : animeIdentityForCard(item);
}

export async function resolveAnimeForCard(item: Card): Promise<PersonalLibraryAnime | null> {
  if (!cardNeedsWorkResolution(item)) return animeIdentityForCard(item);
  const identity = mediaIdentityFromUrl(item.url);
  const providerId = item.providerId ?? identity.providerId;
  if (!providerId || providerId === "legacy") return null;
  const detail = await anime(item.url, providerId);
  const canonicalIdentity = mediaIdentityFromUrl(detail.url);
  return {
    url: detail.url,
    name: detail.name || item.name,
    image: detail.image || item.image,
    providerId: detail.provider || canonicalIdentity.providerId || providerId,
    mediaId: detail.id || canonicalIdentity.mediaId,
  };
}

/** The title a Continue watching card belongs to: the card itself is an episode. */
function watchedTitleForCard(item: Card, seen: Progress | undefined): PersonalLibraryAnime | null {
  const anime = animeIdentityForCard(item);
  const url = canonicalAnimeUrlFromEpisode(item.url) ?? seen?.mediaUrl;
  return anime && url ? { ...anime, url } : null;
}

function maturityLookupForCard(item: Card): { url: string; name: string; provider: string } | null {
  const anime = animeIdentityForCard(item);
  if (!anime) return null;
  return {
    url: anime.url,
    name: anime.name || item.name,
    provider: item.providerId ?? anime.providerId ?? providerIdFromUrl(anime.url) ?? DEFAULT_PROVIDER_ID,
  };
}

function maturityKeyForCard(item: Card): string | null {
  const target = maturityLookupForCard(item);
  return target ? target.provider + ":" + target.url : null;
}

/**
 * Resolve visibility before rendering cards so adult titles never flash.
 * With `early`, a list whose cards are mostly known shows those at once, and
 * the few that are new join when their answers arrive. With `"any"` one known
 * card is enough: a list that grows must not blank while its new cards are checked.
 */
export function useVisibleCatalogItems(items: Card[], early: boolean | "any" = false): Card[] | null {
  const hideAdultContent = getPreference("hideAdultContent");
  const key = JSON.stringify(items);
  const stableItems = useMemo(() => items.map((item) => ({ ...item })), [key]);
  const [resolved, setResolved] = useState<{
    key: string;
    hideAdultContent: boolean;
    items: Card[];
  } | null>(null);

  useEffect(() => {
    if (!hideAdultContent || stableItems.length === 0) {
      setResolved({ key, hideAdultContent, items: stableItems });
      return;
    }

    let cancelled = false;
    setResolved(null);
    void filterLabeledAdultItems(stableItems, async (item) => {
      const target = maturityLookupForCard(item);
      return target ? animeMetadata(target.url, target.name, target.provider) : null;
    }, 4, maturityKeyForCard).then((visible) => {
      if (!cancelled) setResolved({ key, hideAdultContent, items: visible });
    }).catch(() => {
      // A failed metadata service is unclassified, so retain the catalogue.
      if (!cancelled) setResolved({ key, hideAdultContent, items: stableItems });
    });

    return () => { cancelled = true; };
  }, [hideAdultContent, stableItems, key]);

  if (!hideAdultContent || stableItems.length === 0) return stableItems;
  if (resolved?.key === key && resolved.hideAdultContent) return resolved.items;
  // Cards seen before show at once from remembered verdicts.
  if (early === "any") {
    const known = filterFromRememberedVerdicts(stableItems, maturityKeyForCard, 0);
    return known?.length ? known : filterFromRememberedVerdicts(stableItems, maturityKeyForCard);
  }
  return filterFromRememberedVerdicts(stableItems, maturityKeyForCard, early ? 0.5 : 1);
}

/** The card menu: Favorites, Watchlist and an episode's download, in the app's shared context menu. */
function CardContextMenu({
  item,
  anime,
  isWatching = false,
  x,
  y,
  onRemove,
  onClose,
}: {
  item: Card;
  anime: PersonalLibraryAnime;
  /** A Continue watching card: it opens an episode or a movie, and `anime` is its title. */
  isWatching?: boolean;
  x: number;
  y: number;
  /** Takes the card off Continue watching. */
  onRemove?: () => void;
  onClose: () => void;
}) {
  const library = usePersonalLibrary();
  const favorite = library.has("favorites", anime);
  const watchlisted = library.has("watchlist", anime);
  const [choosing, setChoosing] = useState(false);
  const downloadItems = useDownloadItems(item.url, () => setChoosing(true));
  // Every other card opens its title's page, not a video.
  const opensVideo = isWatching || cardNeedsWorkResolution(item) || item.url.includes("/episode/");
  if (choosing) {
    // Elsewhere an episode's title is found from its address; Akwam answers the address itself.
    const titleUrl = isWatching ? anime.url
      : knownProvider(providerIdFromUrl(item.url))?.episodeUrlNamesTitle ? animeUrlForEpisode(item.url) : item.url;
    const title = item.episode ? t("{name} · Episode {episode}", { name: item.name, episode: item.episode }) : item.name;
    return <EpisodeDownloadMenu url={item.url} titleUrl={titleUrl} title={title} x={x} y={y} onClose={onClose} />;
  }
  return (
    <ContextMenu
      x={x}
      y={y}
      label={t("Actions for {name}", { name: anime.name })}
      title={anime.name}
      onClose={onClose}
      items={[
        {
          label: favorite ? t("Remove from Favorites") : t("Add to Favorites"),
          icon: "heart",
          onSelect: () => (favorite ? library.remove("favorites", anime) : library.add("favorites", anime)),
        },
        {
          label: watchlisted ? t("Remove from Watchlist") : t("Add to Watchlist"),
          icon: watchlisted ? "check" : "plus",
          onSelect: () => (watchlisted ? library.remove("watchlist", anime) : library.add("watchlist", anime)),
        },
        ...(opensVideo ? downloadItems : []),
        ...(onRemove ? [{ label: t("Remove from Continue watching"), icon: "delete" as const, destructive: true, onSelect: onRemove }] : []),
      ]}
    />
  );
}

/**
 * One anime: its poster, the button that saves it to the Watchlist, its heart,
 * and the menu a right click or a long press opens. `shelf` is the size used
 * in a sideways row.
 */
function AnimeCard({ item, open, library, shelf = false, watched, onRemove, children }: {
  item: Card;
  open: () => void;
  library: ReturnType<typeof usePersonalLibrary>;
  shelf?: boolean;
  /** Where it was left, for a Continue watching card. */
  watched?: { progress?: Progress };
  onRemove?: () => void;
  children?: ReactNode;
}) {
  const [menu, setMenu] = useState<ContextMenuPoint | null>(null);
  const [resolvedAnime, setResolvedAnime] = useState<PersonalLibraryAnime | null>(null);
  const [resolvingAnime, setResolvingAnime] = useState(false);
  const closeMenu = useCallback(() => setMenu(null), []);
  // An episode card opens its own page at once; the title page finds the series.
  // Only saving (the Watchlist button and the menu) asks the provider which
  // title the episode belongs to, so nothing is saved under an episode's identity.
  const basicAnime = watched ? null : watchlistAnimeForCard(item);
  const savedAnime = resolvedAnime ?? basicAnime;
  const basicMenuAnime = watched ? watchedTitleForCard(item, watched.progress) : basicAnime;
  const menuAnime = resolvedAnime ?? basicMenuAnime;
  const needsResolution = cardNeedsWorkResolution(item);
  const inWatchlist = savedAnime ? library.has("watchlist", savedAnime) : false;
  const seen = watched?.progress;
  const percent = seen?.duration ? Math.min(100, (seen.time / seen.duration) * 100) : 0;
  const kind = shelf ? "rail" : "catalog";

  const lookupFailed = () => notify({
    id: "series-lookup",
    title: t("Couldn't find this episode's series"),
    text: t("Nothing was saved. Check your connection and try again."),
  });

  const resolveMenuAnime = async (): Promise<PersonalLibraryAnime | null> => {
    if (menuAnime) return menuAnime;
    if (!needsResolution || resolvingAnime) return null;
    setResolvingAnime(true);
    try {
      const resolved = await resolveAnimeForCard(item);
      if (resolved) setResolvedAnime(resolved);
      else lookupFailed();
      return resolved;
    } catch {
      // A failed provider lookup must not create a second, episode-only library title.
      lookupFailed();
      return null;
    } finally {
      setResolvingAnime(false);
    }
  };

  const toggleWatchlist = async () => {
    const target = savedAnime ?? await resolveMenuAnime();
    if (!target) return;
    if (library.has("watchlist", target)) library.remove("watchlist", target);
    else library.add("watchlist", target);
  };
  return (
    <div className={shelf ? "rail-item" : "catalog-card"} aria-busy={resolvingAnime || undefined}>
      <button
        onContextMenu={(event) => {
          if (!menuAnime && !needsResolution) return;
          event.preventDefault();
          const point = contextMenuPoint(event);
          if (menuAnime) setMenu(point);
          else void resolveMenuAnime().then((resolved) => { if (resolved) setMenu(point); });
        }}
        className={shelf ? "rail-card" : "card"}
        type="button"
        disabled={!isOpenableProvider(item.providerId ?? mediaIdentityFromUrl(item.url).providerId)}
        title={retiredProviderNotice(item.providerId, item.url) ?? undefined}
        onClick={() => { closeMenu(); open(); }}
      >
        <Poster art={<Img src={item.image} />} badge={item.episode ? t("EP {episode}", { episode: item.episode }) : null} name={item.name} percent={percent} />
      </button>
      {!watched && (savedAnime || needsResolution) && (
        <button
          className={`${kind}-watchlist${resolvingAnime ? " is-busy" : ""}`}
          type="button"
          aria-label={resolvingAnime ? t("Finding the series") : inWatchlist ? t("Remove from Watchlist") : t("Add to Watchlist")}
          aria-pressed={inWatchlist}
          disabled={resolvingAnime}
          title={resolvingAnime ? t("Finding the series for {name}", { name: item.name })
            : inWatchlist ? t("Remove {name} from Watchlist", { name: item.name }) : t("Add {name} to Watchlist", { name: item.name })}
          onClick={() => { void toggleWatchlist(); }}
        >
          <Icon name={resolvingAnime ? "refresh" : inWatchlist ? "check" : "plus"} size={16} />
        </button>
      )}
      {!item.episode && !needsResolution && savedAnime && (
        <FavoriteButton anime={savedAnime} className={shelf ? "rail-favorite" : "card-favorite"} />
      )}
      {menuAnime && menu && (
        <CardContextMenu item={item} anime={menuAnime} isWatching={Boolean(watched)} x={menu.x} y={menu.y} onRemove={onRemove} onClose={closeMenu} />
      )}
      {onRemove && (
        <button
          className="rail-remove"
          type="button"
          aria-label={t("Remove {name} from Continue watching", { name: item.name })}
          title={t("Remove from Continue watching")}
          onClick={onRemove}
        >
          <Icon name="delete" size={18} />
        </button>
      )}
      {children}
    </div>
  );
}

export function CardGrid({
  items,
  open,
  footer,
  selection,
  early,
}: {
  items: Card[];
  open: (url: string) => void;
  /** Extra content under a card, such as the providers a search result is on. */
  footer?: (item: Card) => ReactNode;
  /** While choosing, a card is chosen instead of opened; its key is its URL. */
  selection?: Selection;
  /** See `useVisibleCatalogItems`. */
  early?: boolean | "any";
}) {
  const library = usePersonalLibrary();
  // Cards of a provider the registry disables stop opening once start-up has read it.
  useRegisteredProviders();
  const visibleItems = useVisibleCatalogItems(items, early);

  if (visibleItems === null) {
    return (
      <div className="grid skeleton-grid" role="status" aria-busy="true" aria-label={t("Checking content visibility")}>
        <SkeletonCards count={Math.min(Math.max(items.length, 3), 10)} />
      </div>
    );
  }
  if (visibleItems.length === 0) {
    return (
      <EmptyState compact title={t("No titles to show")}>
        {t("All available titles are hidden by your content visibility settings.")}
      </EmptyState>
    );
  }

  return (
    <div className={`grid${selection?.active ? " is-selecting" : ""}`}>
      {visibleItems.map((item) => {
        const card = (
          <AnimeCard key={mediaIdentityKey(item, item.url)} item={item} library={library} open={() => open(item.url)}>
            {footer?.(item)}
          </AnimeCard>
        );
        if (!selection) return card;
        return (
          <div key={mediaIdentityKey(item, item.url)} className={`card-select${selection.isSelected(item.url) ? " is-selected" : ""}`}>
            {card}
            <SelectOverlay selection={selection} itemKey={item.url} label={item.name} />
          </div>
        );
      })}
    </div>
  );
}

/** Horizontal shelf with arrow buttons and a hidden scrollbar. Drawn again only when what it is given changes. */
export const Rail = memo(function Rail({
  title,
  items,
  open,
  progress,
  onRemove,
  onSeeAll,
  wide = false,
}: {
  title: string;
  /** Wide pictures with the title under them. */
  wide?: boolean;
  items: Card[];
  open: (item: Card) => void;
  /** Given for Continue watching: where each card was left. */
  progress?: Map<string, Progress>;
  onRemove?: (item: Card) => void;
  /** Opens the full list behind this shelf (for example a Browse genre). */
  onSeeAll?: () => void;
}) {
  const library = usePersonalLibrary();
  useRegisteredProviders();
  const visibleItems = useVisibleCatalogItems(items, true);
  const { scroller, edges, page } = useShelfScroller(visibleItems);
  // A provider names its own shelves.
  const shown = said(title);

  if (visibleItems === null) {
    return (
      <section className="rail" aria-busy="true">
        <div className="section-head rail-head"><h2 dir="auto">{shown}</h2></div>
        <div className="skeleton-row" aria-hidden="true">
          <SkeletonCards count={Math.min(Math.max(items.length, 3), 7)} />
        </div>
      </section>
    );
  }
  if (visibleItems.length === 0) return null;

  return (
    <section className={wide ? "rail is-wide" : "rail"}>
      <div className="section-head rail-head">
        <h2 dir="auto" title={shown}>{shown}</h2>
        {onSeeAll && (
          <button className="rail-see-all" type="button" onClick={onSeeAll} aria-label={t("See all {title}", { title: shown })}>
            {t("See all")}
          </button>
        )}
        <ShelfArrows title={shown} edges={edges} page={page} always />
      </div>
      <div className="rail-wrap">
        <div className="rail-scroll" {...scroller}>
          {visibleItems.map((item) => (
            <AnimeCard
              key={item.url}
              shelf
              item={item}
              library={library}
              watched={progress && { progress: progress.get(item.url) }}
              open={() => open(item)}
              onRemove={onRemove && (() => onRemove(item))}
            />
          ))}
        </div>
      </div>
    </section>
  );
});
