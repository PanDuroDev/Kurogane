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

  it("preserves the scroll-state invariants across generated traces", () => {
    // Deterministic property-style coverage: every transition must keep a
    // finite, clamped scroll position and must not hide bars when there is
    // too little page content to make hiding useful.
    const rooms = [0, 1, BARS_MIN_ROOM - 1, BARS_MIN_ROOM, 320, ROOM];
    const positions = [-120, 0, 1, 32, 63, 64, 65, 120, 280, 640, ROOM - 1, ROOM, ROOM + 120];

    for (const room of rooms) {
      let state = BARS_SHOWN;
      for (const requestedTop of positions) {
        state = nextBars(state, requestedTop, room);

        expect(Number.isFinite(state.top)).toBe(true);
        expect(Number.isFinite(state.travel)).toBe(true);
        expect(state.top).toBeGreaterThanOrEqual(0);
        expect(state.top).toBeLessThanOrEqual(room);
        if (room < BARS_MIN_ROOM) expect(state.hidden).toBe(false);
        if (state.top < BARS_REVEAL_TOP) expect(state.hidden).toBe(false);
      }
    }
  });

  it("keeps the result independent of overscroll distance beyond either edge", () => {
    const atTop = nextBars(BARS_SHOWN, -500, ROOM);
    expect(atTop.top).toBe(0);
    expect(atTop.hidden).toBe(false);

    const atEnd = scrollThrough([100, 300, ROOM]);
    const modestBounce = nextBars(atEnd, ROOM + 20, ROOM);
    const largeBounce = nextBars(atEnd, ROOM + 500, ROOM);
    expect(largeBounce).toEqual(modestBounce);
    expect(largeBounce.hidden).toBe(true);
  });
});

describe("bottom bar CSS", () => {
  const css = ["src/App.tsx", "src/styles/shell/layout.css", "src/styles/pages/music.css", "src/styles/finish/macos-finish.css", "src/styles/finish/platform-polish.css"]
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

  const ruleBody = (selector: RegExp) => css.match(selector)?.[1] ?? "";
  const edgeRule = ruleBody(/\.app\[data-shell="phone"\] \.bottom-nav-edge-glass\s*\{([^}]*)\}/);
  const hiddenEdgeRule = ruleBody(
    /\.app\[data-shell="phone"\]\[data-phone-nav="true"\]\[data-bars="hidden"\]:not\(:has\(\.bottom-nav:focus-within\)\) \.bottom-nav-edge-glass\s*\{([^}]*)\}/,
  );
  const hiddenItemsRule = ruleBody(
    /\.app\[data-shell="phone"\]\[data-phone-nav="true"\]\[data-bars="hidden"\]:not\(:has\(\.bottom-nav:focus-within\)\) \.bottom-nav-item\s*\{([^}]*)\}/,
  );

  it("shows a glass edge only while the phone tab bar is tucked away", () => {
    expect(edgeRule).toContain("height: calc(var(--bottom-nav-height, 68px) + 10px + env(safe-area-inset-bottom, 0px));");
    expect(edgeRule).toContain("backdrop-filter: saturate(180%) blur(24px);");
    expect(hiddenEdgeRule).toContain("opacity: 1;");
    expect(hiddenEdgeRule).toContain("transform: translateY(0) scale(1);");
    expect(edgeRule).toContain("pointer-events: none;");
    expect(css).toContain("edge=\"bottom\" inset={20} radius={22}");
  });

  it("fades the tab contents without distorting them", () => {
    expect(hiddenItemsRule).toContain("opacity: 0;");
    expect(hiddenItemsRule).not.toContain("filter:");
    expect(hiddenItemsRule).toContain("translate: 0 7px;");
    expect(hiddenItemsRule).toContain("pointer-events: none;");
  });

  it("disables the edge surface, bar and item transitions when reduced motion is preferred", () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.app\[data-shell="phone"\] \.bottom-nav-edge-glass,\s*\.app\[data-shell="phone"\] \.bottom-nav,\s*\.app\[data-shell="phone"\] \.bottom-nav-item\s*\{\s*transition: none !important;/,
    );
    expect(css).toMatch(/\.app\[data-shell="phone"\] \.bottom-nav-item\s*\{[^}]*translate: none !important;/);
    expect(css).toMatch(/\.app\[data-shell="phone"\] \.bottom-nav-edge-glass\s*,/);
  });
});
