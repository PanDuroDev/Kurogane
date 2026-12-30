import { useCallback, useEffect, useRef, useState } from "react";
import { episodeCatalogThumbnail } from "../../lib/api";
import type { Episode, FillerStatus, Progress } from "../../lib/api";
import { Img } from "../Img";
import { Icon } from "../../ui/Icon";
import { ContextMenu, contextMenuPoint, type ContextMenuPoint } from "../../ui/ContextMenu";
import EpisodeDownloadMenu, { useDownloadItems } from "./EpisodeDownloadMenu";
import { isEpisodeCompleted } from "../../lib/episode-progress.js";
import { englishOnlyProvider, hasArabic } from "../../lib/english-text";
import { providerDefinition } from "../../lib/provider-definitions";
import { DEFAULT_PROVIDER_ID } from "../../lib/provider-selection";
import { t } from "../../lib/i18n";

/**
 * "Episode 1071 - Luffy's Peak" reads better as just "Luffy's Peak" next to the
 * episode label. A plain "Episode N" becomes empty so the card shows only its
 * episode label, and so does an Arabic name from Anime3rb (see
 * `englishOnlyProvider`); other providers' Arabic names are kept.
 */
export const episodeTitle = (name: string, number: number, providerId?: string | null) => {
  if (englishOnlyProvider(providerId) && hasArabic(name)) return "";
  return name.replace(new RegExp(`^(?:Episode|الحلقة|حلقة)\\s*${number}(?!\\d)\\s*[-–—:]?\\s*`, "i"), "").trim();
};

const FILLER_LABELS: Record<FillerStatus, string> = {
  filler: t("Filler"),
  mixed: t("Mixed"),
  "anime-canon": t("Anime Canon"),
  canon: t("Manga Canon"),
  disputed: t("Disputed"),
};

type ArtworkObserverGroup = {
  observer: IntersectionObserver;
  callbacks: Map<Element, () => void>;
};

// Share one observer per scroll root instead of creating hundreds of observers in long lists.
const artworkObservers = new Map<Element | null, ArtworkObserverGroup>();

function observeArtwork(target: Element, root: Element | null, onVisible: () => void) {
  if (typeof IntersectionObserver === "undefined") {
    onVisible();
    return () => {};
  }

  let group = artworkObservers.get(root);
  if (!group) {
    const callbacks = new Map<Element, () => void>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const callback = callbacks.get(entry.target);
          if (!callback) continue;
          callbacks.delete(entry.target);
          observer.unobserve(entry.target);
          callback();
        }
        if (!callbacks.size) {
          observer.disconnect();
          artworkObservers.delete(root);
        }
      },
      { root, rootMargin: "180px 0px" }
    );
    group = { observer, callbacks };
    artworkObservers.set(root, group);
  }

  group.callbacks.set(target, onVisible);
  group.observer.observe(target);

  return () => {
    const current = artworkObservers.get(root);
    if (!current) return;
    current.callbacks.delete(target);
    current.observer.unobserve(target);
    if (!current.callbacks.size) {
      current.observer.disconnect();
      artworkObservers.delete(root);
    }
  };
}

function EpisodeArtwork({
  animeUrl,
  animeName,
  episodeNumber,
  providerId,
  fallbackImage,
  root,
}: {
  animeUrl: string;
  animeName: string;
  episodeNumber: number;
  providerId?: string | null;
  fallbackImage: string;
  root?: Element | null;
}) {
  const artworkProviderId = providerId?.trim() || DEFAULT_PROVIDER_ID;
  const hasAnimeCatalogue = providerDefinition(artworkProviderId)?.anime === true;
  const target = useRef<HTMLSpanElement>(null);
  const [image, setImage] = useState("");
  const [imageLoaded, setImageLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setImage("");
    setImageLoaded(false);
    setFailed(false);
    if (!hasAnimeCatalogue) return;
    const node = target.current;
    if (!node) return;

    let live = true;
    const stopObserving = observeArtwork(node, root ?? null, () => {
      episodeCatalogThumbnail(animeUrl, animeName, episodeNumber, artworkProviderId)
        .then((result) => {
          if (!live) return;
          if (result) setImage(result);
          else setFailed(true);
        })
        .catch(() => {
          if (live) setFailed(true);
        });
    });

    return () => {
      live = false;
      stopObserving();
    };
  }, [animeUrl, animeName, episodeNumber, artworkProviderId, hasAnimeCatalogue, root]);

  return (
    <span ref={target} className="ep-artwork" aria-hidden="true">
      <Img src={fallbackImage} className="ep-artwork-fallback" />
      {image && !failed && (
        <img
          className={`ep-artwork-image${imageLoaded ? " is-loaded" : ""}`}
          src={image}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => setImageLoaded(true)}
          onError={() => {
            setImageLoaded(false);
            setFailed(true);
            setImage("");
          }}
        />
      )}
    </span>
  );
}

/** The right-click or long-press menu, as on Home's cards. */
function EpisodeMenu({ item, movie, animeUrl, animeName, watched, at, onPlay, onToggleWatched, onClose }: {
  item: Episode;
  movie: boolean;
  animeUrl: string;
  animeName: string;
  watched: boolean;
  at: ContextMenuPoint;
  onPlay: () => void;
  onToggleWatched?: (watched: boolean) => void;
  onClose: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const downloadItems = useDownloadItems(item.url, () => setChoosing(true));
  const title = movie ? animeName : t("{anime} · Episode {number}", { anime: animeName, number: item.number });
  if (choosing) return <EpisodeDownloadMenu url={item.url} titleUrl={animeUrl} title={title} {...at} onClose={onClose} />;
  return (
    <ContextMenu
      {...at}
      label={movie ? t("Actions for the movie") : t("Actions for episode {number}", { number: item.number })}
      title={title}
      onClose={onClose}
      items={[
        { label: t("Play"), icon: "play", onSelect: onPlay },
        ...(onToggleWatched
          ? [{ label: watched ? t("Mark as unwatched") : t("Mark as watched"), icon: "check" as const, onSelect: () => onToggleWatched(!watched) }]
          : []),
        ...downloadItems,
      ]}
    />
  );
}

export default function EpisodeCard({
  animeUrl,
  animeName,
  providerId,
  fallbackImage,
  item,
  current,
  progress,
  onPlay,
  onToggleWatched,
  layout = "sidebar",
  movie = false,
  thumbnailRoot,
}: {
  animeUrl: string;
  animeName: string;
  /** The title's provider; Arabic episode names are hidden only for Anime3rb. */
  providerId?: string | null;
  fallbackImage: string;
  item: Episode;
  current: boolean;
  progress?: Progress;
  onPlay: (number: number, seasonNumber?: number) => void;
  onToggleWatched?: (watched: boolean) => void;
  /** `sidebar`: a row in a list; `single`: one wide row, for a title with one video. */
  layout?: "sidebar" | "single";
  /** The video is a whole film, not a numbered episode. */
  movie?: boolean;
  thumbnailRoot?: Element | null;
}) {
  const title = movie ? "" : episodeTitle(item.name, item.number, providerId);
  const percent = progress?.duration ? Math.min(100, (progress.time / progress.duration) * 100) : 0;
  const watched = isEpisodeCompleted(
    progress?.time ?? 0,
    progress?.duration ?? 0,
    progress?.manualWatched
  );
  const minutesLeft = percent > 0 && progress ? Math.ceil((progress.duration - progress.time) / 60) : 0;
  const note = watched ? t("Watched") : minutesLeft > 0 ? t("{minutesLeft} min left", { minutesLeft }) : "";
  const [menuAt, setMenuAt] = useState<ContextMenuPoint | null>(null);
  const closeMenu = useCallback(() => setMenuAt(null), []);
  const play = () => item.seasonNumber === undefined || item.seasonNumber === null
    ? onPlay(item.number)
    : onPlay(item.number, item.seasonNumber);
  return (
    <div
      className={`ep-card${current ? " is-current" : ""}${watched ? " is-watched" : ""} is-${layout}`}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenuAt(contextMenuPoint(event));
      }}
    >
      <button
        className={`ep-card-play${current ? " is-current" : ""}`}
        type="button"
        aria-current={current ? "true" : undefined}
        onClick={() => { closeMenu(); play(); }}
      >
        <span className="ep-thumb">
          <EpisodeArtwork
            animeUrl={animeUrl}
            animeName={animeName}
            episodeNumber={item.number}
            providerId={providerId}
            fallbackImage={fallbackImage}
            root={thumbnailRoot}
          />
          <span className="ep-play-glyph" aria-hidden="true"><Icon name="play" size={18} /></span>
          {percent > 0 && !watched && (
            <span className="ep-bar">
              <i style={{ width: `${percent}%` }} />
            </span>
          )}
        </span>
        <span className="ep-text">
          <span className="ep-num">{movie ? t("Full movie") : t("Episode {number}", { number: item.number })}</span>
          {title && <span className="ep-name" title={title} dir="auto">{title}</span>}
          {note && <span className="ep-note">{note}</span>}
          {item.filler && (
            <span
              className={`filler-tag is-${item.filler.status}`}
              title={[
                [t("Source: {sourceName}", { sourceName: item.filler.sources.join(", ") }), item.filler.sourceCount && t("{count} references", { count: item.filler.sourceCount })].filter(Boolean).join(" · "),
                item.filler.note,
              ].filter(Boolean).join("\n")}
              aria-label={t("Filler classification: {value}", { value: FILLER_LABELS[item.filler.status] })}
            >
              {FILLER_LABELS[item.filler.status]}
            </span>
          )}
        </span>
      </button>
      <button
        className={`ep-status-toggle${watched ? " is-watched" : ""}`}
        type="button"
        aria-label={watched ? t(movie ? "Mark movie as unwatched" : "Mark episode {number} as unwatched", { number: item.number }) : t(movie ? "Mark movie as watched" : "Mark episode {number} as watched", { number: item.number })}
        aria-pressed={watched}
        title={watched ? t("Mark as unwatched") : t("Mark as watched")}
        onClick={() => onToggleWatched?.(!watched)}
      >
        <Icon name="check" size={16} />
      </button>
      {menuAt && (
        <EpisodeMenu
          item={item}
          movie={movie}
          animeUrl={animeUrl}
          animeName={animeName}
          watched={watched}
          at={menuAt}
          onPlay={play}
          onToggleWatched={onToggleWatched}
          onClose={closeMenu}
        />
      )}
    </div>
  );
}

