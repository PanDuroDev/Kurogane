import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { anime, episode, search } from "./api";
import { normalizeMediaIdentity } from "./media-identity";
import { providerSection, retiredProviderNotice } from "./provider-definitions";
import { setExcludedSearchProviders } from "./provider-selection";

// CNo (cno.to) was removed when its site shut down. People still have its
// titles in Favorites, History and Continue watching from older versions.
describe("a provider that was removed", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValue(undefined);
  });

  it("is named by its id or by its page's host", () => {
    expect(retiredProviderNotice("cno")).toContain("CNo is no longer available");
    expect(retiredProviderNotice(" CNO ")).toContain("CNo is no longer available");
    expect(retiredProviderNotice(undefined, "https://cno.to/movie/414906")).toContain("CNo");
    expect(retiredProviderNotice(undefined, "https://www.cno.to/tv/1/1/1")).toContain("CNo");
    expect(retiredProviderNotice("topcinema", "https://topcineema.co/series/fringe/")).toBeNull();
    expect(retiredProviderNotice(undefined, "https://evilcno.to/movie/1")).toBeNull();
    expect(retiredProviderNotice(undefined, "not a url")).toBeNull();
    expect(retiredProviderNotice("toString")).toBeNull();
  });

  it("keeps its saved items' identity and their Movies section", () => {
    expect(normalizeMediaIdentity({ providerId: "cno", mediaId: "cno:movie:414906" }, "https://cno.to/movie/414906"))
      .toEqual({ providerId: "cno", mediaId: "cno:movie:414906" });
    expect(providerSection("cno")).toBe("movies");
  });

  it("says why a saved title or episode can't open, without asking Rust", async () => {
    await expect(anime("https://cno.to/movie/414906", "cno")).rejects.toThrow("CNo is no longer available");
    await expect(anime("https://cno.to/tv/2287")).rejects.toThrow("CNo is no longer available");
    await expect(episode("https://cno.to/tv/2287/1/1", "cno")).rejects.toThrow("CNo is no longer available");
    const asked = vi.mocked(invoke).mock.calls.map(([command]) => command);
    expect(asked).not.toContain("anime");
    expect(asked).not.toContain("episode");
  });

  it("is ignored in a saved search setting", async () => {
    setExcludedSearchProviders(["cno"]);
    vi.mocked(invoke).mockResolvedValue([]);
    await expect(search("Fixture", "anime3rb")).resolves.toEqual([]);
    expect(invoke).toHaveBeenCalledWith("search", { query: "Fixture", provider: "anime3rb" });
  });
});
