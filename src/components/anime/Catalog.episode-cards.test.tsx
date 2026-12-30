import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Anime, Card } from "../../lib/api";
import { readPersonalLibrary, removePersonalLibraryRecord } from "../../lib/personal-library";
import { setRegisteredProviderIds } from "../../lib/provider-definitions";
import { fireEvent } from "@testing-library/react";
import { act, render, screen, userEvent, waitFor } from "../../test/test-utils";

const api = vi.hoisted(() => ({ anime: vi.fn() }));

vi.mock("../../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/api")>();
  return { ...actual, anime: api.anime };
});
vi.mock("../Img", () => ({
  Img: ({ src }: { src?: string }) => <span>{src || "missing artwork"}</span>,
}));

import { loadRegisteredProviders, reconcileProviderSelection, resetProviderRegistryCache } from "../../lib/api";
import Toasts from "../Toasts";
import { CardGrid } from "./Catalog";

const qessetEpisode: Card = {
  name: "Hercai episode 1",
  url: "https://qesset.net/clarus/hercai-episode-1/",
  image: "episode.webp",
  providerId: "qesset",
  mediaId: "qesset:episode:hercai-episode-1",
};

const parent: Anime = {
  id: "qesset:series:hercai",
  provider: "qesset",
  kind: "series",
  name: "Hercai",
  url: "https://qesset.net/yeni-show/hercai/",
  image: "hercai.webp",
  description: "",
  genres: [],
  episodes: [],
};

function cardButton(name: string): HTMLButtonElement {
  const button = screen.getByText(name, { exact: true }).closest("button");
  if (!button) throw new Error("Expected the card button");
  return button as HTMLButtonElement;
}

beforeEach(() => {
  for (const entry of readPersonalLibrary()) removePersonalLibraryRecord(entry.url);
  localStorage.clear();
  api.anime.mockReset();
});

afterEach(() => {
  setRegisteredProviderIds(null);
  resetProviderRegistryCache();
  vi.mocked(invoke).mockReset();
});

describe("episode cards", () => {
  it("opens an episode card at once without asking the provider for its series", async () => {
    api.anime.mockReturnValue(new Promise(() => {}));
    const open = vi.fn();
    render(<CardGrid items={[qessetEpisode]} open={open} />);

    await userEvent.click(await screen.findByText(qessetEpisode.name, { exact: true }));

    expect(open).toHaveBeenCalledWith(qessetEpisode.url);
    expect(api.anime).not.toHaveBeenCalled();
  });

  it("saves the series an episode belongs to, showing that it is busy", async () => {
    let answer: (value: Anime) => void = () => {};
    api.anime.mockReturnValue(new Promise<Anime>((resolve) => { answer = resolve; }));
    render(<CardGrid items={[qessetEpisode]} open={vi.fn()} />);

    await userEvent.click(await screen.findByRole("button", { name: "Add to Watchlist" }));
    const busy = screen.getByRole("button", { name: "Finding the series" });
    expect((busy as HTMLButtonElement).disabled).toBe(true);

    await act(async () => answer(parent));
    await waitFor(() => expect(readPersonalLibrary().map((entry) => entry.url)).toEqual([parent.url]));
    expect(screen.getByRole("button", { name: "Remove from Watchlist" })).toBeTruthy();
  });

  it("shows an error and saves nothing when the series lookup fails", async () => {
    api.anime.mockRejectedValue(new Error("offline"));
    render(<><CardGrid items={[qessetEpisode]} open={vi.fn()} /><Toasts /></>);

    await userEvent.click(await screen.findByRole("button", { name: "Add to Watchlist" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't find this episode's series");
    expect(readPersonalLibrary()).toEqual([]);
    expect(screen.getByRole("button", { name: "Add to Watchlist" })).toBeTruthy();
  });

  it("shows an error when the menu cannot find the series", async () => {
    api.anime.mockRejectedValue(new Error("offline"));
    render(<><CardGrid items={[qessetEpisode]} open={vi.fn()} /><Toasts /></>);
    await screen.findByText(qessetEpisode.name, { exact: true });

    fireEvent.contextMenu(cardButton(qessetEpisode.name));

    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't find this episode's series");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(readPersonalLibrary()).toEqual([]);
  });
});

describe("the provider registry", () => {
  it("is requested once per run and grids re-render when it arrives", async () => {
    let answer: (value: unknown) => void = () => {};
    const registry = new Promise((resolve) => { answer = resolve; });
    vi.mocked(invoke).mockImplementation(async (command: string) =>
      command === "provider_registry" ? registry : undefined);
    const akwamCard: Card = { name: "Akwam Fixture", url: "https://example.invalid/akwam", image: "", providerId: "akwam" };

    render(<>
      <CardGrid items={[akwamCard]} open={vi.fn()} />
      <CardGrid items={[{ ...akwamCard, name: "Second grid" }]} open={vi.fn()} />
    </>);
    await screen.findByText("Akwam Fixture", { exact: true });
    expect(cardButton("Akwam Fixture").disabled).toBe(false);

    // App start-up, plus StrictMode running it twice.
    const startUp = Promise.all([reconcileProviderSelection(), loadRegisteredProviders(), loadRegisteredProviders()]);
    await act(async () => {
      answer([{ id: "anime3rb", name: "Anime3rb" }]);
      await startUp;
    });

    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === "provider_registry")).toHaveLength(1);
    expect(cardButton("Akwam Fixture").disabled).toBe(true);
    expect(cardButton("Second grid").disabled).toBe(true);
  });
});
