import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyDocumentLocale, countOf, currentLocale, dateLocale, resetLocaleCache, said, t } from "./i18n.ts";
import { DEVICE_PREFERENCES_STORAGE_KEY, setPreference } from "./preferences";

function speak(locale: "en" | "ar") {
  localStorage.setItem(DEVICE_PREFERENCES_STORAGE_KEY, JSON.stringify({ locale }));
  resetLocaleCache();
}

describe("the interface's language", () => {
  beforeEach(() => { localStorage.clear(); resetLocaleCache(); });
  afterEach(() => { localStorage.clear(); resetLocaleCache(); applyDocumentLocale("en"); });

  it("is English until another is chosen, and ignores damaged data", () => {
    expect(currentLocale()).toBe("en");
    localStorage.setItem(DEVICE_PREFERENCES_STORAGE_KEY, "{");
    resetLocaleCache();
    expect(currentLocale()).toBe("en");
  });

  it("follows the choice made in Settings after a reload", () => {
    expect(currentLocale()).toBe("en");
    setPreference("locale", "ar");
    expect(currentLocale()).toBe("en");
    resetLocaleCache();
    expect(currentLocale()).toBe("ar");
  });

  it("sets the page's language and direction", () => {
    speak("ar");
    applyDocumentLocale();
    expect(document.documentElement.lang).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
    applyDocumentLocale("en");
    expect(document.documentElement.dir).toBe("ltr");
  });

  it("fills names in and keeps Latin ones in their own direction", () => {
    expect(t("Episode {number}", { number: 3 })).toBe("Episode 3");
    speak("ar");
    expect(t("Episode {number}", { number: 3 })).toBe("الحلقة 3");
    expect(t("Open on {name}", { name: "Akwam" })).toContain("\u2068Akwam\u2069");
  });

  it("translates words from elsewhere, and leaves unknown ones", () => {
    expect(said("Episode 12")).toBe("Episode 12");
    speak("ar");
    expect(said("Episode 12")).toBe("الحلقة 12");
    expect(said("Action")).toBe("أكشن");
    expect(said("One Piece")).toBe("One Piece");
  });

  it("counts by each language's rules", () => {
    expect([0, 1, 2].map((count) => countOf(count, "song"))).toEqual(["0 songs", "1 song", "2 songs"]);
    speak("ar");
    expect([0, 1, 2, 3, 10, 11, 100, 103].map((count) => countOf(count, "song"))).toEqual([
      "0 أغانٍ", "أغنية واحدة", "أغنيتان", "3 أغانٍ", "10 أغانٍ", "11 أغنية", "100 أغنية", "103 أغانٍ",
    ]);
  });

  it("writes Arabic dates with Western digits", () => {
    speak("ar");
    expect(new Date(2026, 0, 5).toLocaleDateString(dateLocale(), { month: "long", day: "numeric" })).toBe("5 يناير");
  });
});
