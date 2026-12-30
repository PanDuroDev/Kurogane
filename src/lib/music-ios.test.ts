import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import { musicHome, musicSearch, playableTracks, type MusicTrack } from "./music-api";

vi.mock("./platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./platform")>()),
  IS_IOS: true,
}));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: vi.fn(),
}));
const youtube = vi.hoisted(() => ({ chartsFromYouTube: vi.fn(), searchYouTube: vi.fn(), wakeYouTube: vi.fn() }));
vi.mock("./youtube-provider", () => youtube);

const song = (source: MusicTrack["source"]) => ({ id: `${source}:1`, title: "Song", artist: "Singer", source }) as MusicTrack;

beforeEach(() => {
  vi.mocked(invoke).mockReset().mockImplementation(async (command) => command === "music_home"
    ? { sections: [{ id: "a", title: "Songs", tracks: [song("audius"), song("youtube")], stations: [] }], unavailable: [] }
    : { tracks: [song("audius")], stations: [], unavailable: [] });
});

it("leaves YouTube's songs out on iOS, where they can't play", async () => {
  expect(playableTracks([song("youtube"), song("audius")]).map((track) => track.source)).toEqual(["audius"]);
  const home = await musicHome("SA");
  expect(home.sections.flatMap((section) => section.tracks).every((track) => track.source === "audius")).toBe(true);
  expect(youtube.chartsFromYouTube).not.toHaveBeenCalled();
});

it("searches the other sources and says why YouTube is missing", async () => {
  const found = await musicSearch("a song");
  expect(found.tracks.length).toBeGreaterThan(0);
  expect(found.unavailable).toEqual(["YouTube (its songs don't play on iPhone and iPad)"]);
  expect((await musicSearch("a song", "youtube")).tracks).toEqual([]);
  expect(youtube.searchYouTube).not.toHaveBeenCalled();
});
