import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BARS_MIN_ROOM, BARS_REVEAL_TOP, BARS_SHOWN, nextBars, type BarsScroll } from "./bottom-bars";

const ROOM = 4000;
const scrollThrough = (tops: number[], room = ROOM, from: BarsScroll = BARS_SHOWN) =>
  tops.reduce((state, top) => nextBars(state, top, room), from);

describe("nextBars", () => {
  it("hides the bars once the page has scrolled down far enough", () => {
    expect(scrollThrough([40, 80, 120]).hidden).toBe(true);
  });

  it("ignores small moves down", () => {
    expect(scrollThrough([200], ROOM, { hidden: false, top: 190, travel: -30 }).hidden).toBe(false);
  });

  it("brings them back as soon as the page scrolls up", () => {
    const hidden = scrollThrough([100, 300, 600]);
    expect(hidden.hidden).toBe(true);
    expect(scrollThrough([590], ROOM, hidden).hidden).toBe(true);
    expect(scrollThrough([590, 580], ROOM, hidden).hidden).toBe(false);
  });

  it("always shows them near the top", () => {
    const hidden = scrollThrough([100, 300, 600]);
    expect(nextBars(hidden, BARS_REVEAL_TOP - 1, ROOM).hidden).toBe(false);
  });

  it("keeps them on a page that can hardly scroll", () => {
    expect(scrollThrough([40, 80, 120], BARS_MIN_ROOM - 1).hidden).toBe(false);
  });

  it("does not count the bounce past the end as scrolling up", () => {
    const hidden = scrollThrough([100, 300, ROOM]);
    expect(scrollThrough([ROOM + 60, ROOM + 20, ROOM], ROOM, hidden).hidden).toBe(true);
  });
});

describe("bottom bar CSS", () => {
  const css = ["src/styles/shell/layout.css", "src/styles/pages/music.css", "src/styles/finish/macos-finish.css", "src/styles/finish/platform-polish.css"]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  const moving = css.match(/:is\(([^)]*)\)\s*\{\s*translate: 0 var\(--bottom-bars-drop\)/);

  it("moves everything stacked over the phone menu bar together", () => {
    expect(moving).not.toBeNull();
    const together = moving![1].split(",").map((selector) => selector.trim());
    // Every phone surface placed above the bar (bottom offset from --bottom-nav-height) moves with it.
    const stacked = new Set<string>();
    for (const rule of css.matchAll(/([^{}]+)\{[^}]*(?:^|[\s;{])(?:bottom|inset-block-end):\s*calc\(var\(--bottom-nav-height\)[^}]*\}/g)) {
      for (const match of rule[1].matchAll(/\.([a-z-]+)\s*$/gm)) {
        stacked.add(`.${match[1]}`);
      }
    }
    expect([...stacked].sort()).toEqual([".library-menu", ".music-mini", ".storage-full-notice", ".update-banner"]);
    for (const selector of stacked) expect(together).toContain(selector);
  });

  it("slides with translate so entrances and swipes keep their transforms", () => {
    expect(css).toMatch(/transition: translate var\(--motion-menu\) var\(--ease-sheet\)/);
  });

  it("grows a glass edge from the phone viewport while the tab bar is hidden", () => {
    expect(css).toMatch(/\\.app\\[data-shell="phone"\\]::after/);
    expect(css).toMatch(/data-bars="hidden"[^}]*::after/);
    expect(css).toMatch(/backdrop-filter: saturate\\(180%\\) blur\\(24px\\)/);
  });

  it("fades tab contents without distorting them and respects reduced motion", () => {
    expect(css).toMatch(/\\.bottom-nav-item\\s*\\{[^}]*opacity: 0;[^}]*filter: blur\\(3px\\)/s);
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
    expect(css).toMatch(/translate: none !important/);
  });
});
