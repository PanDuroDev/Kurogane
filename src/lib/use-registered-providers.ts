import { useSyncExternalStore } from "react";
import { registeredProvidersSnapshot, subscribeRegisteredProviders, type ProviderSection } from "./provider-definitions";
import { getSectionProvider, subscribeProvider } from "./provider-selection";

/**
 * The enabled provider set that app start-up loads once (null until it arrives).
 * Components that decide whether a provider's cards open call this so they
 * re-render when the backend registry replaces this build's own list.
 */
export function useRegisteredProviders(): ReadonlySet<string> | null {
  return useSyncExternalStore(subscribeRegisteredProviders, registeredProvidersSnapshot, registeredProvidersSnapshot);
}

/** The provider a catalogue page shows, current with the pick and the registry. */
export function useSectionProvider(section: ProviderSection): string {
  useRegisteredProviders();
  const snapshot = () => getSectionProvider(section);
  return useSyncExternalStore(subscribeProvider, snapshot, snapshot);
}
