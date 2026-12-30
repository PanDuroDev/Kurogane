import { describe, expect, it } from "vitest";
import tauriConfig from "../../src-tauri/tauri.conf.json";
import catalog from "./provider-catalog.json";
import { EMBEDDED_PLAYER_HOSTS } from "./embedded-player";
import { MEDIA_HOST_ALLOWLIST } from "./media-hosts";
import { withProviderHosts, type CspPolicy, type ProviderCatalog } from "./provider-csp";
import {
  defineProvider,
  PROVIDER_ADDRESSES,
  PROVIDER_CATEGORIES,
  PROVIDER_DEFINITIONS,
  type ProviderAddresses,
  type ProviderDefinition,
  type ProviderFacts,
} from "./provider-definitions";

const HOST = /^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/;

/** What is wrong with a provider's entry, in words; empty when all is well. */
function problems({ id, name, category, capabilities, catalogTypes, downloads, hosts, aliasHosts, mediaHosts }: ProviderDefinition): string[] {
  const has = (wrong: boolean, text: string) => (wrong ? [text] : []);
  const pages = [...hosts, ...aliasHosts];
  return [
    ...has(!/^[a-z0-9-]+$/.test(id), "the id is not a lowercase slug"),
    ...has(!name.trim(), "it has no name"),
    ...has(!PROVIDER_CATEGORIES.includes(category), "its category is unknown"),
    ...has((category === "Anime") !== capabilities.anime, "the category and the anime ability disagree"),
    ...has(!(capabilities.movies || capabilities.series || capabilities.anime), "it has nothing to watch"),
    ...has(!(capabilities.servers || capabilities.embeds), "it has no way to play"),
    ...has(!catalogTypes.length, "Browse has no type to ask it for"),
    ...has(!["servers", "links", "none"].includes(downloads), "its downloads are unknown"),
    ...has(!hosts.length, "it has no address"),
    ...has([...pages, ...mediaHosts.map((host) => host.replace(/^\*\./, ""))].some((host) => !HOST.test(host)), "a host is not a plain lowercase name"),
    ...has(new Set(pages).size !== pages.length, "a host is listed twice"),
  ];
}

/** What is wrong with how a provider reads its own title page's address. */
function addressProblems(definition: ProviderDefinition, titleUrl: string): string[] {
  const identity = definition.identityFromUrl(new URL(titleUrl));
  if (!identity) return ["its title page is not recognised"];
  const back = definition.urlFromMediaId(identity.mediaId);
  return [
    ...(identity.mediaId.startsWith(`${definition.id}:`) ? [] : ["the work id doesn't start with the provider's id"]),
    ...(back && definition.identityFromUrl(new URL(back))?.mediaId === identity.mediaId ? [] : ["the work id doesn't lead back to the title"]),
    ...(back && new URL(back).hostname === definition.hosts[0] ? [] : ["the title's link is not on its first host"]),
    ...(definition.urlFromMediaId("someone-else:1") === null ? [] : ["it takes another provider's work id"]),
  ];
}

describe("the provider catalogue", () => {
  it.each(PROVIDER_DEFINITIONS.map((definition) => [definition.id, definition] as const))("describes %s fully", (_id, definition) => {
    expect(problems(definition)).toEqual([]);
  });

  it("has the code that reads each provider's addresses, and no other", () => {
    expect(Object.keys(PROVIDER_ADDRESSES).sort()).toEqual(catalog.providers.map(({ id }) => id).sort());
  });

  it("keeps the ids saved items use", () => {
    // Adding one here is fine; changing or dropping one loses people's saved titles.
    // (CNo was dropped when its site shut down: see RETIRED_PROVIDERS.)
    expect(PROVIDER_DEFINITIONS.map(({ id }) => id))
      .toEqual(expect.arrayContaining(["anime3rb", "shahiid", "topcinema", "akwam", "arabseed", "wyn", "qesset", "youtube"]));
  });

  it("gives each player to one group, and only to providers it has", () => {
    const hosts = Object.values(catalog.embeds).flatMap((group) => group.hosts);
    expect(new Set(hosts).size).toBe(hosts.length);
    expect(hosts.filter((host) => !HOST.test(host))).toEqual([]);
    const ids = new Set(catalog.providers.map(({ id }) => id));
    for (const group of Object.values(catalog.embeds as ProviderCatalog["embeds"])) {
      if (group.provider) expect(ids).toContain(group.provider);
    }
  });

  it("names the players the webview lets into a frame", () => {
    const groups = Object.fromEntries(Object.entries(catalog.embeds).map(([group, { hosts }]) => [group, [...hosts].sort()]));
    const allowed = Object.fromEntries(Object.entries(EMBEDDED_PLAYER_HOSTS).map(([group, hosts]) => [group, [...hosts].sort()]));
    expect(allowed).toEqual(groups);
  });

  it.each(["csp", "devCsp"] as const)("matches the security policy (%s); run `npm run providers:csp` if not", (name) => {
    const policy: CspPolicy = tauriConfig.app.security[name];
    expect(policy).toEqual(withProviderHosts(catalog, policy));
  });

  it("lets the player load streams from the hosts the policy allows", () => {
    expect([...MEDIA_HOST_ALLOWLIST].sort()).toEqual(["anime3rb.com", "vid3rb.com"]);
  });
});

/** A site that doesn't exist, as docs/adding-a-provider.md adds one. */
const HARBOR_FACTS: ProviderFacts = {
  id: "harbor",
  name: "Harbor",
  category: "Movies and series",
  capabilities: { movies: true, series: true, anime: false, subtitles: false, servers: true, embeds: true },
  catalogTypes: ["movies", "series"],
  downloads: "servers",
  hosts: ["harbor.example"],
  aliasHosts: ["old-harbor.example"],
  mediaHosts: ["cdn.harbor.example"],
};
const HARBOR_ADDRESSES: ProviderAddresses = {
  identityFromUrl(url) {
    const work = url.pathname.match(/^\/(film|show)\/([a-z0-9-]+)\/?$/);
    return work && { mediaId: `harbor:${work[1]}:${work[2]}` };
  },
  urlFromMediaId(mediaId) {
    const work = mediaId.match(/^harbor:(film|show):([a-z0-9-]+)$/);
    return work && `https://harbor.example/${work[1]}/${work[2]}/`;
  },
};
const harbor = defineProvider(HARBOR_FACTS, HARBOR_ADDRESSES);
const HARBOR_TITLE = "https://harbor.example/show/paper-lanterns/";

describe("a made-up provider", () => {
  it("meets the same contract as the real ones", () => {
    expect(problems(harbor)).toEqual([]);
    expect(addressProblems(harbor, HARBOR_TITLE)).toEqual([]);
    expect(harbor.anime).toBe(false);
  });

  it("is refused when its entry contradicts itself", () => {
    expect(problems({ ...harbor, category: "Anime", aliasHosts: ["harbor.example"], hosts: ["https://harbor.example"] })).toEqual([
      "the category and the anime ability disagree",
      "a host is not a plain lowercase name",
    ]);
    expect(addressProblems({ ...harbor, urlFromMediaId: () => null }, HARBOR_TITLE)).toContain("the work id doesn't lead back to the title");
  });

  it("gets its players and streams into the policy, and out again", () => {
    const withHarbor: ProviderCatalog = {
      providers: [...catalog.providers, HARBOR_FACTS],
      embeds: { ...catalog.embeds, harbor: { provider: "harbor", hosts: ["player.harbor.example"] } },
    };
    const policy: CspPolicy = tauriConfig.app.security.csp;
    const added = withProviderHosts(withHarbor, policy);
    expect(added["frame-src"]).toBe(`${policy["frame-src"]} https://player.harbor.example`);
    expect(added["connect-src"]).toBe(`${policy["connect-src"]} https://cdn.harbor.example`);
    expect(withProviderHosts(catalog, added)).toEqual(policy);
  });
});
