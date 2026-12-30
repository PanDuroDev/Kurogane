import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Anime, Episode } from "../../lib/api";
import {
  canDownloadEpisode,
  downloadEpisode,
  episodeDownloadOptions,
  qualityLabel,
  useEpisodeDownloads,
  type EpisodeDownloadOption,
} from "../../lib/episode-downloads";
import { formatBytes } from "../../lib/update";
import { ContextMenu, type ContextMenuItem, type ContextMenuPoint } from "../../ui/ContextMenu";
import { Icon } from "../../ui/Icon";
import { errorText } from "../../lib/text";
import { notify } from "../../lib/toasts";
import { isRtl, said, t } from "../../lib/i18n";

/** A menu line for each quality the episode can be kept in. */
export const qualityItems = (options: EpisodeDownloadOption[], choose: (res: number) => void): ContextMenuItem[] =>
  options.map((option) => ({
    label: option.size ? `${qualityLabel(option.res)} · ${formatBytes(option.size)}` : qualityLabel(option.res),
    icon: "download",
    onSelect: () => choose(option.res),
  }));

/**
 * Keeps the episode for offline: asks for a quality, then a ring fills while
 * it arrives. Removing is on the Downloads page.
 */
export default function EpisodeDownloadButton({ anime, episode }: { anime: Anime; episode: Episode }) {
  const { saved, jobs } = useEpisodeDownloads();
  const [menu, setMenu] = useState<(ContextMenuPoint & { options: EpisodeDownloadOption[] }) | null>(null);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = useRef(episode.url);
  current.current = episode.url;
  useEffect(() => {
    setMenu(null);
    setAsking(false);
    setFailed(false);
  }, [episode.url]);
  const jobStatus = jobs.find((entry) => entry.episode.url === episode.url)?.status;
  const jobError = jobs.find((entry) => entry.episode.url === episode.url)?.error;
  // Said once, when it fails; the Downloads page keeps the reason.
  const before = useRef({ url: episode.url, status: jobStatus });
  useEffect(() => {
    const last = before.current;
    before.current = { url: episode.url, status: jobStatus };
    if (jobStatus === "failed" && last.url === episode.url && last.status !== undefined && last.status !== "failed") {
      notify({ id: "episode-download", title: t("The episode wasn't downloaded"), text: jobError ? said(jobError) : undefined });
    }
  }, [episode.url, jobStatus, jobError]);

  if (!canDownloadEpisode(episode.url)) return null;
  const isSaved = saved.some((entry) => entry.episode.url === episode.url);
  const job = jobs.find((entry) => entry.episode.url === episode.url);
  const busy = asking || (job !== undefined && job.status !== "failed");
  const problem = failed || job?.status === "failed";
  const label = isSaved ? t("Downloaded")
    : asking ? t("Loading qualities")
    : job?.status === "checking" ? t("Complete the site's check in the window that opens")
    : job?.status === "finding" ? t("Looking for a server")
    : busy ? t("Downloading")
    : problem ? t("Download failed. Try again") : t("Download episode");

  const choose = async (button: HTMLElement) => {
    const { url } = episode;
    const box = button.getBoundingClientRect();
    setFailed(false);
    setAsking(true);
    try {
      const options = await episodeDownloadOptions(url);
      if (current.current === url) setMenu({ x: isRtl() ? box.left : box.right, y: box.bottom + 6, options });
    } catch (reason) {
      if (current.current === url) {
        setFailed(true);
        notify({ id: "episode-download", title: t("Download qualities could not be loaded"), text: errorText(reason) });
      }
    } finally {
      if (current.current === url) setAsking(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className={`music-control is-small music-download episode-download${isSaved ? " is-on" : ""}${busy ? " is-busy" : ""}`}
        aria-label={label}
        title={label}
        disabled={busy || isSaved}
        style={{ "--progress": `${job?.total ? Math.min(100, (job.received / job.total) * 100) : 0}%` } as CSSProperties}
        onClick={(event) => void choose(event.currentTarget)}
      >
        <Icon name={isSaved ? "check" : problem ? "refresh" : "download"} size={busy ? 14 : 20} />
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={t("Download quality")}
          title={t("Download for offline")}
          items={qualityItems(menu.options, (res) => void downloadEpisode(anime, episode, res))}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}
