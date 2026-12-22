import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { animeSchedule, type AnimeSchedule } from "../lib/api";
import type { PersonalLibraryRecord } from "../lib/personal-library";
import ScheduleScreen, { SCHEDULE_LOOKUP_LIMIT } from "./ScheduleScreen";
import { render, screen, userEvent } from "../test/test-utils";

const watchlistState = vi.hoisted(() => ({ extra: [] as unknown[] }));

vi.mock("../lib/use-personal-library", () => ({
  useWatchlist: () => [
    ...watchlistState.extra,
    {
      url: "https://anime3rb.com/titles/schedule-fixture",
      name: "Schedule Fixture",
      image: "",
      providerId: "anime3rb",
      mediaId: "anime3rb:schedule-fixture",
      lists: ["watchlist"],
      addedAt: 2,
      updatedAt: 2,
    },
    {
      url: "https://topcineema.co/movie/123",
      name: "Non-anime movie",
      image: "",
      providerId: "topcinema",
      mediaId: "topcinema:movie:123",
      lists: ["watchlist"],
      addedAt: 1,
      updatedAt: 1,
    },
  ],
}));

vi.mock("../lib/api", () => ({
  animeSchedule: vi.fn(),
}));

const mockAnimeSchedule = vi.mocked(animeSchedule);

beforeEach(() => {
  mockAnimeSchedule.mockReset();
  watchlistState.extra = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function animeRecord(index: number): PersonalLibraryRecord {
  return {
    url: `https://anime3rb.com/titles/queued-${index}`,
    name: `Queued ${index}`,
    image: "",
    providerId: "anime3rb",
    mediaId: `anime3rb:queued-${index}`,
    lists: ["watchlist"],
    addedAt: 100 + index,
    updatedAt: 100 + index,
  } as PersonalLibraryRecord;
}

/** A viewport observer the test controls. Nothing is visible until shown. */
function stubViewport() {
  const observed = new Map<Element, IntersectionObserverCallback>();
  class FakeIntersectionObserver {
    constructor(private readonly callback: IntersectionObserverCallback) {}
    observe(target: Element) { observed.set(target, this.callback); }
    unobserve(target: Element) { observed.delete(target); }
    disconnect() {
      for (const [target, callback] of observed) if (callback === this.callback) observed.delete(target);
    }
    takeRecords() { return []; }
  }
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  const rowOf = (name: string) => screen.getByText(name).closest("li")!;
  return {
    isObserved: (name: string) => observed.has(rowOf(name)),
    show(name: string) {
      const target = rowOf(name);
      const callback = observed.get(target);
      if (!callback) return;
      act(() => {
        callback([{ target, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
      });
    },
  };
}

function deferredSchedule() {
  const pending: Array<(value: AnimeSchedule) => void> = [];
  mockAnimeSchedule.mockImplementation(() => new Promise((resolve) => { pending.push(resolve); }));
  return pending;
}

const upcoming: AnimeSchedule = {
  matched: true,
  providerUrl: null,
  episodes: [{ id: "next", number: 2, title: null, airDate: "2026-12-03" }],
};

it("loads supported anime schedules automatically and displays date-only releases", async () => {
  mockAnimeSchedule.mockResolvedValue({
    matched: true,
    providerUrl: "https://kitsu.io/anime/123",
    episodes: [{
      id: "episode-4",
      number: 4,
      title: "Next episode",
      airDate: "2026-12-03",
    }],
  });
  const user = userEvent.setup();

  render(<ScheduleScreen onBrowse={vi.fn()} />);
  expect(screen.getByText("1 title")).toBeTruthy();
  expect(await screen.findByText("Next: Thu, Dec 3")).toBeTruthy();
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(1);
  expect(mockAnimeSchedule.mock.calls[0][0]).toBe("https://anime3rb.com/titles/schedule-fixture");

  const toggle = screen.getByRole("button", {
    name: "Show release dates for Schedule Fixture",
  });
  await user.click(toggle);
  expect(await screen.findByText("Next episode")).toBeTruthy();
  expect(screen.getByText("Episode 4")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Source: Kitsu" }).getAttribute("href"))
    .toBe("https://kitsu.io/anime/123");
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole("button", {
    name: "Hide release dates for Schedule Fixture",
  }));
  await user.click(screen.getByRole("button", {
    name: "Show release dates for Schedule Fixture",
  }));
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(1);
});

it("explains when no verified schedule match exists", async () => {
  mockAnimeSchedule.mockResolvedValue({
    matched: false,
    providerUrl: null,
    episodes: [],
  });
  const user = userEvent.setup();

  render(<ScheduleScreen onBrowse={vi.fn()} />);
  await screen.findByText("No schedule");
  await user.click(screen.getByRole("button", {
    name: "Show release dates for Schedule Fixture",
  }));

  expect(await screen.findByText("No verified release schedule is available for this title."))
    .toBeTruthy();
});


it("shows a retryable schedule error and recovers", async () => {
  mockAnimeSchedule
    .mockRejectedValueOnce(new Error("Network unavailable"))
    .mockResolvedValueOnce({
      matched: true,
      providerUrl: null,
      episodes: [{
        id: "episode-5",
        number: 5,
        title: "Recovered episode",
        airDate: "2026-12-10",
      }],
    });
  const user = userEvent.setup();

  render(<ScheduleScreen onBrowse={vi.fn()} />);
  await user.click(screen.getByRole("button", {
    name: "Show release dates for Schedule Fixture",
  }));
  expect(await screen.findByRole("alert")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Recovered episode")).toBeTruthy();
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(2);
});

it("names the next release under the title once the dates are loaded", async () => {
  const now = new Date();
  const airDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0")).join("-");
  mockAnimeSchedule.mockResolvedValue({
    matched: true,
    providerUrl: null,
    episodes: [{ id: "today", number: 7, title: null, airDate }],
  });

  render(<ScheduleScreen onBrowse={vi.fn()} />);
  expect(await screen.findByText("Next: Today")).toBeTruthy();
});

it("loads a row without a tap only once it comes near the viewport", async () => {
  const viewport = stubViewport();
  mockAnimeSchedule.mockResolvedValue(upcoming);

  render(<ScheduleScreen onBrowse={vi.fn()} />);
  expect(screen.getByText("Show dates")).toBeTruthy();
  expect(mockAnimeSchedule).not.toHaveBeenCalled();

  viewport.show("Schedule Fixture");
  expect(await screen.findByText("Next: Thu, Dec 3")).toBeTruthy();
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(1);
});

it("runs no more than the limit of lookups at once", async () => {
  const viewport = stubViewport();
  watchlistState.extra = Array.from({ length: 6 }, (_, index) => animeRecord(index + 1));
  const pending = deferredSchedule();

  render(<ScheduleScreen onBrowse={vi.fn()} />);
  for (let index = 1; index <= 6; index += 1) viewport.show(`Queued ${index}`);
  viewport.show("Schedule Fixture");

  expect(mockAnimeSchedule).toHaveBeenCalledTimes(SCHEDULE_LOOKUP_LIMIT);
  expect(mockAnimeSchedule.mock.calls.map((call) => call[1])).toEqual(["Queued 1", "Queued 2", "Queued 3"]);

  await act(async () => { pending[0](upcoming); });
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(SCHEDULE_LOOKUP_LIMIT + 1);
  expect(mockAnimeSchedule.mock.calls[3][1]).toBe("Queued 4");

  await act(async () => { pending.slice(1).forEach((resolve) => resolve(upcoming)); });
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(7);
});

it("loads a tapped row at once, even when other lookups fill the limit", async () => {
  const viewport = stubViewport();
  watchlistState.extra = Array.from({ length: 4 }, (_, index) => animeRecord(index + 1));
  const pending = deferredSchedule();
  const user = userEvent.setup();

  render(<ScheduleScreen onBrowse={vi.fn()} />);
  for (let index = 1; index <= 4; index += 1) viewport.show(`Queued ${index}`);
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(SCHEDULE_LOOKUP_LIMIT);

  // Not visible yet: a tap starts it without waiting.
  expect(viewport.isObserved("Schedule Fixture")).toBe(true);
  await user.click(screen.getByRole("button", { name: "Show release dates for Schedule Fixture" }));
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(SCHEDULE_LOOKUP_LIMIT + 1);
  expect(mockAnimeSchedule.mock.lastCall?.[1]).toBe("Schedule Fixture");

  // A row waiting in the queue also starts at once when tapped.
  await user.click(screen.getByRole("button", { name: "Show release dates for Queued 4" }));
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(SCHEDULE_LOOKUP_LIMIT + 2);
  expect(mockAnimeSchedule.mock.lastCall?.[1]).toBe("Queued 4");

  // Finishing the others does not start Queued 4 a second time.
  await act(async () => { pending.forEach((resolve) => resolve(upcoming)); });
  expect(mockAnimeSchedule).toHaveBeenCalledTimes(SCHEDULE_LOOKUP_LIMIT + 2);
});
