import { useCallback, useEffect, useRef, useState } from "react";
import { animeSchedule as fetchAnimeSchedule, type AnimeSchedule } from "../lib/api";
import type { PersonalLibraryRecord } from "../lib/personal-library";
import { useWatchlist } from "../lib/use-personal-library";
import { Icon } from "../ui/Icon";
import { Img } from "../components/Img";
import { countOf, errorText } from "../lib/text";
import { BrowseButton, EmptyState } from "../ui/EmptyState";
import { PageHeader } from "../ui/Heading";
import { providerDefinition } from "../lib/provider-definitions";

type LoadState =
  | { status: "idle" }
  | { status: "queued" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "success"; data: AnimeSchedule };

/** Most schedule lookups that run at the same time. Each one makes several external API calls. */
export const SCHEDULE_LOOKUP_LIMIT = 3;
/** Start a row's lookup a little before it scrolls into view. */
const SCHEDULE_ROOT_MARGIN = "200px 0px";

type LookupTask = () => Promise<void>;

interface QueuedLookup {
  /** Drop it if it has not started. Returns true when it was dropped. */
  cancel: () => boolean;
}

/** Runs lookups for the page, a few at a time, in the order they were asked for. */
function createLookupQueue(limit: number) {
  let active = 0;
  const waiting: LookupTask[] = [];

  const start = (task: LookupTask) => {
    active += 1;
    void task().finally(() => {
      active -= 1;
      pump();
    });
  };

  const pump = () => {
    while (active < limit && waiting.length) start(waiting.shift()!);
  };

  const remove = (task: LookupTask) => {
    const index = waiting.indexOf(task);
    if (index < 0) return false;
    waiting.splice(index, 1);
    return true;
  };

  return {
    /** Start a lookup the user asked for at once. */
    run: start,
    schedule(task: LookupTask): QueuedLookup {
      waiting.push(task);
      pump();
      return { cancel: () => remove(task) };
    },
  };
}

type LookupQueue = ReturnType<typeof createLookupQueue>;

/** Calls onVisible once when the element comes near the viewport. */
function observeNearViewport(target: Element, onVisible: () => void) {
  if (typeof IntersectionObserver === "undefined") {
    onVisible();
    return () => {};
  }
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      onVisible();
    },
    { root: null, rootMargin: SCHEDULE_ROOT_MARGIN }
  );
  observer.observe(target);
  return () => observer.disconnect();
}

function localDateKey(): string {
  const now = new Date();
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatAirDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
}

/** One line under the title once the dates are known. */
function scheduleSummary(state: LoadState): string {
  if (state.status === "loading" || state.status === "queued") return "Loading dates…";
  if (state.status === "error") return "Dates could not be loaded";
  if (state.status !== "success") return "Show dates";
  if (!state.data.matched) return "No schedule";
  const next = state.data.episodes[0];
  return next ? `Next: ${formatAirDate(next.airDate)}` : "No upcoming episodes";
}

function ScheduleEntry({ item, queue }: { item: PersonalLibraryRecord; queue: LookupQueue }) {
  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const row = useRef<HTMLLIElement>(null);
  const requested = useRef(false);
  const queued = useRef<QueuedLookup | null>(null);

  const lookup = useCallback((): Promise<void> => {
    setState({ status: "loading" });
    return fetchAnimeSchedule(item.url, item.name, localDateKey())
      .then((data) => setState({ status: "success", data }))
      .catch((error: unknown) => setState({
        status: "error",
        message: errorText(error, "Unable to load release dates."),
      }));
  }, [item.name, item.url]);

  /** A lookup the user asked for: start it now, outside the limit. */
  const loadNow = useCallback(() => {
    requested.current = true;
    queued.current?.cancel();
    queued.current = null;
    queue.run(lookup);
  }, [lookup, queue]);

  // Load the "Next:" line without a tap, but only for rows near the
  // viewport and only a few at a time.
  useEffect(() => {
    const node = row.current;
    if (!node || requested.current) return;
    const stopObserving = observeNearViewport(node, () => {
      if (requested.current) return;
      requested.current = true;
      setState((current) => current.status === "idle" ? { status: "queued" } : current);
      queued.current = queue.schedule(lookup);
    });
    return () => {
      stopObserving();
      if (queued.current?.cancel()) {
        queued.current = null;
        requested.current = false;
        setState((current) => current.status === "queued" ? { status: "idle" } : current);
      }
    };
  }, [lookup, queue]);

  const toggle = () => {
    const next = !expanded;
    setExpanded(next);
    if (next && (state.status === "idle" || state.status === "queued")) loadNow();
  };

  return (
    <li ref={row} className="library-row schedule-entry">
      <button
        className="library-row-button"
        type="button"
        aria-expanded={expanded}
        aria-label={`${expanded ? "Hide" : "Show"} release dates for ${item.name}`}
        onClick={toggle}
      >
        <span className="library-row-art"><Img src={item.image || undefined} alt="" /></span>
        <span className="library-row-copy">
          <span className="library-row-title" dir="auto">{item.name}</span>
          <span className="library-row-detail">{scheduleSummary(state)}</span>
        </span>
        <span className="schedule-chevron" aria-hidden="true"><Icon name="chevron-down" size={16} /></span>
      </button>
      {expanded && (
        <div className="schedule-entry-content" aria-live="polite">
          {(state.status === "loading" || state.status === "queued") && (
            <div className="schedule-loading-lines" role="status" aria-label="Loading release dates">
              <span />
              <span />
            </div>
          )}
          {state.status === "error" && (
            <div className="schedule-feedback" role="alert">
              <Icon name="warning" size={16} />
              <p>{state.message}</p>
              <button className="schedule-retry" type="button" onClick={loadNow}>Retry</button>
            </div>
          )}
          {state.status === "success" && state.data.episodes.length === 0 && (
            <div className="schedule-feedback" role="status">
              <p>
                {state.data.matched
                  ? "No upcoming episode dates are currently listed."
                  : "No verified release schedule is available for this title."}
              </p>
            </div>
          )}
          {state.status === "success" && state.data.matched && state.data.episodes.length > 0 && (
            <>
              <ol className="schedule-episodes">
                {state.data.episodes.map((episode) => (
                  <li className="schedule-episode" key={episode.id}>
                    <span className="schedule-episode-detail">
                      <strong>{episode.number === null ? "Episode" : `Episode ${episode.number}`}</strong>
                      {episode.title && <span dir="auto">{episode.title}</span>}
                    </span>
                    <time className="schedule-episode-when" dateTime={episode.airDate}>
                      {formatAirDate(episode.airDate)}
                    </time>
                  </li>
                ))}
              </ol>
              {state.data.providerUrl && (
                <a className="schedule-source" href={state.data.providerUrl} target="_blank" rel="noreferrer">
                  Source: Kitsu
                </a>
              )}
            </>
          )}
        </div>
      )}
    </li>
  );
}

export default function ScheduleScreen({ onBrowse }: { onBrowse: () => void }) {
  const watchlist = useWatchlist();
  const items = watchlist.filter((item) => providerDefinition(item.providerId)?.anime === true);
  const [queue] = useState(() => createLookupQueue(SCHEDULE_LOOKUP_LIMIT));

  return (
    <section className="results schedule-page" aria-labelledby="schedule-heading">
      <PageHeader id="schedule-heading" title="Upcoming releases" count={items.length > 0 && countOf(items.length, "title")} />
      <p className="schedule-intro">
        Upcoming episodes from your Watchlist. Dates only, no air times.
      </p>
      {items.length ? (
        <ul className="library-list schedule-list">
          {items.map((item) => <ScheduleEntry key={item.url} item={item} queue={queue} />)}
        </ul>
      ) : (
        <EmptyState
          icon="calendar"
          title={watchlist.length ? "No supported anime in your Watchlist" : "Your Watchlist is empty"}
          actions={<BrowseButton onClick={onBrowse} />}
        >
          {watchlist.length
            ? "Only titles from providers with release schedule support appear here."
            : "Save anime from a provider with schedule support to see upcoming episodes."}
        </EmptyState>
      )}
    </section>
  );
}
