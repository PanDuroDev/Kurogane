import { canonicalAnimeUrlFromEpisode } from "./continue-watching";
import { knownProvider } from "./provider-definitions";

export const episodeNumber = (url: string) =>
  Number(url.split("/").pop() || 0);

export const animeUrlForEpisode = (episodeUrl: string) =>
  canonicalAnimeUrlFromEpisode(episodeUrl) ??
  episodeUrl.replace("/episode/", "/titles/").replace(/\/[^/]+$/, "");

/** Whether a saved episode's own address holds its title and number. One without a provider is from when the app had only Anime3rb. */
export const episodeNamesTitle = ({ providerId }: { providerId?: string }) =>
  !providerId || knownProvider(providerId)?.episodeUrlNamesTitle === true;
