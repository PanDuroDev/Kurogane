import { describe, expect, it } from "vitest";
import { extendsSearch, foldTitleText, matchedRanges, matchesSearch } from "./search-match";

const marked = (text: string, query: string) => matchedRanges(text, query).map(([from, to]) => text.slice(from, to));

describe("matchesSearch", () => {
  it.each([
    ["NARUTO", "naruto shippuden"],
    ["shippuden naruto", "Naruto: Shippūden"],
    ["cukur", "Çukur"],
    ["sila", "Sıla"],
    ["spiderman", "Spider-Man: No Way Home"],
    ["spider man", "Spiderman"],
    ["dr stone", "Dr.STONE"],
    ["frierens", "Frieren's Journey"],
    ["one pi", "One Piece"],
    ["اكاديميه", "أكاديمية البطل"],
    ["أكاديمية", "اكاديميه البطل"],
    ["نَارُوتُو", "ناروتو"],
    ["ناروتو", "نَارُوتُو شيبودن"],
    ["موسي", "موسى"],
    ["العمالقه هجوم", "انمي هجوم العمالقة الموسم الرابع"],
    ["الحاره ١٠", "باب الحارة 10"],
  ])("finds %j in %j", (query, title) => {
    expect(matchesSearch(query, [title])).toBe(true);
  });

  it("needs every word, and a lone letter to start one", () => {
    expect(matchesSearch("one punch", ["One Piece"])).toBe(false);
    expect(matchesSearch("i", ["One Piece"])).toBe(false);
    expect(matchesSearch("p", ["One Piece"])).toBe(true);
    expect(matchesSearch(" - ", ["One Piece"])).toBe(false);
  });

  it("looks in a title's other names too", () => {
    expect(matchesSearch("shingeki", ["Attack on Titan", "shingeki-no-kyojin"])).toBe(true);
    expect(matchesSearch("lisa gurenge", ["Gurenge", "LiSA"])).toBe(true);
  });
});

it("extendsSearch is true only when the text grew", () => {
  expect(extendsSearch("mo", "m")).toBe(true);
  expect(extendsSearch("one piece", "one")).toBe(true);
  expect(extendsSearch("piece one", "one")).toBe(true);
  expect(extendsSearch("one", "one piece")).toBe(false);
  expect(extendsSearch("naruto", "one")).toBe(false);
  expect(extendsSearch("naruto", "")).toBe(false);
});

describe("matchedRanges", () => {
  it("marks the letters typed, as the title writes them", () => {
    expect(marked("Naruto: Shippūden", "SHIPPUD nar")).toEqual(["Nar", "Shippūd"]);
    expect(marked("Spider-Man", "spiderman")).toEqual(["Spider-Man"]);
    expect(marked("One Piece", "zzz")).toEqual([]);
    expect(marked("One Piece", "")).toEqual([]);
  });

  it("prefers where words start, and otherwise marks inside them", () => {
    expect(marked("On the Moon", "on")).toEqual(["On"]);
    expect(marked("Boruto", "ruto")).toEqual(["ruto"]);
  });

  it("marks a lone letter only as a word of its own, or while it is being typed", () => {
    expect(marked("Attack on a Titan", "a titan")).toEqual(["a", "Titan"]);
    expect(marked("Moon Mask", "m")).toEqual(["M", "M"]);
  });

  it("keeps Arabic marks with their letters and never cuts لا", () => {
    expect(marked("نَارُوتُو", "نارو")).toEqual(["نَارُو"]);
    expect(marked("أكاديمية البطل", "اكاديميه")).toEqual(["أكاديمية"]);
    expect(marked("الموسم الأول", "ال")).toEqual(["ال", "الأ"]);
  });

  it("survives emoji and letters that fold to several", () => {
    expect(marked("🎌 Naruto ﬁlm", "naruto film")).toEqual(["Naruto", "ﬁlm"]);
  });
});

it("folds a title to its bare words", () => {
  expect(foldTitleText("  Dr. STONE — «أُمّى» ")).toBe("dr stone امي");
});
