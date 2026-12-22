/**
 * Compares what was typed with a title, the way a reader would: letter case,
 * accents, Arabic diacritics and spelling variants (أ إ آ ا, ة ه, ى ي) and
 * punctuation make no difference. The same folding finds the letters to
 * highlight, so what is highlighted is always what matched.
 */
import { cleanSearchText } from "./search-text";

/** Hamza seats, alef maqsura, taa marbuta and Persian letters folded together. */
function foldArabic(text: string): string {
  return text
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/[ئىی]/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ک/g, "ك");
}

const foldedCharacters = new Map<string, string>();

/** One character folded: nothing for a mark or an apostrophe, a space for punctuation. */
function foldCharacter(character: string): string {
  const known = foldedCharacters.get(character);
  if (known !== undefined) return known;
  const folded = /\s/.test(character) ? " " : foldArabic(cleanSearchText(character))
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ");
  foldedCharacters.set(character, folded);
  return folded;
}

/** Folded text, with the place in the original each folded letter came from. */
type FoldedText = { text: string; start: number[]; end: number[] };

function foldWithPlaces(original: string): FoldedText {
  let text = "";
  const start: number[] = [];
  const end: number[] = [];
  let place = 0;
  for (const character of original) {
    const after = place + character.length;
    const folded = foldCharacter(character);
    for (let index = 0; index < folded.length; index += 1) {
      start.push(place);
      end.push(after);
    }
    // A mark belongs to the letter before it.
    if (!folded && end.length > 0 && /\p{M}/u.test(character)) end[end.length - 1] = after;
    text += folded;
    place = after;
  }
  return { text, start, end };
}

/** Lower case, no accents or Arabic marks, punctuation as single spaces. */
export function foldTitleText(text: string): string {
  let folded = "";
  for (const character of text) folded += foldCharacter(character);
  return folded.replace(/ +/g, " ").trim();
}

const wordsOf = (folded: string) => folded.split(" ").filter(Boolean);
/** From this many letters, spaces may be missing: "spiderman" is "Spider-Man". */
const COMPACT_LETTERS = 4;

/** A single letter counts only where a word starts: anywhere, it is in every title. */
const hasWord = (text: string, word: string) =>
  (word.length === 1 ? ` ${text}`.includes(` ${word}`) : text.includes(word));

/**
 * Whether every word typed, in any order and perhaps unfinished, is in one of
 * `texts`: a title and the other names it goes by.
 */
export function matchesSearch(query: string, texts: readonly string[]): boolean {
  const typed = foldTitleText(query);
  const words = wordsOf(typed);
  if (words.length === 0) return false;
  const names = texts.map(foldTitleText).filter(Boolean);
  if (words.every((word) => names.some((name) => hasWord(name, word)))) return true;
  const compact = typed.replace(/ /g, "");
  return compact.length >= COMPACT_LETTERS && names.some((name) => name.replace(/ /g, "").includes(compact));
}

/** Whether `query` only adds to `shorter`: more letters to its words, or more words. */
export function extendsSearch(query: string, shorter: string): boolean {
  const words = wordsOf(foldTitleText(query));
  const before = wordsOf(foldTitleText(shorter));
  return before.length > 0 && before.every((word) => words.some((longer) => longer.startsWith(word)));
}

function placesOf(text: string, word: string): number[] {
  const places: number[] = [];
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) places.push(at);
  return places;
}

/** The parts of `text` that matched what was typed, as [start, end) in the original text. */
export function matchedRanges(text: string, query: string): [number, number][] {
  const words = wordsOf(foldTitleText(query));
  if (words.length === 0) return [];
  const folded = foldWithPlaces(text);
  const found: [number, number][] = [];
  words.forEach((word, index) => {
    const places = placesOf(folded.text, word);
    const atWordStart = places.filter((at) => at === 0 || folded.text[at - 1] === " ");
    // One letter among other words is a word of its own ("a", "و"), unless it is still being typed.
    const lone = word.length === 1;
    const whole = lone && index < words.length - 1;
    const used = whole
      ? atWordStart.filter((at) => (folded.text[at + 1] ?? " ") === " ")
      : atWordStart.length > 0 || lone ? atWordStart : places;
    for (const at of used) found.push([folded.start[at], folded.end[at + word.length - 1]]);
  });
  const compact = words.join("");
  if (found.length === 0 && compact.length >= COMPACT_LETTERS) {
    const letters = [...folded.text].flatMap((letter, index) => (letter === " " ? [] : [index]));
    const at = letters.map((index) => folded.text[index]).join("").indexOf(compact);
    if (at >= 0) found.push([folded.start[letters[at]], folded.end[letters[at + compact.length - 1]]]);
  }

  const merged: [number, number][] = [];
  for (const [from, to] of found.sort((a, b) => a[0] - b[0])) {
    // لا is written as one shape, so it is never cut in two.
    const start = /[اأإآٱ]/.test(text[from]) && text[from - 1] === "ل" ? from - 1 : from;
    const end = text[to - 1] === "ل" && /[اأإآٱ]/.test(text[to] ?? "") ? to + 1 : to;
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
