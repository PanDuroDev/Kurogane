import { beforeEach, expect, it, vi } from "vitest";
import { animeSchedule } from "../lib/api";
import { localDateKey } from "../lib/air-dates";
import { render, screen, userEvent, waitFor } from "../test/test-utils";
import LibraryScreen from "./LibraryScreen";

const saved = (url: string, name: string, providerId: string, lists: string[]) => ({ url, name, image: "", providerId, lists, addedAt: 1, updatedAt: 1 });
const entries = vi.hoisted(() => ({ all: [] as { lists: string[] }[] }));
vi.mock("../lib/use-personal-library", () => ({
  usePersonalLibrary: () => ({ entries: entries.all }),
  useWatchlist: () => entries.all,
}));
vi.mock("../lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("../lib/api")>(),
  animeSchedule: vi.fn(),
}));

const mockSchedule = vi.mocked(animeSchedule);
const items = [
  { destination: "schedule", label: "Schedule", icon: "calendar" as const },
  { destination: "watchlist", label: "Watchlist", icon: "bookmark" as const },
];
const airs = (number: number, airDate: string) =>
  ({ matched: true, providerUrl: null, episodes: [{ id: `e${number}`, number, title: null, airDate }] }) as unknown as Awaited<ReturnType<typeof animeSchedule>>;

beforeEach(() => {
  mockSchedule.mockReset();
  entries.all = [
    saved("https://anime3rb.com/titles/later", "Later Show", "anime3rb", ["watchlist"]),
    saved("https://anime3rb.com/titles/today", "Today Show", "anime3rb", ["watchlist"]),
    saved("https://anime3rb.com/titles/broken", "Broken Show", "anime3rb", ["watchlist"]),
    saved("https://topcineema.co/sample-film/", "Sample Film", "topcinema", ["watchlist"]),
  ];
});

it("counts what is saved and lists the next episodes, soonest first", async () => {
  mockSchedule.mockImplementation(async (url) => {
    if (url.endsWith("broken")) throw new Error("No answer");
    return url.endsWith("today") ? airs(4, localDateKey()) : airs(9, "2999-01-02");
  });
  const onOpenTitle = vi.fn();
  render(<LibraryScreen items={items} onOpen={vi.fn()} onOpenTitle={onOpenTitle} />);

  expect(screen.getByRole("button", { name: /^Watchlist/ }).textContent).toContain("4 titles");
  expect(await screen.findByRole("heading", { name: "Airing next" })).toBeTruthy();
  const rows = screen.getAllByRole("button", { name: /Show/ });
  expect(rows.map((row) => row.textContent)).toEqual([expect.stringMatching(/Today ShowEpisode 4Today$/), expect.stringMatching(/Later ShowEpisode 9/)]);
  // Films have no schedule to ask about.
  expect(mockSchedule).toHaveBeenCalledTimes(3);
  await userEvent.click(rows[0]);
  expect(onOpenTitle).toHaveBeenCalledWith("https://anime3rb.com/titles/today");
});

it("leaves the section out when nothing is due", async () => {
  mockSchedule.mockResolvedValue({ matched: false, providerUrl: null, episodes: [] });
  render(<LibraryScreen items={items} onOpen={vi.fn()} onOpenTitle={vi.fn()} />);
  await waitFor(() => expect(mockSchedule).toHaveBeenCalledTimes(3));
  expect(screen.queryByRole("heading", { name: "Airing next" })).toBeNull();
});
