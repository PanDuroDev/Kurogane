import { useCallback, useEffect, useRef, useState } from "react";
import { animeSchedule as fetchAnimeSchedule, type AnimeSchedule } from "../lib/api";
import type { PersonalLibraryRecord } from "../lib/personal-library";
import { useWatchlist } from "../lib/use-personal-library";
import { Icon } from "../ui/Icon";
import { Img } from "../components/Img";
import { errorText } from "../lib/text";
import { Button } from "../ui/Button";
import { BrowseButton, EmptyState } from "../ui/EmptyState";
import { Notice } from "../ui/Notice";
import { PageHeader } from "../ui/Heading";
import { formatAirDate, localDateKey, scheduledAnime } from "../lib/air-dates";
import { countOf, t } from "../lib/i18n";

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

/** One line under the title once the dates are known. */
function scheduleSummary(state: LoadState): string {
  if (state.status === "loading" || state.status === "queued") return t("Loading dates…");
  if (state.status === "error") return t("Dates could not be loaded");
  if (state.status !== "success") return t("Show dates");
  if (!state.data.matched) return t("No schedule");
  const next = state.data.episodes[0];
  return next ? t("Next: {date}", { date: formatAirDate(next.airDate) }) : t("No upcoming episodes");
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
        message: errorText(error, t("Unable to load release dates.")),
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
        aria-label={t(expanded ? "Hide release dates for {name}" : "Show release dates for {name}", { name: item.name })}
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
            <div className="schedule-loading-lines" role="status" aria-label={t("Loading release dates")}>
              <span />
              <span />
            </div>
          )}
          {state.status === "error" && (
            <Notice title={state.message} role="alert" action={<Button variant="pill" onClick={loadNow}>{t("Try again")}</Button>} />
          )}
          {state.status === "success" && state.data.episodes.length === 0 && (
            <div className="schedule-feedback" role="status">
              <p>
                {state.data.matched
                  ? t("No upcoming episode dates are currently listed.")
                  : t("No verified release schedule is available for this title.")}
              </p>
            </div>
          )}
          {state.status === "success" && state.data.matched && state.data.episodes.length > 0 && (
            <>
              <ol className="schedule-episodes">
                {state.data.episodes.map((episode) => (
                  <li className="schedule-episode" key={episode.id}>
                    <span className="schedule-episode-detail">
                      <strong>{episode.number === null ? t("Episode") : t("Episode {number}", { number: episode.number })}</strong>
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
                  {t("Source: Kitsu")}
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
  const items = scheduledAnime(watchlist);
  const [queue] = useState(() => createLookupQueue(SCHEDULE_LOOKUP_LIMIT));

  return (
    <section className="results schedule-page" aria-labelledby="schedule-heading">
      <PageHeader id="schedule-heading" title={t("Upcoming releases")} count={items.length > 0 && countOf(items.length, "title")} />
      <p className="schedule-intro">
        {t("Upcoming episodes from your Watchlist. Dates only, no air times.")}
      </p>
      {items.length ? (
        <ul className="library-list schedule-list">
          {items.map((item) => <ScheduleEntry key={item.url} item={item} queue={queue} />)}
        </ul>
      ) : (
        <EmptyState
          icon="calendar"
          title={watchlist.length ? t("No supported anime in your Watchlist") : t("Your Watchlist is empty")}
          actions={<BrowseButton onClick={onBrowse} />}
        >
          {watchlist.length
            ? t("Only titles from providers with release schedule support appear here.")
            : t("Save anime from a provider with schedule support to see upcoming episodes.")}
        </EmptyState>
      )}
    </section>
  );
}
