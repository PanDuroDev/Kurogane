import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lightBlur, motionMediaText, VISUAL_EFFECTS_STORAGE_KEY } from "./visual-effects";

const originalMatchMedia = window.matchMedia;

/** A system that asks for less motion or not, on a touch screen or not. */
function system({ reduce = false, touch = false } = {}) {
  window.matchMedia = ((query: string) => ({
    matches: (query.includes("prefers-reduced-motion: reduce") && reduce) || (query.includes("pointer: coarse") && touch),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

/** A fresh copy of the module, so its remembered choice starts over. */
async function fresh() {
  vi.resetModules();
  return import("./visual-effects");
}

beforeEach(() => {
  localStorage.clear();
  system();
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  document.head.querySelectorAll("style[data-test]").forEach((node) => node.remove());
  vi.unstubAllGlobals();
});

describe("motionMediaText", () => {
  it("leaves the query alone while following the system", () => {
    expect(motionMediaText("(prefers-reduced-motion: reduce)", "system")).toBe("(prefers-reduced-motion: reduce)");
  });

  it("turns reduced-motion blocks off when animations are always on", () => {
    expect(motionMediaText("(prefers-reduced-motion: reduce)", "on")).toBe("(max-width: 0px) and (min-width: 1px)");
    expect(motionMediaText("(prefers-reduced-motion: no-preference)", "on")).toBe("(min-width: 0px)");
    expect(motionMediaText("(min-width: 700px) and (prefers-reduced-motion: reduce)", "on"))
      .toBe("(min-width: 700px) and (max-width: 0px) and (min-width: 1px)");
  });

  it("turns them on when animations are off", () => {
    expect(motionMediaText("(prefers-reduced-motion: reduce)", "off")).toBe("(min-width: 0px)");
    expect(motionMediaText("(prefers-reduced-motion: no-preference)", "off")).toBe("(max-width: 0px) and (min-width: 1px)");
  });
});

describe("lightBlur", () => {
  it("halves big blurs, at most 10px, and drops the saturation pass", () => {
    expect(lightBlur("blur(30px) saturate(180%)")).toBe("blur(10px)");
    expect(lightBlur("saturate(160%) blur(18px)")).toBe("blur(9px)");
    expect(lightBlur("blur(20px) brightness(.9)")).toBe("blur(10px) brightness(.9)");
  });

  it("keeps small blurs and no blur as they are", () => {
    expect(lightBlur("blur(6px)")).toBe("blur(6px)");
    expect(lightBlur("none")).toBe("none");
    expect(lightBlur("")).toBe("");
  });
});

describe("choices", () => {
  it("starts at Follow system and Auto, and ignores stored nonsense", async () => {
    localStorage.setItem(VISUAL_EFFECTS_STORAGE_KEY, JSON.stringify({ motion: "fast", glass: 3 }));
    const { readVisualEffects } = await fresh();
    expect(readVisualEffects()).toEqual({ motion: "system", glass: "auto" });
  });

  it("follows the system's wish for less motion unless told otherwise", async () => {
    system({ reduce: true });
    const effects = await fresh();
    expect(effects.motionReduced()).toBe(true);
    effects.writeVisualEffects({ motion: "on" });
    expect(effects.motionReduced()).toBe(false);
    expect(JSON.parse(localStorage.getItem(VISUAL_EFFECTS_STORAGE_KEY) ?? "{}")).toEqual({ motion: "on", glass: "auto" });
    effects.writeVisualEffects({ motion: "off" });
    system({ reduce: false });
    expect(effects.motionReduced()).toBe(true);
  });

  it("tells listeners when a choice changes", async () => {
    const effects = await fresh();
    const heard = vi.fn();
    const stop = effects.subscribeVisualEffects(heard);
    effects.writeVisualEffects({ glass: "light" });
    stop();
    effects.writeVisualEffects({ glass: "full" });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("picks light glass on a slower touch device only", async () => {
    vi.stubGlobal("navigator", { ...navigator, deviceMemory: 4, hardwareConcurrency: 8 });
    system({ touch: true });
    let effects = await fresh();
    expect(effects.isSlowerDevice()).toBe(true);
    expect(effects.glassLight()).toBe(true);
    effects.writeVisualEffects({ glass: "full" });
    expect(effects.glassLight()).toBe(false);

    localStorage.clear();
    system({ touch: false });
    effects = await fresh();
    expect(effects.isSlowerDevice()).toBe(false);
    expect(effects.glassLight()).toBe(false);
  });

  it("picks light glass in the Linux app, whose WebView draws blur slowly", async () => {
    system({ touch: false });
    vi.stubGlobal("navigator", { ...navigator, userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)", hardwareConcurrency: 16 });
    const effects = await fresh();
    expect(effects.isSlowerDevice()).toBe(true);
    expect(effects.glassLight()).toBe(true);
    effects.writeVisualEffects({ glass: "full" });
    expect(effects.glassLight()).toBe(false);
  });

  it("keeps full glass on an Android phone that is not slow", async () => {
    system({ touch: true });
    vi.stubGlobal("navigator", { ...navigator, userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile", deviceMemory: 8, hardwareConcurrency: 8 });
    const effects = await fresh();
    expect(effects.isSlowerDevice()).toBe(false);
  });
});

describe("applyVisualEffects", () => {
  function sheet(css: string) {
    const style = document.createElement("style");
    style.dataset.test = "";
    style.textContent = css;
    document.head.append(style);
    return style.sheet as CSSStyleSheet;
  }

  it("rewrites motion queries and blurs, and puts them back", async () => {
    const effects = await fresh();
    const loaded = sheet(`
      .bar { backdrop-filter: blur(24px) saturate(180%); }
      .chip { backdrop-filter: blur(6px); }
      @media (prefers-reduced-motion: reduce) { * { animation-duration: .01ms; } }
    `);
    const [bar, chip, media] = Array.from(loaded.cssRules) as [CSSStyleRule, CSSStyleRule, CSSMediaRule];

    effects.writeVisualEffects({ motion: "on", glass: "light" });
    expect(media.media.mediaText).toContain("max-width: 0px");
    expect(bar.style.getPropertyValue("backdrop-filter")).toBe("blur(10px)");
    expect(chip.style.getPropertyValue("backdrop-filter")).toBe("blur(6px)");
    expect(document.documentElement.dataset.motion).toBe("full");
    expect(document.documentElement.dataset.glass).toBe("light");

    effects.writeVisualEffects({ motion: "system", glass: "full" });
    expect(media.media.mediaText).toBe("(prefers-reduced-motion: reduce)");
    expect(bar.style.getPropertyValue("backdrop-filter")).toBe("blur(24px) saturate(180%)");
  });

  it("doesn't walk a sheet that already fits the choices", async () => {
    const effects = await fresh();
    const loaded = sheet(".bar { backdrop-filter: blur(24px); }");
    const walk = vi.spyOn(loaded, "cssRules", "get");

    effects.writeVisualEffects({ motion: "system", glass: "full" });
    expect(walk).not.toHaveBeenCalled();
    effects.writeVisualEffects({ motion: "system", glass: "light" });
    expect(walk).toHaveBeenCalledTimes(1);
    effects.applyVisualEffects();
    expect(walk).toHaveBeenCalledTimes(1);
  });
});
