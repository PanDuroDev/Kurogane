import { setRegisteredProviderIds } from "./provider-definitions";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_PROVIDER_ID,
  getSectionProvider,
  getSelectedProvider,
  isSearchProviderEnabled,
  resolveProvider,
  setSectionProvider,
  setSelectedProvider,
  subscribeProvider,
} from "./provider-selection";

describe("provider selection", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("defaults to Anime3rb", () => {
    expect(getSelectedProvider()).toBe(DEFAULT_PROVIDER_ID);
  });

  it("persists the selection and notifies subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeProvider(listener);

    setSelectedProvider("cno");

    expect(getSelectedProvider()).toBe("cno");
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    setSelectedProvider("anime3rb");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("lets an explicit provider override the stored selection", () => {
    setSelectedProvider("cno");
    expect(resolveProvider("anime3rb")).toBe("anime3rb");
    expect(resolveProvider()).toBe("cno");
  });

  it("reports an individual search provider setting independently of the all-off fallback", () => {
    expect(isSearchProviderEnabled("cno", [])).toBe(true);
    expect(isSearchProviderEnabled("cno", ["cno"])).toBe(false);
    expect(isSearchProviderEnabled("anime3rb", ["cno"])).toBe(true);
    expect(isSearchProviderEnabled("cno", ["anime3rb", "cno", "akwam"])).toBe(false);
  });
});

describe("the provider of each catalogue page", () => {
  beforeEach(() => localStorage.clear());

  it("keeps one for Anime and one for Movies & TV", () => {
    expect([getSectionProvider("anime"), getSectionProvider("movies")]).toEqual(["anime3rb", "topcinema"]);
    setSectionProvider("movies", "qesset");
    expect([getSectionProvider("anime"), getSectionProvider("movies")]).toEqual(["anime3rb", "qesset"]);
    // Not a provider of that page.
    setSectionProvider("anime", "akwam");
    expect(getSectionProvider("anime")).toBe("anime3rb");
  });

  it("starts Movies & TV on the provider chosen before the pages were separate", () => {
    setSelectedProvider("arabseed");
    expect([getSectionProvider("anime"), getSectionProvider("movies")]).toEqual(["anime3rb", "arabseed"]);
  });

  it("passes over a provider that is switched off in this run", () => {
    setSectionProvider("movies", "wyn");
    setRegisteredProviderIds(["anime3rb", "akwam"]);
    expect(getSectionProvider("movies")).toBe("akwam");
    setRegisteredProviderIds(null);
    expect(getSectionProvider("movies")).toBe("wyn");
  });
});
