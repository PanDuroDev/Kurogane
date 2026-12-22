import { useLayoutEffect, useRef } from "react";
import { prefersReducedMotion } from "../../lib/motion";

/** How far the text fades where it goes on past the edge. */
const FADE_PX = 16;
/** The longest a line takes to move past; a line held for longer waits at its end. */
const LONGEST_MS = 6000;

/** Fades the ends of `frame` its text goes on past, and only those (--fade-left, --fade-right). */
export function fadeEnds(frame: HTMLElement) {
  const over = frame.scrollWidth - frame.clientWidth;
  const rtl = getComputedStyle(frame).direction === "rtl";
  const left = over > 0 ? (rtl ? over + frame.scrollLeft : frame.scrollLeft) : 0;
  frame.style.setProperty("--fade-left", `${Math.min(FADE_PX, Math.max(0, left))}px`);
  frame.style.setProperty("--fade-right", `${Math.min(FADE_PX, Math.max(0, over - left))}px`);
}

/** How much of a long line has moved past, 0 to 1: it waits at both ends, so they can be read. */
export function linePassed(ms: number, from: number, to: number): number {
  const length = Math.min(LONGEST_MS, to - from);
  if (length <= 0) return 0;
  return Math.min(1, Math.max(0, ((ms - from) / length - 0.2) / 0.6));
}

/**
 * A line without word timing. One wider than its parent moves past while it is sung.
 */
export function LyricLine({ text, from, to, clock, running }: {
  text: string;
  /** When the line starts and ends, in the lyrics' own milliseconds. */
  from: number;
  to: number;
  clock: () => number;
  running: boolean;
}) {
  const root = useRef<HTMLSpanElement>(null);
  const paint = useRef(() => {});
  paint.current = () => {
    const frame = root.current?.parentElement;
    if (!frame) return;
    const passed = linePassed(clock(), from, to);
    const share = prefersReducedMotion() ? Math.round(passed) : passed;
    const across = Math.max(0, frame.scrollWidth - frame.clientWidth) * share;
    frame.scrollLeft = getComputedStyle(frame).direction === "rtl" ? -across : across;
    fadeEnds(frame);
  };
  useLayoutEffect(() => paint.current());
  useLayoutEffect(() => {
    if (!running) return;
    let frame = requestAnimationFrame(function tick() {
      paint.current();
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [running]);
  return <span ref={root}>{text}</span>;
}
