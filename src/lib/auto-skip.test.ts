import { beforeEach, expect, it, vi } from "vitest";
import type { SkipRange } from "./api";
import {
  autoSkipRangeKey,
  findAutoSkipRange,
  nextOfferedAt,
  readAutoSkipPreference,
  skipOffered,
  writeAutoSkipPreference,
} from "./auto-skip";
import { readPreferences, setPreference } from "./preferences";

const opening: SkipRange = { start: 90, end: 180, kind: "opening" };
const ending: SkipRange = { start: 1300, end: 1390, kind: "ending" };
const preview: SkipRange = { start: 1390, end: 1420, kind: "preview" };

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it("is off by default, and one choice covers openings and endings", () => {
  expect(readAutoSkipPreference()).toBe(false);
  writeAutoSkipPreference(true);
  expect(readAutoSkipPreference()).toBe(true);
  expect(readPreferences()).toMatchObject({ autoSkipOpening: true, autoSkipEnding: true });
  writeAutoSkipPreference(false);
  expect(readPreferences()).toMatchObject({ autoSkipOpening: false, autoSkipEnding: false });
});

it("keeps auto-skip on for someone who had only one of the two old choices on", () => {
  setPreference("autoSkipEnding", true);
  expect(readAutoSkipPreference()).toBe(true);
});

it("checks both boundaries and refuses invalid or out-of-duration ranges", () => {
  const malformed: SkipRange[] = [
    { start: -1, end: 20, kind: "opening" },
    { start: 20, end: 20, kind: "opening" },
    { start: 30, end: 1201, kind: "opening" },
  ];
  expect(findAutoSkipRange(89.99, 1200, [opening], new Set())).toBeNull();
  expect(findAutoSkipRange(90, 1200, [opening], new Set())).toEqual(opening);
  expect(findAutoSkipRange(180, 1200, [opening], new Set())).toBeNull();
  expect(findAutoSkipRange(100, 1200, malformed, new Set())).toBeNull();
  expect(findAutoSkipRange(Number.NaN, 1200, [opening], new Set())).toBeNull();
  expect(findAutoSkipRange(100, Number.POSITIVE_INFINITY, [opening], new Set())).toBeNull();
});

it("does not apply the same interval twice in one episode", () => {
  // Even a manual seek back into this range cannot trigger a second automatic seek.
  expect(findAutoSkipRange(100, 1200, [opening], new Set([autoSkipRangeKey(opening)]))).toBeNull();
});

it("offers Next at the ending when only a preview, or nothing, follows it", () => {
  expect(nextOfferedAt(1420, [opening, ending, preview])).toBe(1300);
  expect(nextOfferedAt(1393, [ending])).toBe(1300);
  expect(nextOfferedAt(1420, [preview])).toBe(1390);
  // No preview is known: what comes after the ending may be a last scene.
  expect(nextOfferedAt(1420, [ending])).toBe(1390);
});

it("never offers Next over a scene that comes after the ending", () => {
  const early: SkipRange = { start: 1245, end: 1335, kind: "ending" };
  expect(nextOfferedAt(1439, [early])).toBe(1419);
  expect(nextOfferedAt(1439, [early, { start: 1429, end: 1439, kind: "preview" }])).toBe(1429);
});

it("falls back to the last 20 seconds without usable times", () => {
  expect(nextOfferedAt(1420, [])).toBe(1400);
  expect(nextOfferedAt(1420, [opening])).toBe(1400);
  expect(nextOfferedAt(1420, [{ start: 1400, end: 1500, kind: "ending" }])).toBe(1400);
  expect(nextOfferedAt(0, [])).toBe(0);
});

it("does not offer Skip to the very end of the video when Next is there", () => {
  expect(skipOffered(100, 1420, [opening], false)).toEqual(opening);
  expect(skipOffered(200, 1420, [opening], false)).toBeUndefined();
  expect(skipOffered(1310, 1420, [ending], true)).toEqual(ending);
  expect(skipOffered(1395, 1420, [preview], true)).toBeUndefined();
  expect(skipOffered(1395, 1420, [preview], false)).toEqual(preview);
});

it("does not interrupt playback when browser storage is unavailable", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Storage unavailable"); });
  expect(readAutoSkipPreference()).toBe(false);
  expect(() => writeAutoSkipPreference(true)).not.toThrow();
});
