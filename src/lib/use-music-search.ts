import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  itemId, itemTitle, musicSearch, refreshMusicSearch,
  type MusicSearchResult, type MusicSearchSource, type PlayableItem,
} from "./music-api";
import { createSearchMemory } from "./search-memory";
import { cleanSearchText } from "./search-text";
import { errorText } from "./text";

/** Songs and stations found in each source. */
export const songMemory = createSearchMemory<PlayableItem>({
  idOf: itemId,
  namesOf: (item) => (item.kind === "station"
    ? [itemTitle(item), item.station.country ?? "", ...item.station.tags]
    : [itemTitle(item), item.track.artist, item.track.album ?? "", item.track.anime ?? ""]),
});

const itemsOf = (result: MusicSearchResult): PlayableItem[] => [
  ...result.tracks.map((track): PlayableItem => ({ kind: "track", track })),
  ...result.stations.map((station): PlayableItem => ({ kind: "station", station })),
];

type State = { key: string; status: "loading" | "done" | "error"; items: PlayableItem[]; unavailable: string[]; message: string };

/**
 * Searches songs and stations. What earlier searches found that still matches
 * shows at once, and the answer joins it. `ask: false` shows only that.
 */
export function useMusicSearch(
  query: string,
  source: MusicSearchSource | "all",
  { ask = true, delayMs = 0, delayWithResultsMs = delayMs }: {
    ask?: boolean;
    /** Typing pause before the sources are asked, and the longer one when matches already show. */
    delayMs?: number;
    delayWithResultsMs?: number;
  } = {},
) {
  const text = cleanSearchText(query);
  const key = `${source}\u0000${text}`;
  const known = useMemo(() => songMemory.recall(source, text), [source, text]);
  const [answer, setAnswer] = useState<State | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(key);
  latest.current = key;
  const state: State = answer?.key === key
    ? answer
    : { key, status: "loading", items: known.items, unavailable: [], message: "" };

  const load = useCallback((again: boolean) =>
    (again ? refreshMusicSearch : musicSearch)(text, source === "all" ? undefined : source).then(
      (result) => {
        songMemory.remember(source, text, itemsOf(result));
        if (latest.current !== key) return;
        setAnswer({ key, status: "done", items: songMemory.recall(source, text).items, unavailable: result.unavailable, message: "" });
      },
      (error: unknown) => {
        if (latest.current !== key) return;
        // Refreshing keeps what is shown when it fails.
        setAnswer((shown) => (again && shown?.key === key && shown.status === "done" ? shown
          : { key, status: "error", items: songMemory.recall(source, text).items, unavailable: [], message: errorText(error) }));
      },
    ), [key, source, text]);

  useEffect(() => {
    if (!ask || !text) return;
    const delay = known.exact ? 0 : known.items.length > 0 ? delayWithResultsMs : delayMs;
    if (delay === 0) {
      void load(false);
      return;
    }
    const timer = window.setTimeout(() => void load(false), delay);
    return () => window.clearTimeout(timer);
  }, [ask, delayMs, delayWithResultsMs, known, load, text]);

  /** Asks every source again, YouTube's resting tools too; what is shown stays. */
  const refresh = useCallback(() => {
    setRefreshing(true);
    void load(true).finally(() => setRefreshing(false));
  }, [load]);

  return { ...state, refreshing, refresh };
}
