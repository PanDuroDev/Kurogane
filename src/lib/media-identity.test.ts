import { describe, expect, it } from "vitest";
import { isOpenableProvider, mediaIdentityFromUrl, providerIdFromUrl } from "./media-identity";
import { providerDefinition, setRegisteredProviderIds } from "./provider-definitions";

describe("mediaIdentityFromUrl", () => {
  it("keeps a CNo link, from before CNo was removed, as a legacy row", () => {
    expect(mediaIdentityFromUrl("https://cno.to/movie/969681")).toEqual({
      providerId: "legacy",
      mediaId: "legacy:https://cno.to/movie/969681",
      playbackItemId: "legacy-item:https://cno.to/movie/969681",
    });
    expect(providerIdFromUrl("https://cno.to/movie/969681")).toBeNull();
  });
});

describe("TopCinema identity", () => {
  it("names TopCinema posts and series like the Rust adapter", async () => {
    const { providerIdFromUrl } = await import("./media-identity");
    const { providerUrlFromMediaId } = await import("./routes");
    const movie = "https://topcineema.co/%d9%81%d9%8a%d9%84%d9%85-toy-story-2014/";
    expect(mediaIdentityFromUrl(movie)).toEqual({
      providerId: "topcinema",
      mediaId: "topcinema:%d9%81%d9%8a%d9%84%d9%85-toy-story-2014",
    });
    expect(mediaIdentityFromUrl("https://topcineema.co/series/death-inc/").mediaId)
      .toBe("topcinema:series:death-inc");
    expect(providerUrlFromMediaId("topcinema", "topcinema:series:death-inc"))
      .toBe("https://topcineema.co/series/death-inc/");
    expect(providerUrlFromMediaId("topcinema", "topcinema:%d9%81%d9%8a%d9%84%d9%85-toy-story-2014"))
      .toBe(movie);
    expect(providerIdFromUrl(movie)).toBe("topcinema");
    expect(providerIdFromUrl("https://topcineema.co/movies/")).toBeNull();
    expect(providerIdFromUrl("https://evil.example/x/")).toBeNull();
  });
});

describe("provider availability", () => {
  it("uses the runtime Rust registry without losing an unavailable provider's saved identity", () => {
    const url = "https://akwam.ss/movie/11331/batman-knightfall-part-1-knightfall";
    const mediaId = mediaIdentityFromUrl(url).mediaId;
    expect(mediaId.startsWith("akwam:")).toBe(true);
    try {
      setRegisteredProviderIds(["anime3rb"]);
      expect(isOpenableProvider("akwam")).toBe(false);
      expect(providerIdFromUrl(url)).toBeNull();
      expect(mediaIdentityFromUrl(url).mediaId).toBe(mediaId);
      expect(providerDefinition("akwam")).toBeUndefined();

      setRegisteredProviderIds(["anime3rb", "akwam"]);
      expect(isOpenableProvider("akwam")).toBe(true);
      expect(providerIdFromUrl(url)).toBe("akwam");
    } finally {
      setRegisteredProviderIds(null);
    }
  });
});
