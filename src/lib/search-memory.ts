/**
 * What earlier searches found, so that typing one more letter shows the
 * titles that still match at once, before anyone is asked again.
 */
import type { Card } from "./api";
import { cleanSearchText } from "./search-text";
import { extendsSearch, matchesSearch } from "./search-match";

/** As long as `search` in api.ts keeps an answer. */
const KEPT_MS = 5 * 60 * 1000;
/** Searches kept for each provider. */
const KEPT_SEARCHES = 12;

type Answer<T> = { query: string; items: readonly T[]; at: number };

export type Recalled<T> = {
  /** The answer to this very search first, then what related ones found that matches it. */
  items: T[];
  /** This very search was answered lately. */
  exact: boolean;
  /** Asking again would find nothing more. */
  complete: boolean;
};

export function createSearchMemory<T>({ idOf, namesOf }: {
  idOf: (item: T) => string;
  /** Every name an item can be found by. */
  namesOf: (item: T) => string[];
}) {
  const answers = new Map<string, Answer<T>[]>();
  const keyOf = (query: string) => cleanSearchText(query).toLowerCase();

  return {
    remember(scope: string, query: string, items: readonly T[]) {
      const key = keyOf(query);
      const others = (answers.get(scope) ?? []).filter((answer) => answer.query !== key);
      answers.set(scope, [{ query: key, items, at: Date.now() }, ...others].slice(0, KEPT_SEARCHES));
    },

    /**
     * What is known for `query` in `scope`. `findsAll`: the scope's answers
     * hold everything there is. Most are cut to a page, or match in ways of
     * their own, so only a scope known for it may say so.
     */
    recall(scope: string, query: string, findsAll = false): Recalled<T> {
      const key = keyOf(query);
      const kept = (answers.get(scope) ?? []).filter((answer) => Date.now() - answer.at < KEPT_MS);
      const exact = kept.find((answer) => answer.query === key);
      const found = new Map((exact?.items ?? []).map((item) => [idOf(item), item]));
      let complete = false;
      for (const answer of kept) {
        const longer = extendsSearch(key, answer.query);
        if (answer === exact || !(longer || extendsSearch(answer.query, key))) continue;
        const matching = answer.items.filter((item) => matchesSearch(key, namesOf(item)));
        for (const item of matching) if (!found.has(idOf(item))) found.set(idOf(item), item);
        // An answer with items its names don't explain was matched some other
        // way, which can't be repeated here.
        complete ||= findsAll && longer && matching.length > 0
          && answer.items.every((item) => matchesSearch(answer.query, namesOf(item)));
      }
      return { items: [...found.values()], exact: exact !== undefined, complete };
    },

    clear: () => answers.clear(),
  };
}

/** The title in a card's address, which is often its other name: "/titles/shingeki-no-kyojin". */
function nameInUrl(url: string): string {
  try {
    const last = decodeURIComponent(new URL(url).pathname).split("/").filter(Boolean).pop() ?? "";
    return /\p{L}/u.test(last) && !last.includes(".") ? last : "";
  } catch {
    return "";
  }
}

/** Titles found by each provider. */
export const titleMemory = createSearchMemory<Card>({
  idOf: (card) => card.url,
  namesOf: (card) => [card.name, nameInUrl(card.url)],
});
