import { createContext, useContext, type ReactNode } from "react";
import { matchedRanges } from "../lib/search-match";

const SearchedText = createContext("");

/** Titles inside show the letters that match `query`. */
export function HighlightMatches({ query, children }: { query: string; children: ReactNode }) {
  return <SearchedText.Provider value={query}>{children}</SearchedText.Provider>;
}

const JOINER = "\u200D";
const ARABIC_LETTER = /[\u0620-\u064A\u066E-\u06D3]/;
/** Letters that never join the one after them. */
const ENDS_SHAPE = /[\u0621-\u0625\u0627\u0629\u062F-\u0632\u0648\u0649\u0671-\u0673\u0675-\u0677\u0688-\u0699\u06C0-\u06CB\u06CF\u06D2\u06D3]/;

/** Whether the text is cut inside an Arabic word, between two letters written joined. */
function cutsJoinedLetters(text: string, at: number): boolean {
  const before = text.slice(0, at).replace(/\p{M}+$/u, "").slice(-1);
  const after = text.slice(at, at + 1);
  return ARABIC_LETTER.test(before) && !ENDS_SHAPE.test(before) && ARABIC_LETTER.test(after) && after !== "ء";
}

/**
 * A title with the letters that match the search marked. Without a search it
 * is the plain text. Some webviews stop joining Arabic letters where an
 * element starts or ends, so a cut inside a word gets a joiner on both sides.
 */
export function Highlighted({ text, query }: { text: string; query?: string }) {
  const searched = useContext(SearchedText);
  const ranges = matchedRanges(text, query ?? searched);
  if (ranges.length === 0) return text;
  const part = (from: number, to: number) =>
    (from > 0 && cutsJoinedLetters(text, from) ? JOINER : "")
    + text.slice(from, to)
    + (to < text.length && cutsJoinedLetters(text, to) ? JOINER : "");
  let shown = 0;
  const parts: ReactNode[] = [];
  for (const [from, to] of ranges) {
    if (from > shown) parts.push(part(shown, from));
    parts.push(<mark key={from} className="search-match">{part(from, to)}</mark>);
    shown = to;
  }
  if (shown < text.length) parts.push(part(shown, text.length));
  return parts;
}
