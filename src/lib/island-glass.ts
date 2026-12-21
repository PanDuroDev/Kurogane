import { invoke } from "@tauri-apps/api/core";
import { gooShape, type GooBounds, type GooBox } from "./goo-shape";

/*
 * On Windows the blur behind the island is drawn by Rust under this page
 * (music/island_glass.rs), so it has to be sent the pill's outline.
 */

/** How many frames the blur arrives after the page has drawn the pill. */
const FRAMES_BEHIND = 2;

/**
 * Where to put the blur: inside the pill both now and where it is heading.
 * A blur a little small hides under the pill's colour; one left outside its
 * outline would show.
 */
export function blurBox(before: GooBox, now: GooBox): GooBox {
  const ahead = (side: "left" | "top" | "right" | "bottom") => now[side] + (now[side] - before[side]) * FRAMES_BEHIND;
  return {
    left: Math.max(now.left, ahead("left")),
    top: Math.max(now.top, ahead("top")),
    right: Math.min(now.right, ahead("right")),
    bottom: Math.min(now.bottom, ahead("bottom")),
    radius: now.radius,
  };
}

/** The outlines of a box melted into the edges, as points on the page: the same shape <Goo> draws. */
export function blurOutlines(box: GooBox, bounds: GooBounds, reach: number): Array<Array<[number, number]>> {
  if (box.right - box.left < 1 || box.bottom - box.top < 1) return [];
  const place = (value: number, from: number) => +(value + from - reach).toFixed(2);
  return gooShape(box, bounds, [], reach).fill.split("Z").filter(Boolean).map((outline) =>
    outline.slice(1).split("L").map((point): [number, number] => {
      const [x, y] = point.split(" ").map(Number);
      return [place(x, box.left), place(y, box.top)];
    }));
}

/** Follows the pill: call it with the pill's box on every frame it may have moved. */
export function followWithBlur(reach: number): (box: GooBox, bounds: GooBounds) => void {
  let before: GooBox | null = null;
  let sent = "";
  return (box, bounds) => {
    const next = blurBox(before ?? box, box);
    before = box;
    const key = JSON.stringify([next, bounds]);
    if (key === sent) return;
    sent = key;
    void invoke("music_island_shape", { outlines: blurOutlines(next, bounds, reach) }).catch(() => {});
  };
}
