import { AR, AR_COUNTED } from "./ar.ts";

/**
 * The interface's languages. English is written where it is used and doubles
 * as the key: `t("Add to Watchlist")`. `ar.ts` has the Arabic for each, and
 * `scripts/test-translations.mjs` fails when one is missing.
 */
export type Locale = "en" | "ar";
export const LOCALES: readonly { value: Locale; label: string }[] = [
  { value: "en", label: "English" },
  { value: "ar", label: "العربية" },
];
export type TranslationParams = Record<string, string | number | null | undefined>;

/** Where the choice is kept: with the theme, for the whole device. */
const DEVICE_PREFERENCES = "a3:device:preferences";

let chosen: Locale | null = null;

/**
 * The language in effect. It is read once, since names in constants are made
 * while the app loads: a new choice shows after the page reloads.
 */
export function currentLocale(): Locale {
  if (chosen) return chosen;
  try {
    const saved = JSON.parse(globalThis.localStorage?.getItem(DEVICE_PREFERENCES) ?? "null") as { locale?: unknown } | null;
    chosen = saved?.locale === "ar" ? "ar" : "en";
  } catch {
    chosen = "en";
  }
  return chosen;
}

/** Test hook: read the choice again. */
export function resetLocaleCache(): void {
  chosen = null;
}

export const isRtl = (): boolean => currentLocale() === "ar";

export function applyDocumentLocale(locale: Locale = currentLocale()): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = locale;
  document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
}

const LATIN = /[A-Za-z]/;

/** Fills `{name}` in. A Latin name inside an Arabic sentence keeps its own direction. */
function fill(template: string, params?: TranslationParams): string {
  if (!params) return template;
  const arabic = currentLocale() === "ar";
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(params, name)) return match;
    const value = params[name];
    return arabic && typeof value === "string" && LATIN.test(value) ? `\u2068${value}\u2069` : String(value ?? "");
  });
}

/** The interface's own words, in the chosen language. */
export function t(text: string, params?: TranslationParams): string {
  return fill(currentLocale() === "ar" ? AR[text] ?? text : text, params);
}

let patterns: { shape: RegExp; names: string[]; arabic: string }[] | null = null;

/**
 * Words that reach the screen from elsewhere: an error's message, a provider's
 * shelf or genre, a saved episode name. What has no translation stays as it is.
 */
export function said(text: string): string {
  if (currentLocale() !== "ar") return text;
  const known = AR[text];
  if (known) return known;
  patterns ??= Object.entries(AR)
    .filter(([english]) => /\{\w+\}/.test(english) && /[A-Za-z]{3}/.test(english.replace(/\{\w+\}/g, "")))
    // The most exact first.
    .sort(([one], [other]) => other.length - one.length)
    .map(([english, arabic]) => {
      const names: string[] = [];
      const shape = english.split(/(\{\w+\})/).map((part) => {
        if (!/^\{\w+\}$/.test(part)) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        names.push(part.slice(1, -1));
        return "(.+?)";
      }).join("");
      return { shape: new RegExp(`^${shape}$`, "s"), names, arabic };
    });
  for (const { shape, names, arabic } of patterns) {
    const found = shape.exec(text);
    if (found) return fill(arabic, Object.fromEntries(names.map((name, index) => [name, said(found[index + 1])])));
  }
  return text;
}

/** A genre, where "History" is a kind of story and not the list of what was watched. */
export const saidGenre = (genre: string): string => said(genre === "History" ? "Historical" : genre);

/** "1 song", "12 songs"; "أغنية واحدة", "أغنيتان", "3 أغانٍ", "12 أغنية". Give `many` when the plural isn't the noun with an s. */
export function countOf(count: number, one: string, many = `${one}s`): string {
  if (currentLocale() !== "ar") return `${count} ${count === 1 ? one : many}`;
  const [single, pair, few, more] = AR_COUNTED[one] ?? [one, many, many, many];
  if (count === 1) return single;
  if (count === 2) return pair;
  const rest = count % 100;
  return `${count} ${count === 0 || (rest >= 3 && rest <= 10) ? few : more}`;
}

/** A figure such as "8.2 / 10", which reads to the right inside Arabic too. */
export const figure = (text: string): string => (currentLocale() === "ar" ? `\u2066${text}\u2069` : text);

/** For dates and times: Arabic names with the digits the rest of the app has. */
export function dateLocale(english?: string): string | undefined {
  return currentLocale() === "ar" ? "ar-u-ca-gregory-nu-latn" : english;
}
