import { invoke } from "@tauri-apps/api/core";
import type { GooBox } from "./goo-shape";

/*
 * On Windows the blur behind the island is drawn by Rust under this page
 * (music/island_glass.rs), so it has to be told where the pill is.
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

/** Follows the pill: call it with the pill's box on every frame it may have moved. */
export function followWithBlur(): (box: GooBox) => void {
  let before: GooBox | null = null;
  let sent = "";
  return (box) => {
    const { left, top, right, bottom, radius } = blurBox(before ?? box, box);
    before = box;
    const shape = { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top), radius };
    const key = JSON.stringify(shape);
    if (key === sent) return;
    sent = key;
    void invoke("music_island_shape", { shape }).catch(() => {});
  };
}
