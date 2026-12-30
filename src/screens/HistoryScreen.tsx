import { useMemo, useState } from "react";
import { englishEpisodeName, englishOr } from "../lib/english-text";
import { formatTime, readProgress, removeProgress } from "../lib/api";
import { watchedHistoryEntries, type WatchedHistoryEntry } from "../lib/watched-history";
import { Img } from "../components/Img";
import { BrowseButton, EmptyState } from "../ui/EmptyState";
import { PageHeader } from "../ui/Heading";
import { Icon } from "../ui/Icon";
import { ProgressBar } from "../ui/Poster";
import { SelectionTools, SelectOverlay, useSelection } from "../ui/Selection";
import { countOf, dateLocale, t } from "../lib/i18n";

type HistoryScreenProps = {
  onOpenEpisode: (animeUrl: string, episodeNumber: number) => void;
  /** Rows from other providers open their title page instead. */
  onOpenTitle?: (titleUrl: string) => void;
  onBrowse?: () => void;
};

const DAY = 86_400_000;
const startOfDay = (value: number) => new Date(value).setHours(0, 0, 0, 0);

/** The heading an episode is listed under: recent days by name, then months. */
function periodLabel(timestamp: number, now: number): string {
  if (!Number.isFinite(new Date(timestamp).getTime())) return t("Date unavailable");
  // Rounded, because a day with a clock change is not exactly 24 hours.
  const days = Math.round((startOfDay(now) - startOfDay(timestamp)) / DAY);
  if (days <= 0) return t("Today");
  if (days === 1) return t("Yesterday");
  if (days <= 7) return t("Previous 7 days");
  return new Intl.DateTimeFormat(dateLocale(), { month: "long", year: "numeric" }).format(timestamp);
}

/** The heading already names today and yesterday, so those rows show only the time. */
function activityLabel(timestamp: number, period: string): string {
  return new Intl.DateTimeFormat(dateLocale(), {
    ...(period === t("Today") || period === t("Yesterday") ? {} : { month: "short", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  }).format(timestamp);
}

/** Entries arrive newest first, so each period is one unbroken run. */
function groupByPeriod(entries: WatchedHistoryEntry[]) {
  const now = Date.now();
  const groups: { label: string; entries: WatchedHistoryEntry[] }[] = [];
  for (const entry of entries) {
    const label = periodLabel(entry.at, now);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.entries.push(entry);
    else groups.push({ label, entries: [entry] });
  }
  return groups;
}

export default function HistoryScreen({ onOpenEpisode, onOpenTitle, onBrowse }: HistoryScreenProps) {
  const [version, setVersion] = useState(0);
  const entries = useMemo(() => watchedHistoryEntries(readProgress()), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => groupByPeriod(entries), [entries]);
  const selection = useSelection(entries.map((entry) => entry.url));

  // An episode's history is its saved place: removing it also clears where it
  // stopped, its watched mark and its Continue watching card.
  const remove = (urls: string[] | "all") => {
    removeProgress(urls === "all" ? entries.map((entry) => entry.url) : urls);
    window.dispatchEvent(new Event("anime3rb:progress-change"));
    setVersion((value) => value + 1);
  };

  return (
    <section className="history-page" aria-labelledby="history-title">
      <PageHeader
        id="history-title"
        title={t("Watch history")}
        count={entries.length > 0 && countOf(entries.length, "episode")}
        actions={(
          <SelectionTools
            selection={selection}
            total={entries.length}
            noun="episode"
            listName={t("Watch history")}
            note={t("Where you stopped and the watched marks go too.")}
            onRemove={remove}
          />
        )}
      />

      {entries.length === 0 ? (
        <EmptyState icon="history" title={t("No watch history yet")} actions={onBrowse && <BrowseButton onClick={onBrowse} />}>
          {t("Episodes you watch show up here.")}
        </EmptyState>
      ) : (
        groups.map((group, groupIndex) => (
          <section className="library-group" key={`${group.label}:${groupIndex}`} aria-labelledby={`history-group-${groupIndex}`}>
            <h2 className="library-group-title" id={`history-group-${groupIndex}`}>{group.label}</h2>
            <ul className={`library-list history-list${selection.active ? " is-selecting" : ""}`}>
              {group.entries.map((entry, index) => {
                const animeName = englishOr(entry.anime, t("Unknown anime"), entry.providerId);
                const episodeName = entry.episodeNumber
                  ? englishEpisodeName(entry.name, entry.episodeNumber, entry.providerId)
                  : englishOr(entry.name, t("Unknown episode"), entry.providerId);
                const titleUrl = !entry.animeUrl && entry.providerId !== "legacy" ? entry.mediaUrl : undefined;
                const canOpen = Boolean((entry.animeUrl && entry.episodeNumber) || (titleUrl && onOpenTitle));
                const dated = Number.isFinite(new Date(entry.at).getTime());
                const status = entry.completed
                  ? t("Watched")
                  : entry.manualWatched === false
                    ? t("Marked unwatched")
                    : t("In progress");

                return (
                  <li className={`library-row${selection.isSelected(entry.url) ? " is-selected" : ""}`} key={`${entry.url}:${entry.at}:${index}`}>
                    <SelectOverlay selection={selection} itemKey={entry.url} label={t("{episode} from {anime}", { episode: episodeName, anime: animeName })} />
                    <button
                      className="library-row-button"
                      type="button"
                      disabled={!canOpen}
                      aria-label={t("Open {episode} from {anime}", { episode: episodeName, anime: animeName })}
                      onClick={() => {
                        if (entry.animeUrl && entry.episodeNumber) {
                          onOpenEpisode(entry.animeUrl, entry.episodeNumber);
                        } else if (titleUrl && onOpenTitle) {
                          onOpenTitle(titleUrl);
                        }
                      }}
                    >
                      <span className="library-row-art">
                        <Img src={entry.image || undefined} alt="" />
                      </span>
                      <span className="library-row-copy">
                        <span className="library-row-title" dir="auto">{animeName}</span>
                        <span className="library-row-detail">
                          <span dir="auto">{episodeName}</span>
                          <span className={entry.completed ? undefined : "history-state"}> · <span>{status}</span></span>
                          {/* Only a partly watched episode with a known length shows its position. */}
                          {!entry.completed && entry.duration > 0 && (
                            <> · <span>{t("{time} of {time2}", { time: formatTime(entry.time), time2: formatTime(entry.duration) })}</span></>
                          )}
                        </span>
                        {!entry.completed && <ProgressBar label={t("Playback progress for {episode}", { episode: episodeName })} percent={entry.progressPercent} />}
                      </span>
                      <span className="history-side">
                        {dated && (
                          <time className="history-time" dateTime={new Date(entry.at).toISOString()}>
                            {activityLabel(entry.at, group.label)}
                          </time>
                        )}
                        <span className="history-play" aria-hidden="true"><Icon name="play" size={14} /></span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </section>
  );
}
