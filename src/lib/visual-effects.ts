/* Animations and glass, chosen per device in Settings.

   Animations follow the system by default: Android's "Remove animations"
   (or animation scales at 0 in Developer options) and Windows' "Animation
   effects" make the WebView report prefers-reduced-motion, and the app then
   drops its movement. "Always on" and "Off" override that.

   Glass is backdrop blur. A blur is redrawn on every frame something under it
   moves, which slower phones feel, and so does Linux, where WebKitGTK draws it
   far more slowly than Windows' WebView. "Light" keeps every glass surface but
   with a smaller, cheaper blur; "Auto" picks it on slower devices and Linux.

   Neither can be done with a class on <html> alone: the motion rules sit in
   `@media (prefers-reduced-motion: …)` blocks and the blurs in dozens of
   rules. So the loaded style sheets are adjusted in place, and put back when
   the choice returns to its default. */

export type MotionChoice = "system" | "on" | "off";
export type GlassChoice = "auto" | "full" | "light";
export type VisualEffects = { motion: MotionChoice; glass: GlassChoice };

export const VISUAL_EFFECTS_STORAGE_KEY = "a3:device:effects";
export const DEFAULT_VISUAL_EFFECTS: Readonly<VisualEffects> = Object.freeze({ motion: "system", glass: "auto" });

const MOTION_CHOICES: readonly MotionChoice[] = ["system", "on", "off"];
const GLASS_CHOICES: readonly GlassChoice[] = ["auto", "full", "light"];

export function readVisualEffects(): VisualEffects {
  try {
    const raw = globalThis.localStorage?.getItem(VISUAL_EFFECTS_STORAGE_KEY);
    const value: unknown = raw ? JSON.parse(raw) : null;
    if (!value || typeof value !== "object") return { ...DEFAULT_VISUAL_EFFECTS };
    const { motion, glass } = value as Record<string, unknown>;
    return {
      motion: MOTION_CHOICES.includes(motion as MotionChoice) ? motion as MotionChoice : DEFAULT_VISUAL_EFFECTS.motion,
      glass: GLASS_CHOICES.includes(glass as GlassChoice) ? glass as GlassChoice : DEFAULT_VISUAL_EFFECTS.glass,
    };
  } catch {
    return { ...DEFAULT_VISUAL_EFFECTS };
  }
}

export function writeVisualEffects(change: Partial<VisualEffects>): void {
  const next = { ...readVisualEffects(), ...change };
  try {
    globalThis.localStorage?.setItem(VISUAL_EFFECTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage may be full or blocked; the choice still applies until the app closes.
  }
  current = next;
  applyVisualEffects();
  notify();
}

let current: VisualEffects | null = null;
const effects = () => (current ??= readVisualEffects());

/** Whether the system asks for less motion, whatever the app's own choice. */
export function systemPrefersReducedMotion(): boolean {
  return Boolean(globalThis.window?.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/** Whether the app should move less right now: the choice, or the system's when it follows it. */
export function motionReduced(): boolean {
  const { motion } = effects();
  return motion === "system" ? systemPrefersReducedMotion() : motion === "off";
}

/**
 * A slower device, judged by what the WebView reports: up to 4 GB of memory
 * (Chromium rounds down, so a 6 GB phone reads 4) or up to 4 cores, on a
 * touch screen. Computers with as little are rare, and keep full glass, except
 * on Linux: its WebView (WebKitGTK, "X11; Linux" in its user agent) draws blur
 * slowly on any computer.
 */
export function isSlowerDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const agent = navigator.userAgent || "";
  if (!/Android/i.test(agent) && /\bLinux\b|X11/.test(agent)) return true;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency;
  const touch = Boolean(globalThis.window?.matchMedia?.("(pointer: coarse)").matches);
  return touch && ((typeof memory === "number" && memory <= 4) || (typeof cores === "number" && cores > 0 && cores <= 4));
}

export function glassLight(): boolean {
  const { glass } = effects();
  return glass === "auto" ? isSlowerDevice() : glass === "light";
}

/* ---------- Style sheets ---------- */

/** Always true and always false, usable inside a larger media query. */
const ALWAYS = "(min-width: 0px)";
const NEVER = "(max-width: 0px) and (min-width: 1px)";
const REDUCE = /\(\s*prefers-reduced-motion(?:\s*:\s*reduce)?\s*\)/gi;
const NO_PREFERENCE = /\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)/gi;

const mediaOriginals = new WeakMap<CSSMediaRule, string>();
const blurOriginals = new WeakMap<CSSStyleRule, { backdrop: string; webkit: string; filter: string }>();

/** A media query with the motion feature decided by the app's choice; the original when it follows the system. */
export function motionMediaText(original: string, motion: MotionChoice): string {
  if (motion === "system") return original;
  const reduce = motion === "off";
  return original
    .replace(NO_PREFERENCE, reduce ? NEVER : ALWAYS)
    .replace(REDUCE, reduce ? ALWAYS : NEVER);
}

/**
 * A lighter version of a blur filter: half the radius, at most 10px, without
 * the saturation boost (which costs a second pass). Other functions, such as
 * brightness, stay. Small blurs (8px or less) are cheap and kept as they are.
 */
export function lightBlur(value: string): string {
  if (!value || value === "none" || !/blur\(/i.test(value)) return value;
  const lighter = value
    .replace(/blur\(\s*([\d.]+)px\s*\)/gi, (whole, radius: string) => {
      const px = Number(radius);
      if (!Number.isFinite(px) || px <= 8) return whole;
      return `blur(${Math.min(10, Math.max(8, Math.round(px / 2)))}px)`;
    })
    .replace(/\s*saturate\([^)]*\)\s*/gi, " ")
    .trim();
  return lighter || value;
}

function eachRule(rules: CSSRuleList, visit: (rule: CSSRule) => void) {
  for (const rule of Array.from(rules)) {
    visit(rule);
    const nested = (rule as CSSGroupingRule).cssRules;
    if (nested) eachRule(nested, visit);
  }
}

function adjustRule(rule: CSSRule, motion: MotionChoice, light: boolean) {
  if (typeof CSSMediaRule !== "undefined" && rule instanceof CSSMediaRule) {
    const text = mediaOriginals.get(rule) ?? rule.media.mediaText;
    if (!/prefers-reduced-motion/i.test(text)) return;
    if (!mediaOriginals.has(rule)) mediaOriginals.set(rule, text);
    const next = motionMediaText(text, motion);
    if (rule.media.mediaText !== next) rule.media.mediaText = next;
    return;
  }
  if (typeof CSSStyleRule === "undefined" || !(rule instanceof CSSStyleRule)) return;
  const style = rule.style;
  const saved = blurOriginals.get(rule);
  const backdrop = saved?.backdrop ?? style.getPropertyValue("backdrop-filter");
  const webkit = saved?.webkit ?? style.getPropertyValue("-webkit-backdrop-filter");
  const filter = saved?.filter ?? style.getPropertyValue("filter");
  // Only big decorative filters (a blurred cover behind Now Playing) are worth lightening.
  const bigFilter = /blur\(\s*(1[6-9]|[2-9]\d|\d{3,})(\.\d+)?px/i.test(filter);
  if (!/blur\(/i.test(backdrop) && !/blur\(/i.test(webkit) && !bigFilter) return;
  if (!saved) blurOriginals.set(rule, { backdrop, webkit, filter });
  const set = (name: string, original: string) => {
    if (!original) return;
    const value = light ? lightBlur(original) : original;
    if (style.getPropertyValue(name) !== value) style.setProperty(name, value, style.getPropertyPriority(name));
  };
  set("backdrop-filter", backdrop);
  set("-webkit-backdrop-filter", webkit);
  if (bigFilter) set("filter", filter);
}

/** What each style sheet was last adjusted to; one that isn't here is still as it was written. */
const adjusted = new WeakMap<CSSStyleSheet, string>();
const AS_WRITTEN = "system|false";

/**
 * Applies the current choices to every style sheet the page has loaded. A
 * sheet that already fits them is left alone: walking its thousands of rules
 * held back the first picture of the app.
 */
export function applyVisualEffects(): void {
  if (typeof document === "undefined") return;
  const { motion } = effects();
  const light = glassLight();
  const wanted = `${motion}|${light}`;
  document.documentElement.dataset.motion = motionReduced() ? "reduced" : "full";
  document.documentElement.dataset.glass = light ? "light" : "full";
  for (const sheet of Array.from(document.styleSheets)) {
    if ((adjusted.get(sheet) ?? AS_WRITTEN) === wanted) continue;
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // Another origin's sheet can't be read; the app has none of its own there.
    }
    eachRule(rules, (rule) => adjustRule(rule, motion, light));
    adjusted.set(sheet, wanted);
  }
}

const listeners = new Set<() => void>();
export function subscribeVisualEffects(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const notify = () => { for (const listener of listeners) listener(); };

let started = false;
/**
 * Applies the choices now and keeps them applied: to style sheets loaded
 * later (each lazy page brings its own), when the system setting changes, and
 * when another window (the music island) or this one changes the choice.
 */
export function startVisualEffects(): void {
  if (started || typeof document === "undefined") return;
  started = true;
  applyVisualEffects();
  let queued = false;
  const reapply = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      applyVisualEffects();
    });
  };
  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (node instanceof HTMLLinkElement) node.addEventListener("load", reapply, { once: true });
      }
    }
    reapply();
  }).observe(document.head, { childList: true, subtree: true, characterData: true });
  window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", () => {
    applyVisualEffects();
    notify();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== VISUAL_EFFECTS_STORAGE_KEY) return;
    current = readVisualEffects();
    applyVisualEffects();
    notify();
  });
}
