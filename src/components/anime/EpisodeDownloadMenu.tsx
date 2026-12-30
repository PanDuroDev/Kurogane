import { useEffect, useState } from "react";
import { anime as fetchAnime, type Anime, type Episode } from "../../lib/api";
import {
  canDownloadEpisode,
  downloadEpisode,
  episodeDownloadOptions,
  removeEpisode,
  useEpisodeDownloads,
  type EpisodeDownloadOption,
} from "../../lib/episode-downloads";
import { episodeNumber } from "../../lib/episode-url";
import { movieEpisode } from "../../lib/title-video";
import { providerIdFromUrl } from "../../lib/media-identity";
import { ContextMenu, type ContextMenuItem, type ContextMenuPoint } from "../../ui/ContextMenu";
import { qualityItems } from "./EpisodeDownloadButton";
import { knownProvider } from "../../lib/provider-definitions";
import { errorText } from "../../lib/text";
import { t } from "../../lib/i18n";

/** What a card doesn't know: its title's details, kept with the file, and the qualities. */
async function loadChoices(url: string, titleUrl: string) {
  const [anime, options] = await Promise.all([fetchAnime(titleUrl), episodeDownloadOptions(url)]);
  return { anime, episode: episodeOf(anime, url), options };
}

function episodeOf(anime: Anime, url: string): Episode {
  const listed = anime.episodes.find((entry) => entry.url === url);
  if (listed) return listed;
  const movie = movieEpisode(anime);
  if (movie?.url === url) return movie;
  if (!knownProvider(providerIdFromUrl(url))?.episodeUrlNamesTitle) throw new Error("This episode is no longer listed. Open its title to download it.");
  const number = episodeNumber(url);
  return { number, name: t("Episode {number}", { number }), url };
}

/** The menu lines for an episode's download: none while it downloads. */
export function useDownloadItems(url: string, onChoose: () => void): ContextMenuItem[] {
  const { saved, jobs, ready } = useEpisodeDownloads();
  if (!ready || !canDownloadEpisode(url)) return [];
  const kept = saved.find((entry) => entry.episode.url === url);
  // A file that can't be deleted stays on the Downloads page, where it can be tried again.
  if (kept) return [{ label: t("Remove download"), icon: "delete", destructive: true, onSelect: () => void removeEpisode(kept).catch(() => undefined) }];
  const job = jobs.find((entry) => entry.episode.url === url);
  if (!job) return [{ label: t("Download"), icon: "download", keepOpen: true, onSelect: onChoose }];
  if (job.status !== "failed") return [];
  return [{ label: t("Try the download again"), icon: "download", onSelect: () => void downloadEpisode(job.anime, job.episode, job.res) }];
}

/** Asks a card's episode for its qualities, where the card's menu was. */
export default function EpisodeDownloadMenu({ url, titleUrl, at, onClose }: {
  url: string;
  titleUrl: string;
  at: ContextMenuPoint;
  onClose: () => void;
}) {
  const [choices, setChoices] = useState<{ anime: Anime; episode: Episode; options: EpisodeDownloadOption[] } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let closed = false;
    loadChoices(url, titleUrl).then(
      (loaded) => { if (!closed) setChoices(loaded); },
      (reason) => { if (!closed) setError(errorText(reason)); },
    );
    return () => { closed = true; };
  }, [url, titleUrl]);

  return (
    <ContextMenu
      {...at}
      label={t("Download quality")}
      title={t("Download quality")}
      note={error || (choices ? undefined : t("Loading qualities…"))}
      items={choices ? qualityItems(choices.options, (res) => void downloadEpisode(choices.anime, choices.episode, res)) : []}
      onClose={onClose}
    />
  );
}
