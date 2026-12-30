import { useEffect, useMemo, useState } from "react";
import EpisodeCard from "../components/anime/EpisodeCard";
import EpisodeDownloadButton from "../components/anime/EpisodeDownloadButton";
import { Icon } from "../ui/Icon";
import { Img } from "../components/Img";
import { readProgress, setEpisodeManualWatched, type Episode } from "../lib/api";
import { episodeToPlay } from "../lib/continue-watching";
import { cleanSearchText } from "../lib/search-text";
import { usePersonalLibrary } from "../lib/use-personal-library";
import { CardGrid } from "../components/anime/Catalog";
import { BackButton } from "../ui/Button";
import { EmptyState, ErrorState } from "../ui/EmptyState";
import { SectionHead } from "../ui/Heading";
import { EPISODES_PER_PAGE, EpisodePager, pageOf } from "../ui/Pager";
import { AnimeSkeleton } from "./ScreenStates";
import { useAnimeRequest } from "./useAnimeRequest";
import { englishDescription, englishGenres } from "../lib/english-text";
import FavoriteButton from "../components/anime/FavoriteButton";
import { metadataLabel, Synopsis, TitleFacts, TitleGenres } from "../components/anime/TitleInfo";
import { Select } from "../ui/Select";
import { canonicalWorkIdFromMetadata } from "../lib/media-identity";
import { knownProvider, providerDefinition } from "../lib/provider-definitions";
import { DEFAULT_PROVIDER_ID } from "../lib/provider-selection";
import { movieEpisode, progressIdentityFor } from "../lib/title-video";
import AnimeThemes from "../components/music/AnimeThemes";
import { countOf, said, t } from "../lib/i18n";

export type AnimeScreenProps = {
  url: string;
  onSelectEpisode: (number: number, seasonNumber?: number) => void;
  onSelectMovie?: (mediaId: string) => void;
  episodeQuery?: string;
  episodePage?: number;
  seasonNumber?: number;
  onSeasonChange?: (seasonNumber: number) => void;
  onEpisodeQueryChange?: (query: string) => void;
  onEpisodePageChange?: (page: number) => void;
  onSelectRelatedAnime?: (url: string) => void;
  /** Back to the previous screen; the page had no way back but the sidebar. */
  onBack?: () => void;
};

export default function AnimeScreen({
  url,
  onSelectEpisode,
  onSelectMovie,
  episodeQuery: controlledEpisodeQuery,
  episodePage: controlledEpisodePage,
  seasonNumber: controlledSeasonNumber,
  onSeasonChange,
  onEpisodeQueryChange,
  onEpisodePageChange,
  onSelectRelatedAnime,
  onBack,
}: AnimeScreenProps) {
  const { state, retry } = useAnimeRequest(url);
  const library = usePersonalLibrary();
  const data = state.status === "success" ? state.data : null;
  const libraryItem = data ? {
    url: data.url,
    name: data.name,
    image: data.image,
    providerId: data.provider ?? DEFAULT_PROVIDER_ID,
    mediaId: data.id ?? data.url,
    canonicalWorkId: canonicalWorkIdFromMetadata(data.metadata),
  } : null;
  const [localEpisodeQuery, setLocalEpisodeQuery] = useState("");
  const [localEpisodePage, setLocalEpisodePage] = useState(1);
  const [progressRevision, setProgressRevision] = useState(0);
  const [localSelectedSeasonNumber, setLocalSelectedSeasonNumber] = useState<number | undefined>();
  const selectedSeasonNumber = controlledSeasonNumber ?? localSelectedSeasonNumber;
  const episodeQuery = controlledEpisodeQuery ?? localEpisodeQuery;
  const episodePage = controlledEpisodePage ?? localEpisodePage;

  const changeEpisodeQuery = (next: string) => {
    if (onEpisodeQueryChange) {
      onEpisodeQueryChange(next);
    } else {
      setLocalEpisodeQuery(next);
      setLocalEpisodePage(1);
    }
  };
  const changeEpisodePage = (next: number) => {
    if (onEpisodePageChange) onEpisodePageChange(next);
    else setLocalEpisodePage(next);
  };

  useEffect(() => {
    setLocalEpisodeQuery("");
    setLocalEpisodePage(1);
    setLocalSelectedSeasonNumber(undefined);
  }, [url]);

  const seen = useMemo(
    () => new Map(readProgress().map((item) => [item.url, item])),
    [data, progressRevision]
  );
  const mediaKind = data?.kind ?? "anime";
  const seasons = data?.seasons ?? [];
  const providerId = data?.provider ?? DEFAULT_PROVIDER_ID;
  const provider = providerDefinition(providerId);
  const isAnime = knownProvider(providerId)?.anime === true;
  const providerName = provider?.name ?? t("This provider");
  const selectedSeason = seasons.find((season) => season.number === selectedSeasonNumber) ?? seasons[0];
  const normalizedQuery = cleanSearchText(episodeQuery).toLocaleLowerCase();
  const filteredEpisodes = useMemo(() => {
    const episodes = mediaKind === "series" && selectedSeason
      ? selectedSeason.episodes
      : data?.episodes ?? [];
    return normalizedQuery
      ? episodes.filter((item) =>
          `${item.number} episode ${item.number} حلقة ${item.number} الحلقة ${item.number} ${item.name}`
            .toLocaleLowerCase()
            .includes(normalizedQuery)
        )
      : episodes;
  }, [data, mediaKind, selectedSeason, normalizedQuery]);
  const { page: activePage, shown: visibleEpisodes } = useMemo(
    () => pageOf(filteredEpisodes, episodePage, EPISODES_PER_PAGE),
    [filteredEpisodes, episodePage],
  );

  if (!data || data.url !== url) {
    return state.status === "error"
      ? <>{onBack && <BackButton className="page-back" onClick={onBack} />}<ErrorState message={state.message} onRetry={retry} /></>
      : <AnimeSkeleton onBack={onBack} />;
  }

  const movie = movieEpisode(data);
  const listed = mediaKind === "series" && selectedSeason ? selectedSeason.episodes : data.episodes;
  // A title with one video needs no list to look through, only the video.
  const only = mediaKind === "movie" ? movie : seasons.length < 2 && listed.length === 1 ? listed[0] : null;
  const { episode: nextEpisode, resume } = episodeToPlay(movie ? [movie] : listed, seen);
  const markWatched = (item: Episode, watched: boolean) => {
    setEpisodeManualWatched({
      url: item.url,
      name: mediaKind === "movie" ? data.name : t("Episode {number}", { number: item.number }),
      anime: data.name,
      image: data.image,
      ...progressIdentityFor(data, item),
    }, watched);
    setProgressRevision((revision) => revision + 1);
  };
  const next = nextEpisode?.number ?? 1;
  const metadata = data.metadata;
  const description = englishDescription(data.description, metadata?.synopsis, data.provider);
  const banner = metadata?.banner && /^https:\/\/media\.kitsu\.(app|io)\//.test(metadata.banner)
    ? metadata.banner
    : null;
  const sourceName = metadata?.provider ? metadataLabel(metadata.provider) : null;
  const sourceUrl =
    metadata?.provider === "kitsu" && metadata.providerId
      ? `https://kitsu.io/anime/${encodeURIComponent(metadata.providerId)}`
      : null;

  const studio = metadata?.studio?.trim();
  const inWatchlist = library.has("watchlist", libraryItem!);

  return (
    <div className="anime-page">
      {onBack && (
        <BackButton className="page-back" onClick={onBack} />
      )}
      <section className="anime-head" aria-labelledby="anime-heading">
        <div className="anime-head-art" aria-hidden="true">
          {banner
            ? <img src={banner} alt="" referrerPolicy="no-referrer" />
            : <Img src={data.image} fallbackSrc={metadata?.poster} className="anime-head-blur" />}
        </div>
        <div className="anime-info">
          <Img className="poster-lg" src={data.image} fallbackSrc={metadata?.poster} alt={t("Poster for {name}", { name: data.name })} />
          <h1 id="anime-heading" className={data.name.length > 60 ? "is-long" : undefined} dir="auto">{data.name}</h1>
          <TitleFacts
            metadata={metadata}
            length={mediaKind === "movie"
              ? t("Movie")
              : mediaKind === "series" && seasons.length > 0
                ? countOf(seasons.length, "season")
                : countOf(data.episodes.length, "episode")}
          />
          <TitleGenres genres={englishGenres(data.genres, data.provider)} />
          <div className="anime-actions">
            {mediaKind === "movie" ? (
              <button
                className="primary"
                type="button"
                onClick={() => data.id && onSelectMovie?.(data.id)}
                disabled={!data.id || !movie || !onSelectMovie}
              >
                <Icon name="play" size={18} />
                {resume ? t("Continue movie") : t("Play movie")}
              </button>
            ) : (
              <button
                className="primary"
                type="button"
                onClick={() => {
                  if (mediaKind === "series" && selectedSeason) {
                    onSelectEpisode(next, selectedSeason.number);
                  } else {
                    onSelectEpisode(next);
                  }
                }}
                disabled={!nextEpisode}
              >
                <Icon name="play" size={18} />
                {resume ? t("Continue episode {number}", { number: next }) : t("Play episode {number}", { number: next })}
              </button>
            )}
            <button
              className="ghost watchlist-toggle"
              type="button"
              aria-pressed={inWatchlist}
              aria-label={inWatchlist ? t("Remove from Watchlist") : t("Add to Watchlist")}
              title={inWatchlist ? t("Remove from Watchlist") : t("Add to Watchlist")}
              onClick={() => inWatchlist
                ? library.remove("watchlist", libraryItem!)
                : library.add("watchlist", libraryItem!)}
            >
              <Icon name={inWatchlist ? "check" : "plus"} size={16} />
              {t("Watchlist")}
            </button>
            <FavoriteButton
              anime={libraryItem!}
              className="anime-favorite"
              labelled
            />
          </div>
          {description && <Synopsis text={description} />}
          {(studio || (sourceName && sourceUrl)) && (
            <div className="anime-credits" role="group" aria-label={isAnime ? t("Additional anime metadata") : t("Additional title metadata")}>
              {studio && <span>{t("Studio: {studio}", { studio })}</span>}
              {sourceName && sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer">{t("Source: {sourceName}", { sourceName })}</a>}
            </div>
          )}
        </div>
      </section>

      {only ? (
      <section className="episodes is-single" aria-labelledby="episodes-heading">
        <SectionHead id="episodes-heading" title={mediaKind === "movie" ? t("Movie") : t("Episode")} />
        <div className="ep-single">
          <EpisodeCard
            animeUrl={url}
            animeName={data.name}
            providerId={data.provider}
            fallbackImage={banner ?? data.image}
            item={only}
            current={false}
            progress={seen.get(only.url)}
            onPlay={(number, seasonNumber) => {
              if (mediaKind !== "movie") onSelectEpisode(number, seasonNumber);
              else if (data.id) onSelectMovie?.(data.id);
            }}
            onToggleWatched={(watched) => markWatched(only, watched)}
            movie={mediaKind === "movie"}
            layout="single"
          />
          <EpisodeDownloadButton anime={data} episode={only} />
        </div>
      </section>
      ) : listed.length === 0 && seasons.length < 2 ? (
      <section className="episodes is-single" aria-labelledby="episodes-heading">
        <SectionHead id="episodes-heading" title={mediaKind === "movie" ? t("Movie") : t("Episodes")} />
        <EmptyState compact icon="play" title={mediaKind === "movie" ? t("Nothing to play yet") : t("No episodes yet")}>{t("{providerName} lists this title without a video. Add it to your Watchlist to find it again.", { providerName })}</EmptyState>
      </section>
      ) : (
      <section className="episodes" aria-labelledby="episodes-heading">
        <div className="episodes-toolbar">
          <SectionHead id="episodes-heading" title={t("Episodes")} count={listed.length}>
            {mediaKind === "series" && seasons.length > 1 && (
              <div className="season-select">
                <Select
                  label={t("Select season")}
                  value={selectedSeason?.id ?? ""}
                  options={seasons.map((season) => ({ value: season.id, label: said(season.title) }))}
                  onChange={(seasonId) => {
                    const nextSeason = seasons.find((season) => season.id === seasonId);
                    if (!nextSeason) return;
                    if (onSeasonChange) onSeasonChange(nextSeason.number);
                    else setLocalSelectedSeasonNumber(nextSeason.number);
                    changeEpisodePage(1);
                  }}
                />
              </div>
            )}
          </SectionHead>
          <label className="episode-search">
            <input
              type="search"
              value={episodeQuery}
              onChange={(event) => {
                changeEpisodeQuery(event.currentTarget.value);
              }}
              placeholder={t("Search by episode number or title…")}
              aria-label={t("Search episodes by number or title")}
              aria-controls="anime-episode-results"
            />
          </label>
        </div>

        {visibleEpisodes.length ? (
          <div className="ep-grid" id="anime-episode-results">
            {visibleEpisodes.map((item) => (
              <EpisodeCard
                key={item.id ?? `${item.seasonNumber ?? "unknown"}:${item.number}:${item.url}`}
                animeUrl={url}
                animeName={data.name}
                providerId={data.provider}
                fallbackImage={data.image}
                item={item}
                current={false}
                progress={seen.get(item.url)}
                onPlay={onSelectEpisode}
                onToggleWatched={(watched) => markWatched(item, watched)}
                layout="sidebar"
              />
            ))}
          </div>
        ) : (
          <EmptyState compact title={t("No episodes found")}>{t("Try another episode number or title.")}</EmptyState>
        )}

        <EpisodePager page={activePage} perPage={EPISODES_PER_PAGE} total={filteredEpisodes.length} onPage={changeEpisodePage} />
      </section>
      )}

      {isAnime && mediaKind !== "movie" && <AnimeThemes title={data.name} />}

      <section className="related-anime" aria-labelledby="related-anime-heading">
        <SectionHead id="related-anime-heading" title={isAnime ? t("Related anime") : t("Related titles")} count={data.related?.length || null} />
        {data.related?.length ? (
          <CardGrid items={data.related} open={(relatedUrl) => onSelectRelatedAnime?.(relatedUrl)} />
        ) : (
          <EmptyState compact level={3} title={isAnime ? t("No related anime available") : t("No related titles available")}>
            {isAnime
              ? t("{providerName} did not provide verified suggestions for this title.", { providerName })
              : t("{providerName} did not provide verified related titles.", { providerName })}
          </EmptyState>
        )}
      </section>
    </div>
  );
}
