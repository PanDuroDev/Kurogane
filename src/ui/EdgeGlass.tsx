import { useLayoutEffect, useRef, useState } from "react";

/**
 * The outline of a panel attached to the start edge of the window: it fills
 * its box except a strip of `inset` above and below, and flows into the edge
 * with concave corners of radius `inset` instead of meeting it at a right
 * angle; its far corners are rounded by `radius`. `end` mirrors it, for the
 * right edge. `closed` closes it along the edge (for a clip); open, it skips
 * the edge itself (for a border).
 */
export function edgePanelPath(width: number, height: number, inset: number, radius: number, end = false, closed = true): string {
  const w = width;
  const h = height;
  const i = Math.min(inset, h / 4);
  const r = Math.max(0, Math.min(radius, (w - i) / 2, (h - 2 * i) / 2));
  const x = (value: number) => +(end ? w - value : value).toFixed(2);
  // On the right edge the path runs the other way round, so every arc flips.
  const concave = end ? 1 : 0;
  const convex = end ? 0 : 1;
  const path = [
    `M ${x(0)} 0`,
    `A ${i} ${i} 0 0 ${concave} ${x(i)} ${i}`,
    `L ${x(w - r)} ${i}`,
    `A ${r} ${r} 0 0 ${convex} ${x(w)} ${i + r}`,
    `L ${x(w)} ${h - i - r}`,
    `A ${r} ${r} 0 0 ${convex} ${x(w - r)} ${h - i}`,
    `L ${x(i)} ${h - i}`,
    `A ${i} ${i} 0 0 ${concave} ${x(0)} ${h}`,
  ];
  return closed ? `${path.join(" ")} Z` : path.join(" ");
}

/**
 * Glass for a panel attached to the window's edge: one layer, clipped to
 * that shape, so its blur, colour and border are the same everywhere,
 * corners included. It fills its positioned parent and is measured there.
 */
export function EdgeGlass({ inset, radius, className = "" }: { inset: number; radius: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ w: number; h: number; end: boolean } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const end = getComputedStyle(element).direction === "rtl";
      const w = element.offsetWidth;
      const h = element.offsetHeight;
      setBox((last) => (last && last.w === w && last.h === h && last.end === end ? last : { w, h, end }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const clip = box ? edgePanelPath(box.w, box.h, inset, radius, box.end) : undefined;
  return (
    <span ref={ref} className={`edge-glass ${className}`} style={clip ? { clipPath: `path("${clip}")` } : undefined} aria-hidden="true">
      {box && (
        <svg className="edge-glass-border" width={box.w} height={box.h} focusable="false">
          {/* Centred on the outline: the clip keeps its inner half, a hairline. */}
          <path d={edgePanelPath(box.w, box.h, inset, radius, box.end, false)} />
        </svg>
      )}
    </span>
  );
}
