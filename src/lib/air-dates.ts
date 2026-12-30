import { useEffect, useMemo, useState } from "react";
import { animeSchedule, type ScheduledEpisode } from "./api";
import type { PersonalLibraryRecord } from "./personal-library";
import { providerDefinition } from "./provider-definitions";
import { useWatchlist } from "./use-personal-library";
import { dateLocale, t } from "./i18n.ts";

/** Today as the schedule's dates are written. */
export function localDateKey(): string {
  const now = new Date();
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** "Today", "Tomorrow", then the date. */
export function formatAirDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000);
  if (days === 0) return t("Today");
  if (days === 1) return t("Tomorrow");
  return new Intl.DateTimeFormat(dateLocale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
}

export type NextRelease = { item: PersonalLibraryRecord; episode: ScheduledEpisode };

/** Titles asked about for the Library page, a few at a time, and how many it shows. */
const LOOKUPS = 9;
const AT_ONCE = 3;
const SHOWN = 3;

/** The saved anime whose schedule the app can look up. */
export const scheduledAnime = (watchlist: readonly PersonalLibraryRecord[]) =>
  watchlist.filter((item) => providerDefinition(item.providerId)?.anime === true);

/** The next episodes of the Watchlist's latest anime, soonest first. A title that can't be looked up is left out. */
export function useNextReleases(): NextRelease[] {
  const watchlist = useWatchlist();
  const items = useMemo(() => scheduledAnime(watchlist).slice(0, LOOKUPS), [watchlist]);
  const [found, setFound] = useState<NextRelease[]>([]);
  useEffect(() => {
    let live = true;
    const releases: NextRelease[] = [];
    const waiting = [...items];
    const worker = async () => {
      for (let item = waiting.shift(); live && item; item = waiting.shift()) {
        try {
          const schedule = await animeSchedule(item.url, item.name, localDateKey());
          const episode = schedule.matched ? schedule.episodes[0] : undefined;
          if (episode) releases.push({ item, episode });
        } catch {
          // The Schedule page says so, and can try again.
        }
      }
    };
    // Shown together: rows that arrive one by one would move under a finger.
    void Promise.all(Array.from({ length: AT_ONCE }, worker)).then(() => {
      if (live) setFound(releases.sort((a, b) => a.episode.airDate.localeCompare(b.episode.airDate)).slice(0, SHOWN));
    });
    return () => { live = false; };
  }, [items]);
  return found;
}
