import { useLayoutEffect, useRef } from "react";
import { gooShape, type GooBounds, type GooBox } from "../lib/goo-shape";

/*
 * The app's one gooey effect. Whatever holds a <Goo> gets a glass surface
 * that melts into the window's edge, on any side, and into any other <Goo>
 * it touches (lib/goo-shape.ts draws the shape, styles/ui/goo.css its glass).
 *
 * One loop follows them all: it wakes when something they sit in starts to
 * move, redraws them on each frame from where they really are, and sleeps
 * again once they rest.
 */

type Item = { box: HTMLElement; glass: HTMLElement; line: SVGPathElement; reach: number; onMove?: OnMove };
/** Where the box is, and the edges it can melt into. */
type OnMove = (box: GooBox, bounds: GooBounds) => void;

const items = new Set<Item>();
/** Frames without movement before the loop sleeps; a spring pauses for a few as it turns. */
const REST_FRAMES = 12;
let frame = 0;
let still = 0;
let drawn = "";

function draw() {
  // The page's sides, not the window's: a scrollbar's room lies between them.
  const { left: start, right: end } = document.documentElement.getBoundingClientRect();
  const height = document.documentElement.clientHeight;
  const boxes = Array.from(items, (item) => {
    const { left, top, right, bottom, width: shown } = item.box.getBoundingClientRect();
    // While it grows in, the element is drawn smaller than it is laid out.
    const scale = shown / item.box.offsetWidth || 1;
    const radius = parseFloat(getComputedStyle(item.box).borderBottomLeftRadius) || 0;
    return { item, scale, at: { left, top, right, bottom, radius } };
  });
  for (const { item, scale, at } of boxes) {
    item.onMove?.({ ...at, radius: at.radius * scale }, { left: start, top: 0, right: end, bottom: height });
  }
  const now = `${start} ${end} ${height} ${boxes.map(({ at }) => `${at.left.toFixed(2)} ${at.top.toFixed(2)} ${at.right.toFixed(2)} ${at.bottom.toFixed(2)} ${at.radius}`).join("|")}`;
  if (now === drawn) return false;
  drawn = now;
  for (const { item, scale, at } of boxes) {
    if (at.right - at.left < 1) continue;
    const size = (value: number) => value / scale;
    const resize = (box: GooBox): GooBox =>
      ({ left: size(box.left), top: size(box.top), right: size(box.right), bottom: size(box.bottom), radius: box.radius });
    const { fill, line } = gooShape(
      resize(at),
      { left: size(start), top: 0, right: size(end), bottom: size(height) },
      boxes.filter((other) => other.item !== item).map((other) => resize(other.at)),
      item.reach,
    );
    item.glass.style.visibility = fill ? "" : "hidden";
    if (fill) item.glass.style.clipPath = `path(evenodd, "${fill}")`;
    item.line.setAttribute("d", line);
  }
  return true;
}

function tick() {
  still = draw() ? 0 : still + 1;
  frame = still < REST_FRAMES && items.size ? requestAnimationFrame(tick) : 0;
}

function wake() {
  still = 0;
  if (!frame) frame = requestAnimationFrame(tick);
}

const onMove = (event: Event) => {
  const target = event.target;
  if (!(target instanceof Node)) return;
  for (const { box } of items) {
    if (target.contains(box) || box.parentElement?.contains(target)) return wake();
  }
};
const MOVES = ["transitionrun", "transitionstart", "animationstart"] as const;

function follow(item: Item) {
  if (!items.size) {
    for (const move of MOVES) document.addEventListener(move, onMove);
    window.addEventListener("resize", wake);
  }
  items.add(item);
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(wake);
  observer?.observe(item.box);
  return () => {
    observer?.disconnect();
    items.delete(item);
    drawn = "";
    if (items.size) return wake();
    for (const move of MOVES) document.removeEventListener(move, onMove);
    window.removeEventListener("resize", wake);
  };
}

/**
 * The gooey glass of the element it is in. It fills that element, takes its
 * corner radius, and starts to melt `reach` px away from an edge: keep
 * `reach` at or under the element's gap to the edge, so it rests apart.
 * `onMove` hears where it is on every frame it may have moved, and a few after.
 */
export function Goo({ reach, className = "", onMove }: { reach: number; className?: string; onMove?: OnMove }) {
  const box = useRef<HTMLSpanElement>(null);
  const glass = useRef<HTMLSpanElement>(null);
  const line = useRef<SVGPathElement>(null);
  useLayoutEffect(() => follow({ box: box.current!, glass: glass.current!, line: line.current!, reach, onMove }), [reach, onMove]);
  // Drawn before it is first seen, and again when its owner changes: with
  // animations off, a move starts no transition to hear of.
  useLayoutEffect(() => {
    draw();
    wake();
  });
  return (
    <span ref={box} className={`goo ${className}`} aria-hidden="true">
      <span ref={glass} className="goo-glass" style={{ inset: -reach }}>
        <svg className="goo-line" focusable="false"><path ref={line} /></svg>
      </span>
    </span>
  );
}
