import { useSyncExternalStore } from "react";
import { registeredProvidersSnapshot, subscribeRegisteredProviders } from "./provider-definitions";

/**
 * The enabled provider set that app start-up loads once (null until it arrives).
 * Components that decide whether a provider's cards open call this so they
 * re-render when the backend registry replaces this build's own list.
 */
export function useRegisteredProviders(): ReadonlySet<string> | null {
  return useSyncExternalStore(subscribeRegisteredProviders, registeredProvidersSnapshot, registeredProvidersSnapshot);
}
