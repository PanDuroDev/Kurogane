import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type HTMLAttributes } from "react";
import { Icon } from "../ui/Icon";
import { trackItems, stationItems, TrackRows, Shelf, Section, PlayAll, Unavailable, SkeletonShelf } from "../components/music/MusicLists";
import { EmptyState, ErrorState } from "../ui/EmptyState";
import { Button } from "../ui/Button";
import { Notice } from "../ui/Notice";
import { MUSIC_SEARCH_SOURCES } from "../components/music/MusicSearchBox";
import {
  itemId,
  musicHome,
  refreshMusicHome,
  type MusicHome,
  type MusicSearchSource,
  type MusicTrack,
} from "../lib/music-api";
import {
  addLocalFiles,
  isAudioFile,
  listLocalTracks,
  readRecentItems,
  removeLikedItems,
  removeLocalTrack,
  removeRecentItems,
  subscribeLocalTracks,
  useLikedItems,
} from "../lib/music-library";
import { playQueue, playShuffled } from "../lib/music-player";
import { listenSections } from "../lib/music-sections";
import { cleanSearchText } from "../lib/search-text";
import { IS_MOBILE } from "../lib/platform";
import { useMusicSearch } from "../lib/use-music-search";
import { HighlightMatches } from "../ui/Highlighted";
import { errorText } from "../lib/text";
import type { PlayableItem } from "../lib/music-api";
import { SelectionTools, useSelection } from "../ui/Selection";
import { countOf, t } from "../lib/i18n";
import { words } from "../ui/words";

export type MusicTab = "listen" | "search" | "library";


/** The Library tab has the rest. */
const LIKED_SHOWN = 20;

/**
 * Recently played, as it was when the page opened (a song that starts moves to
 * the front, and the next tap in the same place would play another), less what
 * is removed here: Select and Clear all, beside Play.
 */
function RecentlyPlayed({ initial, play = false }: { initial: PlayableItem[]; play?: boolean }) {
  const [items, setItems] = useState(initial);
  const selection = useSelection(items.map(itemId));
  if (!items.length) return null;
  const remove = (ids: string[] | "all") => {
    removeRecentItems(ids);
    const gone = new Set(ids === "all" ? items.map(itemId) : ids);
    setItems((current) => current.filter((item) => !gone.has(itemId(item))));
  };
  return (
    <Section
      title={t("Recently played")}
      action={(
        <>
          <SelectionTools selection={selection} total={items.length} noun="item" listName={t("Recently played")} onRemove={remove} />
          {play && !selection.active && <PlayAll title={t("Recently played")} items={items} />}
        </>
      )}
    >
      <Shelf items={items} selection={selection} />
    </Section>
  );
}

/* ── Listen Now ────────────────────────────────────────────────────────── */

function ListenNow({ onOpenLibrary }: { onOpenLibrary: () => void }) {
  const [state, setState] = useState<{ status: "loading" } | { status: "error"; message: string } | { status: "done"; home: MusicHome }>({ status: "loading" });
  // As they were when the page opened: starting a song must not move the shelves.
  const [recent] = useState(() => readRecentItems().map((entry) => entry.item));
  const liked = useLikedItems().map((entry) => entry.item);
  const load = useCallback((again = false) => {
    setState({ status: "loading" });
    (again ? refreshMusicHome() : musicHome()).then(
      (home) => setState({ status: "done", home }),
      (error) => setState({ status: "error", message: errorText(error) }),
    );
  }, []);
  useEffect(() => load(), [load]);
  const retry = () => load(true);
  // For missing sources: the page that is already there stays while they are asked again.
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    refreshMusicHome()
      .then((home) => setState({ status: "done", home }), () => undefined)
      .finally(() => setRefreshing(false));
  };

  const sections = state.status === "done" ? listenSections(state.home) : [];
  const likedShelf = liked.length > 0 && (
    <Section
      title={t("Liked")}
      action={(
        <>
          <button type="button" className="music-pill" aria-label={t("See all liked")} onClick={onOpenLibrary}>{t("See all")}</button>
          <PlayAll title={t("Liked")} items={liked} />
        </>
      )}
    >
      <Shelf items={liked.slice(0, LIKED_SHOWN)} />
    </Section>
  );
  return (
    <>
      <RecentlyPlayed initial={recent} play />
      {state.status === "loading" && (
        <>
          <Section title={t("Top songs")}><SkeletonShelf /></Section>
          <Section title={t("Anime themes")}><SkeletonShelf /></Section>
        </>
      )}
      {state.status === "error" && likedShelf}
      {state.status === "error" && <ErrorState title={t("Music couldn't be loaded")} message={state.message} onRetry={retry} />}
      {state.status === "done" && (
        <>
          {sections.map((section, index) => (
            <Fragment key={section.id}>
              <Section
                title={section.title}
                note={section.note}
                action={section.tracks.length > 0 ? <PlayAll title={section.title} items={trackItems(section.tracks)} /> : undefined}
              >
                {section.stations.length > 0
                  ? <Shelf items={stationItems(section.stations)} round />
                  : <Shelf items={trackItems(section.tracks)} ranked={section.id === "top-tracks"} />}
              </Section>
              {/* The person's own songs, between what charts and what to explore. */}
              {index === Math.min(1, sections.length - 1) && likedShelf}
            </Fragment>
          ))}
          {sections.length === 0 && likedShelf}
          {sections.length === 0
            ? <ErrorState title={t("No music source is answering")} message={t("Check your connection, or try again in a moment.")} onRetry={retry} />
            : <Unavailable sources={state.home.unavailable} onRetry={refresh} retrying={refreshing} />}
        </>
      )}
    </>
  );
}

/* ── Search ────────────────────────────────────────────────────────────── */

function SearchResults({ query, source }: { query: string; source: MusicSearchSource | "all" }) {
  const text = cleanSearchText(query);
  const { status, items, unavailable, message, refreshing, refresh } = useMusicSearch(text, source);

  if (!text) {
    return (
      <EmptyState icon="search" title={t("Search for music")} role={null}>{t("Songs, artists, anime openings and radio, in Arabic or English, from the search field at the top.")}</EmptyState>
    );
  }
  if (status === "loading" && items.length === 0) {
    return <Section title={t("Songs")}><SkeletonShelf /></Section>;
  }
  if (status === "error" && items.length === 0) return <ErrorState title={t("Music couldn't be searched")} message={message} onRetry={refresh} />;
  const tracks = items.flatMap((item) => (item.kind === "track" ? [item.track] : []));
  const stations = items.flatMap((item) => (item.kind === "station" ? [item.station] : []));
  const groups: { title: string; tracks: MusicTrack[] }[] = [
    { title: t("Songs"), tracks: tracks.filter((track) => track.source === "youtube") },
    { title: t("Anime themes"), tracks: tracks.filter((track) => track.source === "animethemes") },
    { title: "Audius", tracks: tracks.filter((track) => track.source === "audius") },
  ].filter((group) => group.tracks.length > 0);

  return (
    <HighlightMatches query={text}>
      {status === "error" && (
        <Notice title={t("Music couldn't be searched")} action={<Button variant="pill" onClick={refresh}>{t("Try again")}</Button>}>{message}</Notice>
      )}
      <Unavailable sources={unavailable} onRetry={refresh} retrying={refreshing} />
      {groups.map((group) => (
        <Section key={group.title} title={group.title}>
          <TrackRows items={trackItems(group.tracks)} folded={groups.length + (stations.length ? 1 : 0) > 1} />
        </Section>
      ))}
      {stations.length > 0 && (
        <Section title={t("Radio stations")}>
          <Shelf items={stationItems(stations)} round />
        </Section>
      )}
      {groups.length === 0 && stations.length === 0 && (
        <EmptyState icon="search" title={t("No results found")}>{words("Nothing found for “{query}”.", { query: <bdi>{text}</bdi> })}</EmptyState>
      )}
    </HighlightMatches>
  );
}

/* ── Library ───────────────────────────────────────────────────────────── */

/** "12 songs · 48 min" */
function collectionSummary(tracks: MusicTrack[]): string {
  const seconds = tracks.reduce((total, track) => total + (track.durationSeconds ?? 0), 0);
  const songs = countOf(tracks.length, "song");
  if (seconds < 1) return songs;
  const minutes = Math.round(seconds / 60);
  const length = minutes >= 60
    ? t("{hours} hr {minutes} min", { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
    : minutes > 0 ? t("{minutes} min", { minutes }) : t("{seconds} sec", { seconds: Math.round(seconds) });
  return `${songs} · ${length}`;
}

const hasFiles = (event: DragEvent) => [...event.dataTransfer.types].includes("Files");

function LocalFiles() {
  const [tracks, setTracks] = useState<MusicTrack[] | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const depth = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const refresh = () => listLocalTracks().then(setTracks, (reason) => {
      setTracks([]);
      setMessage({ text: errorText(reason), error: true });
    });
    refresh();
    return subscribeLocalTracks(refresh);
  }, []);

  const add = (files: File[]) => {
    if (!files.length || busy) return;
    const songs = files.filter(isAudioFile);
    if (!songs.length) {
      setMessage({ text: t("Those files aren't songs this app can play."), error: true });
      return;
    }
    setBusy(true);
    setMessage(null);
    addLocalFiles(songs)
      .then(({ added, duplicates }) => {
        const skipped = files.length - songs.length;
        const notes = [
          added ? t("Added {songs}.", { songs: countOf(added, "song") }) : "",
          duplicates ? duplicates === 1 ? t("1 was already here.") : t("{count} were already here.", { count: duplicates }) : "",
          skipped ? skipped === 1 ? t("1 file isn't a song.") : t("{count} files aren't songs.", { count: skipped }) : "",
        ].filter(Boolean);
        setMessage(notes.length ? { text: notes.join(" "), error: !added } : null);
      })
      .catch((reason) => setMessage({ text: errorText(reason), error: true }))
      .finally(() => setBusy(false));
  };

  const items = tracks ? trackItems(tracks) : [];
  const drop: HTMLAttributes<HTMLElement> = {
    onDragEnter: (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth.current += 1;
      setDropping(true);
    },
    onDragOver: (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (event) => {
      if (!hasFiles(event)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setDropping(false);
    },
    onDrop: (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth.current = 0;
      setDropping(false);
      add([...event.dataTransfer.files]);
    },
  };

  return (
    <Section
      title={t("On this device")}
      note={tracks?.length ? collectionSummary(tracks) : undefined}
      className={`music-local${dropping ? " is-dropping" : ""}`}
      extra={drop}
      action={(
        <>
          <input
            ref={input}
            type="file"
            accept="audio/*,.mp3,.m4a,.aac,.flac,.wav,.ogg,.opus"
            multiple
            hidden
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              add(files);
            }}
          />
          {items.length > 1 && (
            <button type="button" className="music-pill" onClick={() => playShuffled(items)}>
              <Icon name="shuffle" size={14} /> {t("Shuffle")}
            </button>
          )}
          {items.length > 0 && (
            <button type="button" className="music-pill is-accent" onClick={() => playQueue(items)}>
              <Icon name="play" size={14} /> {t("Play")}
            </button>
          )}
          <button type="button" className="music-pill" disabled={busy} onClick={() => input.current?.click()}>
            <Icon name="plus" size={14} /> {busy ? t("Adding…") : t("Add files")}
          </button>
        </>
      )}
    >
      {message && (
        <Notice tone={message.error ? "error" : "info"} title={message.text} />
      )}
      {items.length > 0 ? (
        <TrackRows items={items} numbered folded onRemove={(item) => void removeLocalTrack(itemId(item))} />
      ) : tracks ? (
        <button type="button" className="music-dropzone" disabled={busy} onClick={() => input.current?.click()}>
          <Icon name="folder-music" size={28} />
          <strong>{busy ? t("Adding your songs…") : IS_MOBILE ? t("Choose songs from this device") : t("Drop songs here or choose files")}</strong>
          <span>{t("MP3, M4A, FLAC, WAV and OGG. Titles, artists and covers are read from the files.")}</span>
        </button>
      ) : null}
      {dropping && (
        <div className="music-drop-overlay" aria-hidden="true">
          <Icon name="plus" size={26} />
          <strong>{t("Drop to add to this device")}</strong>
        </div>
      )}
    </Section>
  );
}

function Library() {
  const liked = useLikedItems();
  // As it was when the tab opened, as on Listen Now: a song that starts moves
  // to the front, and the next tap in the same place would play another.
  const [recent] = useState(() => readRecentItems());
  const likedItems = liked.map((entry) => entry.item);
  const likedSelection = useSelection(likedItems.map(itemId));
  return (
    <>
      <Section
        title={t("Liked")}
        note={likedItems.length ? countOf(likedItems.length, "item") : undefined}
        action={likedItems.length > 0 ? (
          <>
            <SelectionTools selection={likedSelection} total={likedItems.length} noun="item" listName={t("Liked")} onRemove={removeLikedItems} />
            {!likedSelection.active && likedItems.length > 1 && (
              <button type="button" className="music-pill" aria-label={t("Shuffle Liked")} onClick={() => playShuffled(likedItems)}>
                <Icon name="shuffle" size={14} /> <span className="pill-word">{t("Shuffle")}</span>
              </button>
            )}
            {!likedSelection.active && (
              <button type="button" className="music-pill is-accent" aria-label={t("Play Liked")} onClick={() => playQueue(likedItems)}>
                <Icon name="play" size={14} /> <span className="pill-word">{t("Play")}</span>
              </button>
            )}
          </>
        ) : undefined}
      >
        {likedItems.length ? <TrackRows items={likedItems} numbered folded selection={likedSelection} /> : (
          <p className="music-hint"><Icon name="heart-outline" size={20} /> {t("Songs and stations you like appear here.")}</p>
        )}
      </Section>
      <LocalFiles />
      <RecentlyPlayed initial={recent.map((entry) => entry.item)} />
    </>
  );
}

/* ── The page ──────────────────────────────────────────────────────────── */

/** Where the selected tab is, for the highlight that slides between them. */
function useTabHighlight(selected: string) {
  const ref = useRef<HTMLElement>(null);
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const nav = ref.current;
    if (!nav) return;
    const measure = () => {
      const tab = nav.querySelector<HTMLElement>('[aria-current="page"]');
      const next = tab ? { left: tab.offsetLeft, width: tab.offsetWidth } : null;
      setBox((current) => (current?.left === next?.left && current?.width === next?.width ? current : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [selected]);
  return { ref, box };
}

export default function MusicScreen({
  tab,
  query,
  source,
  onNavigate,
}: {
  tab: MusicTab;
  query: string;
  source: MusicSearchSource | "all";
  onNavigate: (tab: MusicTab, query?: string, source?: MusicSearchSource | "all", replace?: boolean) => void;
}) {
  // Searching happens in the top bar's field; its results page has no tab.
  const tabs: { value: MusicTab; label: string }[] = [
    { value: "listen", label: t("Listen Now") },
    { value: "library", label: t("Library") },
  ];

  const highlight = useTabHighlight(tab);

  return (
    <div className="music-page">
      <header className="music-hero">
        <div className="music-hero-title">
          <h1>{t("Music")}</h1>
        </div>
        <nav ref={highlight.ref} className="music-tabs" aria-label={t("Music")}>
          {highlight.box && <span className="music-tabs-highlight" aria-hidden="true" style={{ width: highlight.box.width, transform: `translateX(${highlight.box.left}px)` }} />}
          {tabs.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-current={tab === item.value ? "page" : undefined}
              onClick={() => onNavigate(item.value)}
            >
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
      </header>

      {tab === "search" && cleanSearchText(query) && (
        <div className="music-results-head">
          <h2 title={cleanSearchText(query)}>{words("Results for “{query}”", { query: <bdi>{cleanSearchText(query)}</bdi> })}</h2>
          <span className="music-results-scope">{MUSIC_SEARCH_SOURCES.find((option) => option.value === source)?.label ?? t("All music")}</span>
        </div>
      )}

      <div key={tab} className="music-content">
        {tab === "listen" && <ListenNow onOpenLibrary={() => onNavigate("library")} />}
        {tab === "search" && <SearchResults query={query} source={source} />}
        {tab === "library" && <Library />}
      </div>
    </div>
  );
}

