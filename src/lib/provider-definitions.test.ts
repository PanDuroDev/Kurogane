import { describe, expect, it } from "vitest";
import { currentProviderUrl, PROVIDER_DEFINITIONS, providerDefinition, providerIdentityFromUrl } from "./provider-definitions";

/** One canonical title URL per provider; every provider must have one. */
const SAMPLE_TITLE_URLS: Record<string, string> = {
  anime3rb: "https://anime3rb.com/titles/one-piece",
  shahiid: "https://shahiid-anime.net/seasons/fool-night/",
  topcinema: "https://topcineema.co/series/fringe/",
  akwam: "https://akwam.ss/movie/11331/batman-knightfall-part-1-knightfall",
  arabseed: "https://myseed.tv/selary/%D9%85%D8%B3%D9%84%D8%B3%D9%84-fringe/",
  wyn: "https://wyn.ahwaktv.net/view-serie.php?name=khamsin-khamsin-series",
  pressplayz: "https://pressplayz.top/watch/tv-game-of-thrones-kitg0",
  qesset: "https://qesset.net/yeni-show/zahret-althalouth-kqvmt/",
  youtube: "https://www.youtube.com/playlist?list=PLg-BQoKldIxZpNKUPWnuVUcfpcNuZRK49",
};

describe("provider definitions", () => {
  it("have unique ids and never share a host", () => {
    const ids = PROVIDER_DEFINITIONS.map((definition) => definition.id);
    expect(new Set(ids).size).toBe(ids.length);
    const hosts = PROVIDER_DEFINITIONS.flatMap((definition) => [...definition.hosts, ...definition.aliasHosts]);
    expect(new Set(hosts).size).toBe(hosts.length);
  });

  it.each(PROVIDER_DEFINITIONS.map((definition) => definition.id))(
    "%s round-trips a title URL through its work id",
    (id) => {
      const sample = SAMPLE_TITLE_URLS[id];
      expect(sample, `add a sample title URL for ${id}`).toBeDefined();
      const identity = providerIdentityFromUrl(new URL(sample));
      expect(identity?.providerId).toBe(id);
      const url = providerDefinition(id)!.urlFromMediaId(identity!.mediaId);
      expect(url).not.toBeNull();
      expect(providerIdentityFromUrl(new URL(url!))?.mediaId).toBe(identity!.mediaId);
    },
  );

  it("ignore look-alike hosts, other ports and credentials", () => {
    for (const value of [
      "http://akwam.ss/movie/11331/x",
      "https://akwam.ss:8443/movie/11331/x",
      "https://user@akwam.ss/movie/11331/x",
      "https://evil-akwam.ss/movie/11331/x",
      "https://akwam.ss.evil.test/movie/11331/x",
    ]) {
      expect(providerIdentityFromUrl(new URL(value)), value).toBeNull();
    }
  });

  it("keep TopCinema titles the same whichever address the site is at", () => {
    expect(currentProviderUrl("https://web.topcineema.com/series/fringe/")).toBe("https://topcineema.co/series/fringe/");
    expect(currentProviderUrl("https://topcineema.info/series/fringe/")).toBe("https://topcineema.co/series/fringe/");
    expect(currentProviderUrl("https://topcineema.guru/fringe/")).toBe("https://topcineema.co/fringe/");
  });

  it("match Rust URL shapes for TopCinema, including reserved watch/list paths", () => {
    expect(providerIdentityFromUrl(new URL("https://topcineema.co/series/fringe/"))?.mediaId)
      .toBe("topcinema:series:fringe");
    for (const path of ["/watch/", "/list/", "/WATCH/", "/LIST/"]) {
      expect(providerIdentityFromUrl(new URL("https://topcineema.co" + path)), path).toBeNull();
    }
    expect(providerIdentityFromUrl(new URL("https://topcineema.co/SERIES/fringe/"))).toBeNull();
  });

  it("match the Rust ids for Akwam and ArabSeed", () => {
    expect(providerIdentityFromUrl(new URL("https://old.akwam.ss/series/6042"))?.mediaId).toBe("akwam:series:6042");
    expect(providerIdentityFromUrl(new URL("https://akwam.ss/episode/107015/show/ep-1"))?.mediaId).toBe("akwam:episode:107015");
    expect(providerIdentityFromUrl(new URL("https://akwam.ss/movies"))).toBeNull();
    expect(providerIdentityFromUrl(new URL("https://akwam.ss/movie/11807/a/b"))).toBeNull();
    expect(providerIdentityFromUrl(new URL("https://akwam.ss/MOVIE/11807/a"))).toBeNull();
    expect(providerIdentityFromUrl(new URL("https://akwam.ss/watch/186809/107015/show/ep-1"))?.mediaId)
      .toBe("akwam:episode:107015");
    expect(providerDefinition("akwam")!.urlFromMediaId("akwam:episode:107015"))
      .toBe("https://akwam.ss/episode/107015");
    expect(providerIdentityFromUrl(new URL("https://myseed.sbs/%D9%81%D9%8A%D9%84%D9%85-x/"))?.mediaId).toBe("arabseed:%d9%81%d9%8a%d9%84%d9%85-x");
    expect(providerIdentityFromUrl(new URL("https://myseed.tv/category/foreign-movies/"))).toBeNull();
    expect(providerIdentityFromUrl(new URL("https://myseed.tv/movies/"))).toBeNull();
  });

  it("match the Rust ids for YouTube", () => {
    const list = "PLg-BQoKldIxZpNKUPWnuVUcfpcNuZRK49";
    expect(providerIdentityFromUrl(new URL(`https://www.youtube.com/watch?v=cZeO_M8GL9A&list=${list}`))).toEqual({
      providerId: "youtube",
      mediaId: `youtube:${list}`,
      playbackItemId: `youtube:${list}:cZeO_M8GL9A`,
    });
    expect(providerIdentityFromUrl(new URL("https://www.youtube.com/watch?v=cZeO_M8GL9A"))).toBeNull();
    expect(providerIdentityFromUrl(new URL(`https://www.youtube.com/watch?v=cZeO_M8GL9A&list=${list}&t=5`))).toBeNull();
    expect(providerDefinition("youtube")!.urlFromMediaId("youtube:../../etc")).toBeNull();
  });

  it("match the Rust ids for Ahwak TV", () => {
    expect(
      providerIdentityFromUrl(new URL("https://wyn.ahwaktv.net/watch.php?vid=3E1d157ef"))?.mediaId,
    ).toBe("wyn:video:3E1d157ef");
    expect(
      providerIdentityFromUrl(new URL("https://wyn.ahwaktv.net/view-serie.php?name=khamsin-khamsin-series"))?.mediaId,
    ).toBe("wyn:series:khamsin-khamsin-series");
    expect(
      providerIdentityFromUrl(new URL("https://wyn.ahwaktv.net/view-serie.php?id=4889"))?.mediaId,
    ).toBe("wyn:series:id-4889");
    // The site's own pages now link to its newer address.
    expect(currentProviderUrl("https://tye.ahwaktv.net/view-serie.php?id=4889")).toBe(
      "https://wyn.ahwaktv.net/view-serie.php?id=4889",
    );
    expect(providerIdentityFromUrl(new URL("https://wyn.ahwaktv.net/watch.php?vid=3E1d157ef&page=2"))).toBeNull();
    expect(providerIdentityFromUrl(new URL("https://wyn.ahwaktv.net/view-serie.php?name=../../etc"))).toBeNull();
    // Arabic names, as `arabic_series_names_are_accepted_and_encoded` in wyn.rs.
    const arabic = providerIdentityFromUrl(new URL(
      "https://wyn.ahwaktv.net/view-serie.php?name=%d8%b2%d9%87%d8%b1%d8%a9-%d9%85%d8%af%d8%a8%d9%84%d8%ac",
    ));
    expect(arabic?.mediaId).toBe("wyn:series:%D8%B2%D9%87%D8%B1%D8%A9-%D9%85%D8%AF%D8%A8%D9%84%D8%AC");
    expect(providerDefinition("wyn")!.urlFromMediaId(arabic!.mediaId)).toBe(
      "https://wyn.ahwaktv.net/view-serie.php?name=%D8%B2%D9%87%D8%B1%D8%A9-%D9%85%D8%AF%D8%A8%D9%84%D8%AC",
    );
    expect(providerDefinition("wyn")!.urlFromMediaId("wyn:series:%2E%2E%2Fetc")).toBeNull();
    expect(providerDefinition("wyn")!.urlFromMediaId("wyn:series:%E0%A4%A")).toBeNull();
    expect(providerDefinition("wyn")!.urlFromMediaId("wyn:series:id-4889")).toBe(
      "https://wyn.ahwaktv.net/view-serie.php?id=4889",
    );
  });

  it("match the Rust ids for Qissat Eshq", () => {
    const pressplayz = (path: string) => providerIdentityFromUrl(new URL(`https://pressplayz.top${path}`));
    expect(pressplayz("/watch/tv-from-aw32e?season=2&episode=3")).toEqual({
      providerId: "pressplayz",
      mediaId: "pressplayz:tv:from-aw32e",
      playbackItemId: "pressplayz:tv:from-aw32e:season:2:episode:3",
    });
    // Its addresses keep apostrophes and accents.
    expect(pressplayz("/watch/movie-howl's-moving-castle-x9y83")?.mediaId).toBe("pressplayz:movie:howl's-moving-castle-x9y83");
    expect(pressplayz("/watch/movie-léon-ykcy7")?.mediaId).toBe("pressplayz:movie:l%C3%A9on-ykcy7");
    for (const path of ["/movies", "/watch-party", "/watch/dune", "/watch/movie-a/b", "/watch/tv-a?season=0&episode=1", "/watch/tv-a?season=1", "/watch/movie-a?season=1&episode=1"]) {
      expect(pressplayz(path), path).toBeNull();
    }
    expect(providerDefinition("pressplayz")!.urlFromMediaId("pressplayz:tv:../x")).toBeNull();
    expect(providerIdentityFromUrl(new URL("https://qesset.net/clarus/hercai-episode-1/"))?.mediaId)
      .toBe("qesset:episode:hercai-episode-1");
    expect(providerIdentityFromUrl(new URL("https://qesset.net/movies/mustang"))?.mediaId).toBe("qesset:movie:mustang");
    expect(providerIdentityFromUrl(new URL("https://qesset.net/movies/"))).toBeNull();
    expect(providerIdentityFromUrl(new URL("https://qesset.net/movies/mustang/extra/"))).toBeNull();
    expect(providerIdentityFromUrl(new URL("https://qesset.net/?s=x"))).toBeNull();
    expect(providerDefinition("qesset")!.urlFromMediaId("qesset:movie:mustang")).toBe("https://qesset.net/movies/mustang/");
    expect(providerDefinition("qesset")!.urlFromMediaId("qesset:episode:hercai-episode-1"))
      .toBe("https://qesset.net/clarus/hercai-episode-1/");
    expect(providerDefinition("qesset")!.urlFromMediaId("qesset:movie:../x")).toBeNull();
  });

  it("refuse work ids from another provider", () => {
    expect(providerDefinition("akwam")!.urlFromMediaId("topcinema:abc")).toBeNull();
    expect(providerDefinition("topcinema")!.urlFromMediaId("akwam:movie:1")).toBeNull();
    expect(providerDefinition("missing")).toBeUndefined();
  });
});

describe("links to a site that moved", () => {
  it("name the same work and get the current host", () => {
    for (const { id, hosts, aliasHosts } of PROVIDER_DEFINITIONS) {
      const sample = SAMPLE_TITLE_URLS[id];
      for (const alias of aliasHosts) {
        const old = sample.replace(hosts[0], alias);
        expect(currentProviderUrl(old), alias).toBe(sample);
        expect(providerIdentityFromUrl(new URL(old)), alias).toEqual(providerIdentityFromUrl(new URL(sample)));
      }
    }
  });

  it("keep the path as it was written", () => {
    expect(currentProviderUrl("https://topcineema.com/wp-content/uploads/a%D9%81%d9@@.jpg"))
      .toBe("https://topcineema.co/wp-content/uploads/a%D9%81%d9@@.jpg");
  });

  it("leave every other address alone", () => {
    for (const value of [
      "", "legacy", "https://topcineema.co/a/", "https://anime3rb.com/titles/one-piece",
      "http://topcineema.com/a/", "https://topcineema.com.evil.test/a/", "https://evil-topcineema.com/a/",
      "https://topcineema.com:8443/a/", "https://user@topcineema.com/a/",
    ]) expect(currentProviderUrl(value)).toBe(value);
  });

  it("reads every kind of Shahiid Anime page", () => {
    const shahiid = providerDefinition("shahiid")!;
    const id = (url: string) => providerIdentityFromUrl(new URL(url))?.mediaId ?? null;
    expect(id("https://shahiid-anime.net/seasonsDubbed/paper-harbor/")).toBe("shahiid:dubbed-season:paper-harbor");
    // The same Arabic slug, escaped in either case.
    expect(id("https://shahiid-anime.net/episodes/%D9%85-1/")).toBe("shahiid:episode:%d9%85-1");
    expect(shahiid.urlFromMediaId("shahiid:movie:quiet-tide")).toBe("https://shahiid-anime.net/anime/quiet-tide/");
    expect(shahiid.urlFromMediaId("shahiid:constructor:quiet-tide")).toBeNull();
    for (const path of ["anime/", "anime/page/2/", "seasons/?serie=1", "studio/someone/"]) {
      expect(id(`https://shahiid-anime.net/${path}`)).toBeNull();
    }
    expect(shahiid.isEpisode!("shahiid:dubbed-series:paper-harbor", "")).toBe(true);
    expect(shahiid.isEpisode!("shahiid:season:paper-harbor", "")).toBe(false);
  });
});
