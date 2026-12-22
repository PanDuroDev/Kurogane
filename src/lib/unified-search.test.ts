import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Card } from "./api";
import { providerProblem, searchOneProvider, useUnifiedSearch, type SearchFunction } from "./unified-search";
import {
  getExcludedSearchProviders,
  searchedProviders,
  setExcludedSearchProviders,
  withProviderSearched,
} from "./provider-selection";
import { providerDisplayName } from "./provider-definitions";

const card = (name: string, url: string): Card => ({ name, url, image: "" });

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe("searchOneProvider", () => {
  it("turns an answer, a failure and a timeout into the provider's state", async () => {
    await expect(searchOneProvider("q", "a", 1000, async () => [card("A", "a1")]))
      .resolves.toEqual({ status: "success", cards: [card("A", "a1")] });
    await expect(searchOneProvider("q", "a", 1000, async () => { throw new Error("blocked"); }))
      .resolves.toEqual({ status: "error", message: "blocked" });
    await expect(searchOneProvider("q", "a", 1000, () => Promise.reject("raw text")))
      .resolves.toEqual({ status: "error", message: "raw text" });
    // A function that throws before returning a promise is a failure too.
    await expect(searchOneProvider("q", "a", 1000, (() => { throw new Error("sync"); }) as SearchFunction))
      .resolves.toEqual({ status: "error", message: "sync" });

    vi.useFakeTimers();
    const hung = searchOneProvider("q", "a", 500, () => new Promise(() => {}));
    await vi.advanceTimersByTimeAsync(501);
    await expect(hung).resolves.toEqual({ status: "timeout" });
  });
});

describe("useUnifiedSearch", () => {
  const targets = [{ id: "fast", name: "Fast" }, { id: "slow", name: "Slow" }, { id: "broken", name: "Broken" }];

  it("publishes each provider as it answers and never lets one block the rest", async () => {
    let finishSlow!: (cards: Card[]) => void;
    const run = vi.fn<SearchFunction>((_query, id) => {
      if (id === "fast") return Promise.resolve([card("Naruto", "f1")]);
      if (id === "broken") return Promise.reject(new Error("down"));
      return new Promise((resolve) => { finishSlow = resolve; });
    });
    const { result } = renderHook(() => useUnifiedSearch("naruto", targets, { run }));

    await waitFor(() => expect(result.current.groups).toHaveLength(1));
    expect(result.current.done).toBe(false);
    await waitFor(() => expect(result.current.failed.map((entry) => entry.providerId)).toEqual(["broken"]));
    expect(providerProblem(result.current.failed[0])).toBe("Broken could not be searched.");

    finishSlow([card("Naruto", "s1")]);
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(result.current.groups).toHaveLength(1);
    expect(result.current.groups[0].options.map((option) => option.providerId)).toEqual(["fast", "slow"]);
  });

  it("retries only the providers that failed", async () => {
    let brokenUp = false;
    const run = vi.fn<SearchFunction>((_query, id) => (id === "broken" && !brokenUp
      ? Promise.reject(new Error("down"))
      : Promise.resolve([card(`${id} title`, id)])));
    const { result } = renderHook(() => useUnifiedSearch("x", targets, { run }));
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(result.current.failed).toHaveLength(1);

    brokenUp = true;
    run.mockClear();
    result.current.retry();
    await waitFor(() => expect(result.current.failed).toHaveLength(0));
    expect(run.mock.calls).toEqual([["x", "broken"]]);
    expect(result.current.groups).toHaveLength(3);
  });

  it("drops answers for a query that is no longer on screen", async () => {
    const pending = new Map<string, (cards: Card[]) => void>();
    const run: SearchFunction = (query) => new Promise((resolve) => { pending.set(query, resolve); });
    const one = [{ id: "fast", name: "Fast" }];
    const { result, rerender } = renderHook(({ query }) => useUnifiedSearch(query, one, { run }), {
      initialProps: { query: "old" },
    });
    await waitFor(() => expect(pending.has("old")).toBe(true));
    rerender({ query: "new" });
    await waitFor(() => expect(pending.has("new")).toBe(true));
    pending.get("old")?.([card("Old", "o1")]);
    pending.get("new")?.([card("New", "n1")]);
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(result.current.groups.map((group) => group.primary.card.name)).toEqual(["New"]);
  });

  it("asks only the providers that may have more, when a search grows", async () => {
    // YouTube's search looks through a list in the app, so its answer is complete.
    const two = [{ id: "youtube", name: "YouTube" }, { id: "akwam", name: "Akwam" }];
    const run = vi.fn<SearchFunction>((query, id) => Promise.resolve(
      [card("Captain Tsubasa", `${id}1`), card("Capeta", `${id}2`), card("Captain Harlock", `${id}3`)]
        .filter((entry) => id === "youtube" || query === "cap" || entry.name.includes("Harlock"))));
    const { result, rerender } = renderHook(({ query }) => useUnifiedSearch(query, two, { run }), { initialProps: { query: "cap" } });
    await waitFor(() => expect(result.current.done).toBe(true));
    run.mockClear();

    rerender({ query: "captain" });
    // The very first render has the titles that still match.
    expect(result.current.groups.map((group) => group.primary.card.name)).toEqual(["Captain Tsubasa", "Captain Harlock"]);
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(run.mock.calls).toEqual([["captain", "akwam"]]);
    // Akwam's page listed only one of them this time; the other keeps its place.
    expect(result.current.groups.map((group) => group.primary.card.name)).toEqual(["Captain Tsubasa", "Captain Harlock"]);
  });

  it("keeps titles on screen in place when more are found", async () => {
    let finish!: (cards: Card[]) => void;
    const run: SearchFunction = (_query, id) => (id === "slow"
      ? new Promise((resolve) => { finish = resolve; })
      : Promise.resolve([card("Naruto One", "f1"), card("Naruto Two", "f2")]));
    const { result } = renderHook(() => useUnifiedSearch("naruto", [targets[1], targets[0]], { run }));
    await waitFor(() => expect(result.current.groups).toHaveLength(2));
    act(() => finish([card("Naruto Zero", "s0"), card("Naruto Two", "s2")]));
    await waitFor(() => expect(result.current.done).toBe(true));
    expect(result.current.groups.map((group) => group.primary.card.name)).toEqual(["Naruto One", "Naruto Two", "Naruto Zero"]);
  });

  it("still shows known titles when a provider fails", async () => {
    const one = [{ id: "a", name: "A" }];
    const run: SearchFunction = (query) => (query === "mo" ? Promise.resolve([card("Monster", "m1")]) : Promise.reject(new Error("down")));
    const { result, rerender } = renderHook(({ query }) => useUnifiedSearch(query, one, { run }), { initialProps: { query: "mo" } });
    await waitFor(() => expect(result.current.done).toBe(true));
    rerender({ query: "mon" });
    await waitFor(() => expect(result.current.failed).toHaveLength(1));
    expect(result.current.groups).toHaveLength(1);
  });

  it("uses a late answer to a shorter search for the longer one on screen", async () => {
    const pending = new Map<string, (cards: Card[]) => void>();
    const run: SearchFunction = (query) => new Promise((resolve) => { pending.set(query, resolve); });
    const one = [{ id: "a", name: "A" }];
    const { result, rerender } = renderHook(({ query }) => useUnifiedSearch(query, one, { run }), { initialProps: { query: "mo" } });
    await waitFor(() => expect(pending.has("mo")).toBe(true));
    rerender({ query: "mon" });
    await waitFor(() => expect(pending.has("mon")).toBe(true));
    pending.get("mo")?.([card("Mob Psycho", "m1"), card("Monster", "m2")]);
    await waitFor(() => expect(result.current.groups.map((group) => group.primary.card.name)).toEqual(["Monster"]));
    expect(result.current.done).toBe(false);
  });

  it("searches nothing for an empty query, while disabled or before targets load", () => {
    const run = vi.fn<SearchFunction>(() => Promise.resolve([]));
    renderHook(() => useUnifiedSearch("  ", targets, { run }));
    renderHook(() => useUnifiedSearch("x", targets, { run, enabled: false }));
    renderHook(() => useUnifiedSearch("x", null, { run }));
    expect(run).not.toHaveBeenCalled();
  });
});

describe("search provider settings", () => {
  const entries = [{ id: "anime3rb" }, { id: "cno" }, { id: "akwam" }];

  it("search every registered provider unless switched off, and never none", () => {
    expect(searchedProviders(entries, []).map((entry) => entry.id)).toEqual(["anime3rb", "cno", "akwam"]);
    expect(searchedProviders(entries, ["cno"]).map((entry) => entry.id)).toEqual(["anime3rb", "akwam"]);
    expect(searchedProviders(entries, ["anime3rb", "cno", "akwam"]).map((entry) => entry.id)).toEqual(["anime3rb", "cno", "akwam"]);
  });

  it("switch from what search really uses and keep unknown ids", () => {
    expect(withProviderSearched(entries, ["gone"], "cno", false)).toEqual(["gone", "cno"]);
    expect(withProviderSearched(entries, ["cno"], "cno", true)).toEqual([]);
    // Everything off means everything is searched; switching one off leaves the others on.
    expect(withProviderSearched(entries, ["anime3rb", "cno", "akwam"], "akwam", false)).toEqual(["akwam"]);
  });

  it("store the list and ignore broken storage", () => {
    setExcludedSearchProviders(["cno", " cno ", "akwam"]);
    expect(getExcludedSearchProviders()).toEqual(["akwam", "cno"]);
    localStorage.setItem("anime3rb.search.excluded-providers", "{not json");
    expect(getExcludedSearchProviders()).toEqual([]);
    localStorage.setItem("anime3rb.search.excluded-providers", JSON.stringify([1, "", "cno"]));
    expect(getExcludedSearchProviders()).toEqual(["cno"]);
  });

  it("name providers from the registry, then this build, then the id", () => {
    expect(providerDisplayName("cno", [{ id: "cno", name: "CNo Live" }])).toBe("CNo Live");
    expect(providerDisplayName("arabseed")).toBe("ArabSeed");
    expect(providerDisplayName("future")).toBe("future");
  });
});
