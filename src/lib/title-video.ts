import type { Anime, Episode } from "./api";
import { canonicalWorkIdFromMetadata, type ProgressIdentityFields } from "./media-identity";
import { DEFAULT_PROVIDER_ID } from "./provider-selection";

/** A film's one video, as an episode, or null for a title with a list of episodes (or a film with nothing to play yet). */
export function movieEpisode(data: Anime): Episode | null {
  if (data.kind !== "movie") return null;
  const item = data.playbackItem;
  return item ? { id: item.id, number: item.number, name: item.title, url: item.url } : data.episodes[0] ?? null;
}

/** What a watched video is saved with, so the title it belongs to is found again. */
export function progressIdentityFor(data: Anime, item: { id?: string; url: string }): ProgressIdentityFields {
  const providerId = data.provider ?? DEFAULT_PROVIDER_ID;
  return {
    providerId,
    mediaId: data.id ?? providerId + ":" + data.url,
    canonicalWorkId: canonicalWorkIdFromMetadata(data.metadata),
    playbackItemId: item.id ?? providerId + ":" + item.url,
    mediaUrl: data.url,
  };
}
