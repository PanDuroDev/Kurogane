import { useState, useSyncExternalStore } from "react";
import type { Card } from "../../lib/api";
import { getSectionProvider, getSelectedProvider, subscribeProvider } from "../../lib/provider-selection";
import { providerDisplayName, providerSection, SECTION_NAMES, type ProviderSection } from "../../lib/provider-definitions";
import { groupCard, type SearchGroup } from "../../lib/search-grouping";
import { cleanSearchText } from "../../lib/search-text";
import { SUGGESTION_TIMEOUT_MS, useUnifiedSearch } from "../../lib/unified-search";
import { useRegisteredProviders, useSearchTargets } from "../../lib/use-search-providers";
import { SearchField, useSearchField } from "../../ui/SearchField";
import { Img } from "../Img";
import { useVisibleCatalogItems } from "./Catalog";
import { t } from "../../lib/i18n";

/** Titles shown under the field while typing. */
export const SUGGESTION_LIMIT = 6;
/** Typing pause before titles are looked up. */
export const SUGGESTION_DELAY_MS = 280;
/** The pause when titles that match already show: there is less hurry to ask again. */
export const SUGGESTION_DELAY_WITH_TITLES_MS = 550;

/** Label of the menu entry that searches every provider switched on in Settings; a catalogue page's is its name. */
const ALL_PROVIDERS = t("All providers");

/** What the field looks for: everything, as on Browse, or one catalogue page's titles. */
const WORDING = {
  all: { form: t("Search everything"), placeholder: t("Search everything…") },
  anime: { form: t("Anime search"), placeholder: t("Search anime…") },
  movies: { form: t("Movies and TV search"), placeholder: t("Search movies and series…") },
} as const;

/** Episode number, then every provider the title was found on. */
function suggestionMeta(card: Card, group: SearchGroup | undefined, names: ReadonlyMap<string, string>): string {
  const providers = group?.options.map((option) => names.get(option.providerId) ?? option.providerId) ?? [];
  return [card.episode ? t("Episode {episode}", { episode: card.episode }) : "", ...providers].filter(Boolean).join(" · ");
}

/**
 * The top bar's anime search. Typing lists matching titles with their posters.
 * Choosing a title opens it; Enter or the first row opens the results page.
 * Search looks in every provider switched on in Settings at once, and each
 * title says which providers have it. The provider button in the lifted
 * field narrows one search to a single provider. On a catalogue page,
 * `section` keeps it to that page's providers.
 */
export default function SearchBox({
  value,
  provider: shownProvider,
  section,
  onChange,
  onSearch,
  onOpenTitle,
}: {
  value: string;
  /** The provider of the results page on screen, when it isn't the selected one. */
  provider?: string;
  section?: ProviderSection;
  onChange: (value: string) => void;
  onSearch: (text: string, provider?: string) => void;
  onOpenTitle: (url: string) => void;
}) {
  const snapshot = () => (section ? getSectionProvider(section) : getSelectedProvider());
  const selectedProvider = useSyncExternalStore(subscribeProvider, snapshot, snapshot);
  const registered = useRegisteredProviders() ?? [];
  const providers = section ? registered.filter(({ id }) => providerSection(id) === section) : registered;
  const wording = WORDING[section ?? "all"];
  const everyProvider = section ? SECTION_NAMES[section] : ALL_PROVIDERS;
  // A provider picked here, for this search only; `null` searches every
  // provider switched on in Settings.
  const [picked, setPicked] = useState<string | null>(null);
  // Each search starts from the results page on screen: its one provider, or every provider.
  const field = useSearchField({ onLift: () => setPicked(shownProvider ?? null) });
  const targets = useSearchTargets(picked ?? undefined, section);
  const query = cleanSearchText(value);
  const wantsTitles = field.active && query.length >= 2;

  const suggestions = useUnifiedSearch(query, targets, {
    enabled: field.active,
    ask: wantsTitles,
    delayMs: SUGGESTION_DELAY_MS,
    delayWithResultsMs: SUGGESTION_DELAY_WITH_TITLES_MS,
    // Rows never move under the pointer or a row chosen with the arrow keys.
    keepOrder: field.highlighted >= 0,
    timeoutMs: SUGGESTION_TIMEOUT_MS,
    preferredProvider: selectedProvider,
  });
  const names = new Map(suggestions.providers.map((entry) => [entry.providerId, entry.name]));
  const { groups } = suggestions;
  const found = groups.map(groupCard);
  const groupByUrl = new Map(groups.map((group) => [group.primary.card.url, group]));
  // `null` while "Hide adult content" is still checking the found titles:
  // that is loading, not "no titles match".
  const visible = useVisibleCatalogItems(found, "any");
  const titles = (visible ?? []).slice(0, SUGGESTION_LIMIT);
  const failed = suggestions.done && suggestions.providers.length > 0 &&
    suggestions.failed.length === suggestions.providers.length;
  const loading = wantsTitles && (targets === null || (!suggestions.done && found.length === 0) || visible === null);

  return (
    <SearchField<string | null>
      field={field}
      value={value}
      query={query}
      formLabel={wording.form}
      label={t("Search")}
      placeholder={wording.placeholder}
      onChange={onChange}
      onSearch={() => (picked ? onSearch(query, picked) : onSearch(query))}
      scopes={providers.length > 1 ? {
        label: t("Search provider"),
        buttonLabel: t("Search provider"),
        options: [{ value: null, label: everyProvider }, ...providers.map(({ id, name }) => ({ value: id, label: name }))],
        value: picked,
        valueLabel: picked ? providerDisplayName(picked, providers) : everyProvider,
        everything: null,
        onPick: setPicked,
      } : undefined}
      suggestionsLabel={t("Search suggestions")}
      suggestions={titles.map((card) => ({
        key: card.url,
        art: <Img src={card.image} />,
        name: card.name,
        meta: suggestionMeta(card, groupByUrl.get(card.url), names),
        onSelect: () => onOpenTitle(card.url),
      }))}
      loading={loading}
      note={!wantsTitles || titles.length > 0 ? null
        : failed ? t("Titles could not be loaded. Press Enter to search.")
        : t("No titles match yet. Press Enter to search.")}
    />
  );
}
