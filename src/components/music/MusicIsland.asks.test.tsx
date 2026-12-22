import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const song = { title: "Paper Lantern", subtitle: "Sample", artwork: null, status: "playing", position: 0, duration: 100, live: false, shuffle: false, repeat: "off", track: null, at: 0 };
const island = { shown: true };
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke, isTauri: () => true, Channel: class {} }));

const { default: MusicIsland } = await import("./MusicIsland");
const asked = () => invoke.mock.calls.filter(([command]) => command === "music_island_state").length;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  invoke.mockImplementation(async (command: string) => (command === "music_island_state" ? { ...song, shown: island.shown } : null));
});
afterEach(() => vi.useRealTimers());

it("asks for the song often while shown, rarely while away, and at once when wanted again", async () => {
  const { unmount } = render(<MusicIsland />);
  await wait(3000);
  expect(asked()).toBeGreaterThanOrEqual(6);

  island.shown = false;
  await wait(600);
  const before = asked();
  await wait(4000);
  expect(asked() - before).toBeLessThanOrEqual(1);

  island.shown = true;
  const away = asked();
  await act(async () => { window.islandAsk?.(); });
  await wait(1600);
  expect(asked() - away).toBeGreaterThanOrEqual(3);

  unmount();
  const closed = asked();
  await wait(10_000);
  expect(asked()).toBe(closed);
});
