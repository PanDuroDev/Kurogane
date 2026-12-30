import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reconcileProviderSelection, resetProviderRegistryCache } from "./api";
import { getSelectedProvider, setSelectedProvider } from "./provider-selection";

describe("reconcileProviderSelection", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.mocked(invoke).mockReset();
    resetProviderRegistryCache();
  });

  it("falls back to Anime3rb when the saved provider is gone", async () => {
    setSelectedProvider("cno");
    vi.mocked(invoke).mockResolvedValue([{ id: "anime3rb", name: "Anime3rb" }]);
    await reconcileProviderSelection();
    expect(getSelectedProvider()).toBe("anime3rb");
  });

  it("keeps a provider that is still registered", async () => {
    setSelectedProvider("akwam");
    vi.mocked(invoke).mockResolvedValue([
      { id: "anime3rb", name: "Anime3rb" },
      { id: "akwam", name: "Akwam" },
    ]);
    await reconcileProviderSelection();
    expect(getSelectedProvider()).toBe("akwam");
  });
});
