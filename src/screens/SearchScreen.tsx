import { useMemo, useSyncExternalStore } from "react";
import type { Card } from "../lib/api";
import { CardGrid, CardSkeletonGrid } from "../components/anime/Catalog";
import { Button } from "../ui/Button";
import { EmptyState, ErrorState } from "../ui/EmptyState";
import { Notice } from "../ui/Notice";
import { getSectionProvider, getSelectedProvider, subscribeProvider } from "../lib/provider-selection";
import { groupCard, type SearchGroup } from "../lib/search-grouping";
import { providerProblem, useUnifiedSearch, type ProviderSearch } from "../lib/unified-search";
import {
  PROVIDER_SECTIONS, providerDisplayName, providerSection, SECTION_NAMES, type ProviderSection,
} from "../lib/provider-definitions";
import { useRegisteredProviders, useSearchTargets } from "../lib/use-search-providers";
import { Chips } from "../ui/Chips";
import { HighlightMatches } from "../ui/Highlighted";
import { countOf, t } from "../lib/i18n";
import { words } from "../ui/words";

/** The providers a title was found on; the first opens with the title. */
function ResultSources({
  group,
  names,
  open,
}: {
  group: SearchGroup;
  names: ReadonlyMap<string, string>;
  open: (url: string) => void;
}) {
  const title = group.primary.card.name;
  return (
    <div className="card-sources" role="group" aria-label={t("Providers for {title}", { title })}>
      {group.options.map((option) => {
        const name = names.get(option.providerId) ?? option.providerId;
        const primary = option === group.primary;
        return (
          <button
            key={option.providerId + option.card.url}
            type="button"
            className={`card-source${primary ? " is-primary" : ""}`}
            aria-label={t("Open {title} on {name}", { title, name })}
            title={option.card.name === title ? t("Open on {name}", { name }) : `${option.card.name} · ${name}`}
            onClick={() => open(option.card.url)}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}

/** One line per provider that failed, with a retry; nothing when all is well. */
function ProviderNotices({
  failed,
  retry,
}: {
  failed: readonly ProviderSearch[];
  retry: (providerId?: string) => void;
}) {
  if (failed.length === 0) return null;
  return (
    <div className="inline-notice-list">
      {failed.map((provider) => (
        <Notice
          key={provider.providerId}
          title={providerProblem(provider)}
          action={<Button variant="pill" onClick={() => retry(provider.providerId)}>{t("Try again")}</Button>}
        />
      ))}
    </div>
  );
}

export default function SearchScreen({
  query,
  provider,
  section,
  onSection,
  open,
}: {
  query: string;
  /** A provider picked in the search field. Absent, every provider switched on in Settings is searched. */
  provider?: string;
  /** The page the search is for: only its providers are searched. Absent, as from Browse, all are. */
  section?: ProviderSection;
  onSection?: (section: ProviderSection | undefined) => void;
  open: (url: string) => void;
}) {
  const registered = useRegisteredProviders();
  const targets = useSearchTargets(provider, section);
  const preferredProvider = useSyncExternalStore(
    subscribeProvider,
    () => (section ? getSectionProvider(section) : getSelectedProvider()),
  );
  const search = useUnifiedSearch(query, targets, { preferredProvider });
  const { groups, providers, failed, done, retry } = search;
  const multiple = (targets?.length ?? 0) > 1;

  const names = useMemo(
    () => new Map(providers.map((entry) => [entry.providerId, entry.name])),
    [providers],
  );
  const cards = useMemo(() => groups.map(groupCard), [groups]);
  const groupByUrl = useMemo(
    () => new Map(groups.map((group) => [group.primary.card.url, group])),
    [groups],
  );
  const footer = multiple
    ? (card: Card) => {
      const group = groupByUrl.get(card.url);
      return group ? <ResultSources group={group} names={names} open={open} /> : null;
    }
    : undefined;

  const loading = targets === null || (!done && groups.length === 0);
  const everyProviderFailed = done && groups.length === 0 && providers.length > 0 && failed.length === providers.length;
  const pending = providers.filter((entry) => entry.state.status === "loading");
  const pickedName = provider ? providerDisplayName(provider, registered ?? []) : null;
  const bothSections = PROVIDER_SECTIONS.every((name) => registered?.some(({ id }) => providerSection(id) === name));
  const errorMessage = failed.length === 1 && failed[0].state.status === "error"
    ? failed[0].state.message
    : t("None of the providers answered. Check your connection, or try again in a moment.");

  return (
    <>
      {loading ? (
        <p className="sr-only" role="status">{t("Loading results for {query}.", { query })}</p>
      ) : done && !everyProviderFailed ? (
        <p className="sr-only" role="status" aria-live="polite">
          {t("{results} found for {query}.", { results: countOf(groups.length, "result"), query })}
        </p>
      ) : null}
      <section className="results catalog-page search-page" aria-labelledby="search-results-heading" aria-busy={!done}>
      <div className="section-head">
        <h1 id="search-results-heading">
          {words("Results for “{query}”", { query: <bdi>{query}</bdi> })}
          {pickedName && <span className="search-page-provider"> {t("on {name}", { name: pickedName })}</span>}
          {multiple && <span className="search-page-provider"> {t("across {count} providers", { count: providers.length })}</span>}
        </h1>
        {groups.length > 0 && (
          <span className="count">{countOf(groups.length, "result")}</span>
        )}
      </div>
      {/* The same words, looked for elsewhere. */}
      {onSection && !provider && bothSections && (
        <Chips
          label={t("Search in")}
          groups={[{
            name: t("Search in"),
            options: [
              { value: "all" as const, label: t("All") },
              ...PROVIDER_SECTIONS.map((name) => ({ value: name, label: SECTION_NAMES[name] })),
            ],
          }]}
          value={section ?? "all"}
          onChange={(value) => onSection(value === "all" ? undefined : value)}
        />
      )}
      {multiple && !loading && pending.length > 0 && (
        <p className="search-provider-pending" aria-live="polite">{t("Still searching {names}…", { names: pending.map((entry) => entry.name).join(", ") })}</p>
      )}
      {!everyProviderFailed && <ProviderNotices failed={failed} retry={retry} />}
      {loading ? (
        <CardSkeletonGrid count={10} />
      ) : everyProviderFailed ? (
        <ErrorState message={errorMessage} onRetry={() => retry()} />
      ) : groups.length === 0 ? (
        done ? (
          <EmptyState icon="search" title={t("No results found")}>{t("Try another title or check the spelling.")}</EmptyState>
        ) : null
      ) : (
        <HighlightMatches query={query}>
          <CardGrid items={cards} open={open} footer={footer} early="any" />
        </HighlightMatches>
      )}
      </section>
    </>
  );
}
