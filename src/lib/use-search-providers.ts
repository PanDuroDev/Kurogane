import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { loadProviderRegistry, readProviderRegistry } from "./api";
import { providerDisplayName, providerSection, type ProviderSection } from "./provider-definitions";
import {
  getExcludedSearchProviders,
  getExcludedSearchProvidersSnapshot,
  getSectionProvider,
  getSelectedProvider,
  searchedProviders,
  subscribeProvider,
} from "./provider-selection";
import type { ProviderEntry } from "./providers";
import type { SearchTarget } from "./unified-search";

/** The registered providers; `null` until the registry has been read. */
export function useRegisteredProviders(): ProviderEntry[] | null {
  const [entries, setEntries] = useState<ProviderEntry[] | null>(readProviderRegistry);
  useEffect(() => {
    let current = true;
    loadProviderRegistry().then(
      (list) => { if (current) setEntries(list); },
      () => { if (current) setEntries([]); },
    );
    return () => { current = false; };
  }, []);
  return entries;
}

/**
 * Where a search looks: one provider when `only` names it, otherwise every
 * registered provider switched on for search in Settings, of one section when
 * `section` names it. When the registry cannot be read, search still works on
 * the provider its page shows.
 * `null` while the registry is loading.
 */
export function useSearchTargets(only?: string, section?: ProviderSection): SearchTarget[] | null {
  const entries = useRegisteredProviders();
  const excluded = useSyncExternalStore(
    subscribeProvider,
    getExcludedSearchProvidersSnapshot,
    getExcludedSearchProvidersSnapshot,
  );
  const snapshot = () => (section ? getSectionProvider(section) : getSelectedProvider());
  const selected = useSyncExternalStore(subscribeProvider, snapshot, snapshot);
  return useMemo(() => {
    if (entries === null) return null;
    const named = (id: string): SearchTarget => ({ id, name: providerDisplayName(id, entries) });
    if (only) return [named(only)];
    const inSection = section ? entries.filter((entry) => providerSection(entry.id) === section) : entries;
    if (inSection.length === 0) return [named(selected)];
    return searchedProviders(inSection, getExcludedSearchProviders())
      .map((entry) => ({ id: entry.id, name: entry.name }));
    // `excluded` is the stored list behind getExcludedSearchProviders().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, excluded, only, section, selected]);
}
