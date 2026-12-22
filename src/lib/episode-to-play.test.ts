import { expect, it } from "vitest";
import { episodeToPlay } from "./continue-watching";
import type { Progress } from "./api";

const episodes = [1, 2, 3].map((number) => ({ number, url: `e${number}` }));
const seen = (...entries: [string, number, number, boolean?][]) => new Map(entries.map(([url, time, at, manualWatched]) =>
  [url, { url, time, at, duration: 1000, manualWatched } as Progress]));

it("starts at the first episode when nothing was watched", () => {
  expect(episodeToPlay(episodes, seen())).toEqual({ episode: episodes[0], resume: false });
  expect(episodeToPlay([], seen())).toEqual({ episode: undefined, resume: false });
});

it("continues the episode watched last, not the furthest one", () => {
  expect(episodeToPlay(episodes, seen(["e2", 300, 20], ["e3", 300, 10]))).toEqual({ episode: episodes[1], resume: true });
});

it("goes on to the next episode after a finished one", () => {
  expect(episodeToPlay(episodes, seen(["e1", 990, 10]))).toEqual({ episode: episodes[1], resume: false });
  expect(episodeToPlay(episodes, seen(["e1", 0, 10, true]))).toEqual({ episode: episodes[1], resume: false });
});

it("starts over after the last episode, and skips one that was only opened", () => {
  expect(episodeToPlay(episodes, seen(["e3", 990, 10]))).toEqual({ episode: episodes[0], resume: false });
  expect(episodeToPlay(episodes, seen(["e2", 2, 10]))).toEqual({ episode: episodes[0], resume: false });
});
