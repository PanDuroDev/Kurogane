import { beforeEach, expect, it, vi } from "vitest";
import { animeSchedule } from "../lib/api";
import ScheduleScreen from "./ScheduleScreen";
import { render, screen, userEvent } from "../test/test-utils";

vi.mock("../lib/use-personal-library", () => ({
  useWatchlist: () => [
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
});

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

  await user.click(screen.getByRole("button", { name: "Retry" }));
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
