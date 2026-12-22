import type { SkipRange } from "./api";
import { readPreferences, setPreference } from "./preferences";

/** One choice for openings and endings; they used to be two, and either counts. */
export function readAutoSkipPreference(): boolean {
  const { autoSkipOpening, autoSkipEnding } = readPreferences();
  return autoSkipOpening || autoSkipEnding;
}

export function writeAutoSkipPreference(enabled: boolean): void {
  setPreference("autoSkipOpening", enabled);
  setPreference("autoSkipEnding", enabled);
}

/** Keeps one range from being skipped twice in an episode. */
export function autoSkipRangeKey(range: SkipRange): string {
  return `${range.kind}:${range.start}:${range.end}`;
}

function isUsable(range: SkipRange, duration: number): boolean {
  return Number.isFinite(range.start) && Number.isFinite(range.end) &&
    range.start >= 0 && range.end > range.start && range.end <= duration;
}

/** The range to skip now, if there is one that was not skipped before. */
export function findAutoSkipRange(
  currentTime: number,
  duration: number,
  ranges: readonly SkipRange[],
  handled: ReadonlySet<string>,
): SkipRange | null {
  if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || currentTime < 0 || currentTime >= duration) return null;
  return ranges.find((range) =>
    isUsable(range, duration) &&
    !handled.has(autoSkipRangeKey(range)) &&
    currentTime >= range.start &&
    currentTime < range.end) ?? null;
}

/** Less than this left after a part is nothing worth staying for. */
const NOTHING_LEFT_S = 5;
/** What follows an ending this closely to the end is the next episode's preview. */
const PREVIEW_S = 40;
/** Without any times, Next comes this long before the end. */
const LAST_S = 20;

/**
 * When the story is over and Next may be offered: at the ending when only a
 * preview follows it, never over a scene that comes after the ending.
 */
export function nextOfferedAt(duration: number, ranges: readonly SkipRange[]): number {
  const usable = ranges.filter((range) => isUsable(range, duration));
  const ending = usable.find((range) => range.kind === "ending");
  const preview = usable.find((range) => range.kind === "preview");
  if (ending) {
    const storyEnds = preview?.start ?? duration;
    if (storyEnds - ending.end <= NOTHING_LEFT_S) return ending.start;
    if (preview) return preview.start;
    if (duration - ending.end <= PREVIEW_S) return ending.end;
  }
  return preview?.start ?? Math.max(0, duration - LAST_S);
}

/** The part Skip would leave now; none when it would only reach the video's end and Next is there instead. */
export function skipOffered(time: number, duration: number, ranges: readonly SkipRange[], nextShown: boolean): SkipRange | undefined {
  const range = ranges.find((part) => time >= part.start && time < part.end);
  return range && nextShown && duration - range.end <= NOTHING_LEFT_S ? undefined : range;
}
