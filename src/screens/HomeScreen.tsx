import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { anime as fetchAnime, browse, browseFilters, home as fetchHome, keptAnswers, readProgress, removeProgress } from "../lib/api";
import type { BrowseFilterOptions, BrowseResult, BrowseSelection, Card, Home, Progress } from "../lib/api";
import {
  discoverPlans,
  genreValueForLabel,
  shelfItems,
  spotlightPicks,
  type DiscoverPlan,
  type DiscoverSection,
} from "../lib/home-sections";
import { usePersonalLibrary } from "../lib/use-personal-library";
import { HomeSpotlight } from "../components/anime/HomeSpotlight";
import { createLatestRequest, type RequestState } from "../lib/request-lifecycle";
import {
  latestContinueWatchingProgress,
  progressEntriesForAnime,
} from "../lib/continue-watching";
import { animeUrlForEpisode as animeUrlFor, episodeNamesTitle, episodeNumber } from "../lib/episode-url";
import { HomeSkeleton, Rail } from "../components/anime/Catalog";
import ProviderPicker from "../components/anime/ProviderPicker";
import { providerSection, SECTION_NAMES, type ProviderSection } from "../lib/provider-definitions";
import { DEFAULT_PROVIDER_ID } from "../lib/provider-selection";
import { useSectionProvider } from "../lib/use-registered-providers";
import { Button } from "../ui/Button";
import { ErrorState } from "../ui/EmptyState";
import { Notice } from "../ui/Notice";
import { said, t } from "../lib/i18n";

const NO_FILTERS: BrowseSelection = { genre: null, catalogType: null };
/** Shelves load a few at a time so Home never floods the provider. */
const DISCOVER_CONCURRENCY = 3;

type BecauseYouWatched = { title: string; items: Card[]; seeAll: BrowseSelection };

/** A catalogue page: Anime, or Movies & TV, each with its own providers. */
export default function HomeScreen({ section = "anime", ...actions }: {
  section?: ProviderSection;
} & CatalogueActions) {
  const provider = useSectionProvider(section);
  return (
    <div className="home-page">
      <header className="catalog-page-heading">
        <h1>{SECTION_NAMES[section]}</h1>
      </header>
      <ProviderPicker section={section} provider={provider} />
      {/* Another provider is another catalogue: nothing of the last one stays. */}
      <Shelves key={provider} section={section} provider={provider} {...actions} />
    </div>
  );
}

type CatalogueActions = {
  open: (url: string) => void;
  resume: (url: string, play: number) => void;
  /** Opens Browse with a genre or type, for a shelf's "See all". */
  browseTo?: (selection: BrowseSelection, provider: string) => void;
};

/** One of the provider's own shelves, with its "See all". */
const DiscoverShelf = memo(function DiscoverShelf({ entry, provider, open, browseTo }: {
  entry: DiscoverSection;
  provider: string;
  open: (item: Card) => void;
  browseTo?: CatalogueActions["browseTo"];
}) {
  const seeAll = useCallback(() => browseTo?.(entry.seeAll as BrowseSelection, provider), [browseTo, entry.seeAll, provider]);
  return <Rail title={entry.title} items={entry.items} open={open} onSeeAll={entry.seeAll && browseTo ? seeAll : undefined} />;
});

function Shelves({ section, provider, open, resume, browseTo }: {
  section: ProviderSection;
  provider: string;
} & CatalogueActions) {
  const [filters, setFilters] = useState<BrowseFilterOptions | null>(null);
  const [discover, setDiscover] = useState<DiscoverSection[]>([]);
  // The spotlight waits for the top-rated titles, so it never changes its mind on screen.
  const [spotlightReady, setSpotlightReady] = useState(false);
  const spotlightItems = useRef<Card[] | null>(null);
  const [because, setBecause] = useState<BecauseYouWatched | null>(null);
  const library = usePersonalLibrary();
  const requests = useRef(createLatestRequest<Home>());
  const [state, setState] = useState<RequestState<Home>>({ status: "loading" });
  // Last time's Home stands in until the provider answers, and stays if it doesn't.
  const [kept, setKept] = useState<Home | null>(null);
  const [history, setHistory] = useState<Progress[]>(() => readProgress());
  const seen = useMemo(() => new Map(history.map((item) => [item.url, item])), [history]);
  const removeFromHistory = (item: Card) => {
    // A grouped anime card represents every saved episode for that anime.
    // Remove all of them together so an older episode cannot reappear as a fallback.
    const removed = progressEntriesForAnime(history, item.url);
    const urlsToRemove = new Set(removed.map((entry) => entry.url));
    if (!urlsToRemove.size) urlsToRemove.add(item.url);
    removeProgress([...urlsToRemove]);
    setHistory((current) => current.filter((entry) => !urlsToRemove.has(entry.url)));
  };
  const watching = useMemo<Card[]>(
    () =>
      latestContinueWatchingProgress(history).filter((item) => providerSection(item.providerId) === section).map((item) => ({
        name: item.anime,
        url: item.url,
        image: item.image,
        episode: episodeNumber(item.url),
        providerId: item.providerId,
        mediaId: item.mediaId,
        canonicalWorkId: item.canonicalWorkId,
        playbackItemId: item.playbackItemId,
      })),
    [history, section]
  );
  const load = useCallback(async () => {
    const [last] = await keptAnswers([{ kind: "home" }], provider);
    setKept(last as Home | null);
    return fetchHome(provider);
  }, [provider]);
  const publish = useCallback((next: RequestState<Home>) => setState(next), []);
  const retry = useCallback(() => {
    void requests.current.run(load, publish);
  }, [load, publish]);

  useEffect(() => {
    void requests.current.run(load, publish);
    return () => requests.current.cancel();
  }, [load, publish]);

  // Discovery shelves: the provider's own catalogue sorted and filtered, so
  // every card is playable. Each shelf appears as soon as it loads; one that
  // fails is simply left out.
  useEffect(() => {
    let live = true;
    // Last time's shelf stays until the new one arrives, or for good if that fails.
    const shelves = new Map<string, DiscoverSection>();
    const add = (plan: DiscoverPlan, result: BrowseResult | null) => {
      const items = shelfItems(result?.items ?? []);
      if (items.length) shelves.set(plan.key, { ...plan, items });
      if (plan.key !== "top-rated") return;
      // Chosen once, so a refresh never swaps the title being looked at.
      if (items.length) spotlightItems.current ??= items;
      setSpotlightReady(true);
    };
    const show = (plans: readonly DiscoverPlan[]) =>
      setDiscover(plans.flatMap((plan) => shelves.get(plan.key) ?? []));
    void (async () => {
      const [lastFilters, lastPage] = await keptAnswers([{ kind: "browseFilters" }, { kind: "browse", filters: NO_FILTERS }], provider);
      if (!live) return;
      if (lastFilters && lastPage) {
        const plans = discoverPlans(lastFilters as BrowseFilterOptions, (lastPage as BrowseResult).sortOptions, section);
        const answers = await keptAnswers(plans.map(({ filters, sortValue, ascending }) => ({ kind: "browse", filters, sortValue, ascending })), provider);
        if (!live) return;
        setFilters(lastFilters as BrowseFilterOptions);
        plans.forEach((plan, index) => { if (answers[index]) add(plan, answers[index] as BrowseResult); });
        show(plans);
        if (plans[0]?.key !== "top-rated") setSpotlightReady(true);
      }
      const [filterResult, firstPage] = await Promise.allSettled([browseFilters(provider), browse(1, NO_FILTERS, null, null, provider)]);
      // Without an answer, last time's genres still name the shelves.
      const options = (filterResult.status === "fulfilled" ? filterResult.value : lastFilters as BrowseFilterOptions) ?? null;
      const page = firstPage.status === "fulfilled" ? firstPage.value : lastPage as BrowseResult | null;
      if (!live) return;
      // The same genres again would only build "Because you watched" a second time.
      setFilters((current) => (JSON.stringify(current) === JSON.stringify(options) ? current : options));
      const plans = discoverPlans(options, page?.sortOptions, section);
      if (plans[0]?.key !== "top-rated") setSpotlightReady(true);
      let next = 0;
      const worker = async () => {
        while (live && next < plans.length) {
          const plan = plans[next++];
          let result: BrowseResult | null = null;
          try {
            result = await browse(1, plan.filters, plan.sortValue, plan.ascending, provider);
          } catch {
            // Left out, or last time's shelf stays.
          }
          if (!live) return;
          add(plan, result);
          show(plans);
        }
      };
      await Promise.all(Array.from({ length: DISCOVER_CONCURRENCY }, worker));
    })();
    return () => { live = false; };
  }, [provider, section]);

  // "Because you watched": more from the main genre of the latest title.
  const lastWatched = watching[0];
  // Only from the provider on this page: its genres are the ones the shelf is looked up by.
  const lastWatchedAnimeUrl = lastWatched && episodeNamesTitle(lastWatched) && (lastWatched.providerId || DEFAULT_PROVIDER_ID) === provider
    ? animeUrlFor(lastWatched.url)
    : null;
  useEffect(() => {
    setBecause(null);
    if (!lastWatchedAnimeUrl || !filters) return;
    let live = true;
    void (async () => {
      try {
        const details = await fetchAnime(lastWatchedAnimeUrl);
        const genre = (details?.genres ?? []).map((label) => genreValueForLabel(filters, label)).find(Boolean);
        if (!genre) return;
        const result = await browse(1, { genre, catalogType: null }, null, null, provider);
        const items = shelfItems(result?.items ?? [], details.url || lastWatchedAnimeUrl);
        if (live && items.length) {
          setBecause({
            title: t("Because you watched {name}", { name: details.name || lastWatched?.name || t("this") }),
            items,
            seeAll: { genre, catalogType: null },
          });
        }
      } catch {
        // Optional personalisation; Home works without it.
      }
    })();
    return () => { live = false; };
  }, [lastWatchedAnimeUrl, filters, lastWatched?.name, provider]);

  const libraryShelf = useCallback((list: "watchlist" | "favorites"): Card[] =>
    library.entries
      .filter((entry) => entry.lists.includes(list) && providerSection(entry.providerId) === section)
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, 20)
      .map((entry) => ({
        name: entry.name,
        url: entry.url,
        image: entry.image,
        providerId: entry.providerId,
        mediaId: entry.mediaId,
        canonicalWorkId: entry.canonicalWorkId,
      })), [library.entries, section]);
  const watchlist = useMemo(() => libraryShelf("watchlist"), [libraryShelf]);
  const favorites = useMemo(() => libraryShelf("favorites"), [libraryShelf]);
  // The same functions each time: shelves arrive one by one, and one that
  // arrives must not draw every other shelf again.
  const openCard = useCallback((item: Card) => open(item.url), [open]);

  const discovered = (key: string) => discover.find((entry) => entry.key === key);
  const shown = state.status === "success" ? state.data : kept;
  const recentlyAdded = shown?.rails.find((rail) => rail.title === "Recently added")?.items ?? [];
  const newest = section === "anime" ? recentlyAdded : shown?.rails[0]?.items ?? [];
  if (spotlightReady && newest.length) spotlightItems.current ??= newest;
  const spotlight = spotlightReady ? spotlightPicks(spotlightItems.current ?? []) : [];
  const shelf = (entry: DiscoverSection | undefined) => entry && (
    <DiscoverShelf key={entry.key} entry={entry} provider={provider} open={openCard} browseTo={browseTo} />
  );
  const remoteRail = (title: string) => {
    const rail = shown?.rails.find((entry) => entry.title === title);
    return rail ? <Rail key={rail.title} title={rail.title} items={rail.items} open={openCard} /> : null;
  };
  const otherRemoteRails = shown?.rails.filter(
    (rail) => rail.title !== "Latest episodes" && rail.title !== "Recently added",
  ) ?? [];

  return (
    <>
      {spotlight.length > 0
        ? <HomeSpotlight items={spotlight} onOpen={(item) => open(item.url)} />
        : !spotlightReady && state.status !== "error" && <div className="home-spotlight is-loading" aria-hidden="true" />}
      {/* Local Continue watching stays independent from remote catalog request state. */}
      {watching.length > 0 && (
        <Rail
          title={t("Continue watching")}
          wide
          items={watching}
          progress={seen}
          open={(item) => {
            if (episodeNamesTitle(item)) {
              resume(animeUrlFor(item.url), episodeNumber(item.url));
              return;
            }
            // Other providers' episode URLs carry no Anime3rb-style episode
            // number, so their card opens the title, where the next episode
            // is marked.
            const mediaUrl = seen.get(item.url)?.mediaUrl;
            open(mediaUrl || item.url);
          }}
          onRemove={removeFromHistory}
        />
      )}
      {state.status === "loading" && !shown ? <HomeSkeleton /> : (
        <>
          {/* What's new first, then the person's own shelves, then the catalogue from fresh to broad.
              Their own shelves don't need the provider, so they stay when it fails. */}
          {state.status === "error" && !shown && <ErrorState message={state.message} onRetry={retry} />}
          {state.status === "error" && shown && (
            <Notice title={t("{value} could not be refreshed", { value: SECTION_NAMES[section] })} action={<Button variant="pill" onClick={retry}>{t("Try again")}</Button>}>
              {t("This is what it showed last time.")}
            </Notice>
          )}
          {shown?.warnings?.length ? (
            <Notice title={t("Some catalog pages could not be loaded")}>{`${t("Showing available results.")} ${shown.warnings.map(said).join(" ")}`}</Notice>
          ) : null}
          {remoteRail("Latest episodes")}
          {watchlist.length > 0 && (
            <Rail title={t("Your Watchlist")} items={watchlist} open={openCard} />
          )}
          {because && (
            <Rail
              title={because.title}
              items={because.items}
              open={(item) => open(item.url)}
              onSeeAll={browseTo ? () => browseTo(because.seeAll, provider) : undefined}
            />
          )}
          {shown && shelf(discovered("new-releases"))}
          {shown && shelf(discovered("top-rated"))}
          {favorites.length > 0 && (
            <Rail title={t("Your Favorites")} items={favorites} open={openCard} />
          )}
          {shown && (
            <>
              {remoteRail("Recently added")}
              {otherRemoteRails.map((rail) => (
                <Rail key={rail.title} title={rail.title} items={rail.items} open={openCard} />
              ))}
              {shelf(discovered("movies"))}
              {/* "Because you watched" already shows its genre. */}
              {discover
                .filter((entry) => entry.key.startsWith("genre-") && entry.key !== `genre-${because?.seeAll.genre}`)
                .map((entry) => shelf(entry))}
            </>
          )}
        </>
      )}
    </>
  );
}
