import { useEffect, useState } from "react";
import {
  itemId,
  itemSubtitle,
  itemTitle,
  SOURCE_LABELS,
  type MusicSearchSource,
  type PlayableItem,
} from "../../lib/music-api";
import { playQueue } from "../../lib/music-player";
import { cleanSearchText } from "../../lib/search-text";
import { useMusicSearch } from "../../lib/use-music-search";
import { Highlighted } from "../../ui/Highlighted";
import { Icon } from "../../ui/Icon";
import { SearchField, useSearchField } from "../../ui/SearchField";
import MusicArt from "./MusicArt";
import { t } from "../../lib/i18n";

/** Songs shown under the field while typing. */
export const MUSIC_SUGGESTION_LIMIT = 6;
/**
 * Typing pause before songs are looked up. Longer than the anime search's:
 * several sources are asked each time. The results page reuses the same
 * (cached) answer, so pressing Enter costs nothing more.
 */
export const MUSIC_SUGGESTION_DELAY_MS = 450;
/** The pause when songs that match already show. */
export const MUSIC_SUGGESTION_DELAY_WITH_SONGS_MS = 700;

export type MusicSearchScope = MusicSearchSource | "all";

export const MUSIC_SEARCH_SOURCES: { value: MusicSearchScope; label: string }[] = [
  { value: "all", label: t("All music") },
  { value: "youtube", label: "YouTube" },
  { value: "animethemes", label: t("Anime themes") },
  { value: "audius", label: "Audius" },
  { value: "radio", label: t("Radio") },
];

/** Songs first (YouTube's ahead of the rest), then stations. */
function suggestedItems(items: readonly PlayableItem[]): PlayableItem[] {
  const place = (item: PlayableItem) => (item.kind === "station" ? 2 : item.track.source === "youtube" ? 0 : 1);
  return [...items].sort((a, b) => place(a) - place(b));
}

function suggestionMeta(item: PlayableItem): string {
  if (item.kind === "station") return t("Radio · {artist}", { artist: itemSubtitle(item) });
  const kind = item.track.source === "animethemes" ? t("Anime theme") : SOURCE_LABELS[item.track.source] ?? t("Song");
  return `${itemSubtitle(item)} · ${kind}`;
}

/**
 * The top bar's search field on the Music page: typing lists matching songs
 * and stations (choosing one plays it), and Enter or the first row opens the
 * results page. The button in the lifted field picks where to search.
 */
export default function MusicSearchBox({
  query: shownQuery,
  source: shownSource,
  onSearch,
}: {
  /** The search on screen, if the results page is shown. */
  query: string;
  source: MusicSearchScope;
  onSearch: (text: string, source: MusicSearchScope) => void;
}) {
  const field = useSearchField();
  const [value, setValue] = useState(shownQuery);
  const [scope, setScope] = useState<MusicSearchScope>(shownSource);
  const query = cleanSearchText(value);

  // Back and Forward change the search on screen: the field follows.
  useEffect(() => {
    if (!field.active) setValue(shownQuery);
  }, [shownQuery]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setScope(shownSource), [shownSource]);

  const wantsSongs = field.active && query.length >= 2;
  const search = useMusicSearch(field.active ? query : "", scope, {
    ask: wantsSongs,
    delayMs: MUSIC_SUGGESTION_DELAY_MS,
    delayWithResultsMs: MUSIC_SUGGESTION_DELAY_WITH_SONGS_MS,
  });
  const all = suggestedItems(search.items);
  const songs = all.slice(0, MUSIC_SUGGESTION_LIMIT);

  return (
    <SearchField
      field={field}
      className="is-music"
      value={value}
      query={query}
      formLabel={t("Music search")}
      label={t("Search music")}
      placeholder={t("Search songs, artists, anime themes, radio…")}
      onChange={setValue}
      onSearch={() => onSearch(query, scope)}
      scopes={{
        label: t("Search in"),
        buttonLabel: t("Search in"),
        options: MUSIC_SEARCH_SOURCES,
        value: scope,
        everything: "all",
        onPick: setScope,
      }}
      suggestionsLabel={t("Music suggestions")}
      suggestions={songs.map((item, index) => ({
        key: itemId(item),
        label: t("Play {title} by {artist}", { title: itemTitle(item), artist: itemSubtitle(item) }),
        className: "is-song",
        squareArt: true,
        art: (
          <>
            <MusicArt src={item.kind === "track" ? item.track.artwork : item.station.artwork} icon={item.kind === "station" ? "radio" : "music"} round={item.kind === "station"} />
            <span className="search-suggestion-play"><Icon name="play" size={14} /></span>
          </>
        ),
        name: itemTitle(item),
        meta: <Highlighted text={suggestionMeta(item)} query={query} />,
        // The song plays with the rest of the suggestions queued after it.
        onSelect: () => playQueue(all, index),
      }))}
      loading={wantsSongs && search.status === "loading"}
      note={!wantsSongs || songs.length > 0 ? null
        : search.status === "error" ? t("Songs could not be loaded. Press Enter to search.")
        : t("No songs match yet. Press Enter to search.")}
    />
  );
}
