/**
 * One search across several providers. Every provider is asked at once and
 * answers on its own: each has its own timeout, a failure or timeout is that
 * provider's status only, and results are published as soon as any provider
 * answers. Nothing here knows a provider by name.
 *
 * What earlier searches found that still matches shows at once, while the
 * providers are asked; their answers join it. A provider that would have
 * nothing to add isn't asked.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { search as searchProvider, type Card } from "./api";
import { providerDefinition } from "./provider-definitions";
import { titleMemory } from "./search-memory";
import { cleanSearchText } from "./search-text";
import { groupSearchResults, type SearchGroup } from "./search-grouping";
import { said, t } from "./i18n.ts";

/** A provider's search on the results page may take this long. */
export const SEARCH_TIMEOUT_MS = 20_000;
/** Suggestions under the field give up sooner. */
export const SUGGESTION_TIMEOUT_MS = 8_000;

/** `cards` beside a status other than success: found by earlier searches. */
export type ProviderSearchState =
  | { status: "loading"; cards?: Card[] }
  | { status: "success"; cards: Card[] }
  | { status: "error"; message: string; cards?: Card[] }
  | { status: "timeout"; cards?: Card[] };

export type ProviderSearch = {
  providerId: string;
  name: string;
  state: ProviderSearchState;
};

export type SearchTarget = { id: string; name: string };

export type SearchFunction = (query: string, providerId: string) => Promise<Card[]>;

class SearchTimeout extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SearchTimeout()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return said(error.message);
  if (typeof error === "string" && error) return error;
  return t("Search failed");
}

/**
 * Searches one provider and never rejects: the outcome is the provider's
 * state. A late answer after the timeout is still cached by `search`, so a
 * retry gets it at once.
 */
export async function searchOneProvider(
  query: string,
  providerId: string,
  timeoutMs: number,
  run: SearchFunction = searchProvider,
): Promise<ProviderSearchState> {
  try {
    const cards = await withTimeout(Promise.resolve().then(() => run(query, providerId)), timeoutMs);
    return { status: "success", cards: Array.isArray(cards) ? cards : [] };
  } catch (error) {
    if (error instanceof SearchTimeout) return { status: "timeout" };
    return { status: "error", message: errorMessage(error) };
  }
}

export type UnifiedSearch = {
  providers: ProviderSearch[];
  groups: SearchGroup[];
  /** Every provider has answered, failed or timed out. */
  done: boolean;
  /** Providers that failed or timed out. */
  failed: ProviderSearch[];
  /** Searches the failed providers (or one of them) again. */
  retry: (providerId?: string) => void;
};

type States = Record<string, ProviderSearchState>;
type Run = { key: string; states: States };

const findsAll = (providerId: string) => providerDefinition(providerId)?.searchFindsAll ?? false;

/** What a provider is known to have for a search it hasn't answered yet. */
const recall = (providerId: string, text: string) => titleMemory.recall(providerId, text, findsAll(providerId));

/** A provider's outcome together with what earlier searches found. */
function withKnownCards(state: ProviderSearchState, providerId: string, text: string): ProviderSearchState {
  if (state.status === "success") titleMemory.remember(providerId, text, state.cards);
  return { ...state, cards: recall(providerId, text).items };
}

/**
 * Searches `targets` for `query` and keeps the merged result current while
 * providers answer. `enabled: false` (or an empty query) searches nothing;
 * `ask: false` only shows what earlier searches found.
 */
export function useUnifiedSearch(
  query: string,
  targets: readonly SearchTarget[] | null,
  {
    enabled = true,
    ask = true,
    delayMs = 0,
    delayWithResultsMs = delayMs,
    keepOrder = true,
    timeoutMs = SEARCH_TIMEOUT_MS,
    preferredProvider,
    run = searchProvider,
  }: {
    enabled?: boolean;
    ask?: boolean;
    /** Typing pause before providers are asked, and the longer one when matches already show. */
    delayMs?: number;
    delayWithResultsMs?: number;
    /** Titles on screen stay in their order when more are found. */
    keepOrder?: boolean;
    timeoutMs?: number;
    preferredProvider?: string;
    run?: SearchFunction;
  } = {},
): UnifiedSearch {
  const text = cleanSearchText(query);
  const active = enabled && text.length > 0 && targets !== null && targets.length > 0;
  const ids = targets?.map((target) => target.id).join(",") ?? "";
  const key = `${ids}\u0000${text}`;
  const [result, setResult] = useState<Run>({ key: "", states: {} });
  // The typing pause counts from the last change to the text, not from when
  // the providers became known.
  const typed = useRef({ text, at: Date.now() });
  if (typed.current.text !== text) typed.current = { text, at: Date.now() };
  // Read while rendering, so the list never blanks between two searches.
  const known = useMemo(() => {
    const states: States = {};
    let exact = active;
    for (const id of active ? ids.split(",") : []) {
      const found = recall(id, text);
      states[id] = { status: found.complete ? "success" : "loading", cards: found.items };
      exact &&= found.exact || found.complete;
    }
    return { states, exact };
  }, [active, ids, text]);
  const states = result.key === key ? result.states : known.states;
  const onScreen = useRef({ key, text, states });
  onScreen.current = { key, text, states };
  const runRef = useRef(run);
  runRef.current = run;

  const start = useCallback((providerIds: readonly string[], runKey: string) => {
    const publish = (id: string, state: ProviderSearchState) => {
      const { key: shownKey, states: shown } = onScreen.current;
      const next = { key: shownKey, states: { ...shown, [id]: state } };
      onScreen.current = { ...onScreen.current, states: next.states };
      setResult(next);
    };
    for (const id of providerIds) {
      publish(id, { status: "loading", cards: recall(id, text).items });
      void searchOneProvider(text, id, timeoutMs, runRef.current).then((state) => {
        const answer = withKnownCards(state, id, text);
        const current = onScreen.current;
        if (current.key === runKey) publish(id, answer);
        // A late answer to a search no longer on screen isn't shown as this
        // one's, but what it found may match this one too.
        else if (state.status === "success" && current.states[id]?.status === "loading") {
          publish(id, { status: "loading", cards: recall(id, current.text).items });
        }
      });
    }
  }, [text, timeoutMs]);

  useEffect(() => {
    if (!active || !ask) return;
    const waiting = ids.split(",").filter((id) => known.states[id]?.status === "loading");
    if (waiting.length === 0) return;
    const showing = Object.values(known.states).some((state) => state.cards?.length);
    // An answer that is still kept costs nothing, so it doesn't wait.
    const pause = known.exact ? 0 : showing ? delayWithResultsMs : delayMs;
    const delay = pause - (Date.now() - typed.current.at);
    if (delay <= 0) {
      start(waiting, key);
      return;
    }
    const timer = setTimeout(() => start(waiting, key), delay);
    return () => clearTimeout(timer);
    // `key` covers every target and query change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, ask, key]);

  const providers: ProviderSearch[] = useMemo(() => (active && targets
    ? targets.map((target) => ({
      providerId: target.id,
      name: target.name,
      state: states[target.id] ?? { status: "loading" as const },
    }))
    : []), [active, targets, states]);

  const places = useRef<{ key: string; byUrl: Map<string, number> }>({ key: "", byUrl: new Map() });
  const groups = useMemo(() => groupSearchResults(
    providers.map((provider) => ({ providerId: provider.providerId, cards: provider.state.cards ?? [] })),
    { query: text, preferredProvider, shown: keepOrder && places.current.key === key ? places.current.byUrl : undefined },
  ), [providers, text, preferredProvider, keepOrder, key]);
  useLayoutEffect(() => {
    places.current = {
      key,
      byUrl: new Map(groups.flatMap((group, index) => group.options.map((option) => [option.card.url, index] as const))),
    };
  }, [groups, key]);

  const failed = providers.filter((provider) =>
    provider.state.status === "error" || provider.state.status === "timeout");
  const done = providers.every((provider) => provider.state.status !== "loading");

  const retry = useCallback((providerId?: string) => {
    const again = providerId ? [providerId] : failed.map((provider) => provider.providerId);
    if (again.length) start(again, key);
  }, [failed, key, start]);

  return { providers, groups, done, failed, retry };
}

/** A short, human line for a provider that did not answer. */
export function providerProblem(provider: ProviderSearch): string | null {
  if (provider.state.status === "timeout") return t("{name} took too long to answer.", { name: provider.name });
  if (provider.state.status === "error") return t("{name} could not be searched.", { name: provider.name });
  return null;
}
