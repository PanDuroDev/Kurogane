import { useMemo } from "react";
import { Img } from "../components/Img";
import { formatAirDate, useNextReleases } from "../lib/air-dates";
import { readProgress } from "../lib/api";
import { useEpisodeDownloads } from "../lib/episode-downloads";
import { usePersonalLibrary } from "../lib/use-personal-library";
import { watchedHistoryEntries } from "../lib/watched-history";
import { PageHeader } from "../ui/Heading";
import { Icon, type IconName } from "../ui/Icon";
import { countOf, t } from "../lib/i18n";

/**
 * The phone's Library tab: what airs next, and the way to each saved list with
 * how much is in it. Wider windows list the pages in the sidebar.
 */
export default function LibraryScreen({ items, onOpen, onOpenTitle }: {
  items: ReadonlyArray<{ destination: string; label: string; icon: IconName }>;
  onOpen: (destination: string) => void;
  onOpenTitle: (url: string) => void;
}) {
  const library = usePersonalLibrary();
  const downloads = useEpisodeDownloads().saved.length;
  const watched = useMemo(() => watchedHistoryEntries(readProgress()).length, []);
  const releases = useNextReleases();
  const inList = (list: "watchlist" | "favorites") => library.entries.filter((entry) => entry.lists.includes(list)).length;
  const counts: Record<string, string> = {
    schedule: t("Upcoming"),
    history: watched ? countOf(watched, "episode") : "",
    favorites: inList("favorites") ? countOf(inList("favorites"), "title") : "",
    watchlist: inList("watchlist") ? countOf(inList("watchlist"), "title") : "",
    downloads: downloads ? countOf(downloads, "video") : "",
  };

  return (
    <section className="library-page" aria-labelledby="library-heading">
      <PageHeader id="library-heading" title={t("Library")} />
      <ul className="library-list library-links">
        {items.map((item) => (
          <li className="library-row" key={item.destination}>
            <button className="library-row-button" type="button" onClick={() => onOpen(item.destination)}>
              <Icon name={item.icon} size={22} />
              <span className="library-row-title">{item.label}</span>
              <span className="library-links-end">
                {counts[item.destination] && <span className="library-row-detail">{counts[item.destination]}</span>}
                <Icon name="chevron-right" size={18} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {releases.length > 0 && (
        <section className="library-next" aria-labelledby="library-next-heading">
          <h2 className="library-group-title" id="library-next-heading">{t("Airing next")}</h2>
          <ul className="library-list schedule-list">
            {releases.map(({ item, episode }) => (
              <li className="library-row" key={item.url}>
                <button className="library-row-button" type="button" onClick={() => onOpenTitle(item.url)}>
                  <span className="library-row-art"><Img src={item.image || undefined} alt="" /></span>
                  <span className="library-row-copy">
                    <span className="library-row-title" dir="auto">{item.name}</span>
                    <span className="library-row-detail">{episode.number === null ? t("New episode") : t("Episode {number}", { number: episode.number })}</span>
                  </span>
                  <time className="library-next-when" dateTime={episode.airDate}>{formatAirDate(episode.airDate)}</time>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
