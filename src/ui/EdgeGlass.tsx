import { useLayoutEffect, useRef, useState } from "react";

/**
 * The outline of a glass panel attached to one window edge. Its two corners
 * flow into that edge with concave curves of radius `inset`; the far corners
 * stay rounded by `radius`. `start` and `end` follow text direction, while
 * `top` and `bottom` attach to the corresponding screen edge. `closed` adds
 * the shared edge for clipping; an open path leaves it out for the border.
 */
export type GlassEdge = "start" | "end" | "top" | "bottom";

export function edgePanelPath(
  width: number,
  height: number,
  inset: number,
  radius: number,
  end = false,
  closed = true,
  edge: GlassEdge = "start",
): string {
  const w = width;
  const h = height;
  const i = Math.min(inset, h / 4);
  const r = Math.max(0, Math.min(radius, (w - i) / 2, (h - 2 * i) / 2));
  if (edge === "top") {
    const path = [
      `M 0 0`,
      `A ${i} ${i} 0 0 0 ${i} ${i}`,
      `L ${w - i} ${i}`,
      `A ${i} ${i} 0 0 1 ${w} 0`,
      `L ${w} ${h - r}`,
      `A ${r} ${r} 0 0 1 ${w - r} ${h}`,
      `L ${r} ${h}`,
      `A ${r} ${r} 0 0 1 0 ${h - r}`,
      `L 0 0`,
      `Z`,
    ];
    return closed ? path.join(" ") : path.slice(0, -1).join(" ");
  }
  if (edge === "bottom") {
    const path = [
      `M 0 ${h}`,
      `A ${i} ${i} 0 0 1 ${i} ${h - i}`,
      `L ${w - i} ${h - i}`,
      `A ${i} ${i} 0 0 0 ${w} ${h}`,
      `L ${w} ${r}`,
      `A ${r} ${r} 0 0 0 ${w - r} 0`,
      `L ${r} 0`,
      `A ${r} ${r} 0 0 0 0 ${r}`,
      `L 0 ${h}`,
      `Z`,
    ];
    return closed ? path.join(" ") : path.slice(0, -1).join(" ");
  }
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
export function EdgeGlass({
  inset,
  radius,
  edge = "start",
  className = "",
}: {
  inset: number;
  radius: number;
  edge?: GlassEdge;
  className?: string;
}) {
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
  const clip = box ? edgePanelPath(box.w, box.h, inset, radius, box.end, true, edge) : undefined;
  return (
    <span ref={ref} className={`edge-glass ${className}`} style={clip ? { clipPath: `path("${clip}")` } : undefined} aria-hidden="true">
      {box && (
        <svg className="edge-glass-border" width={box.w} height={box.h} focusable="false">
          {/* Centred on the outline: the clip keeps its inner half, a hairline. */}
          <path d={edgePanelPath(box.w, box.h, inset, radius, box.end, false, edge)} />
        </svg>
      )}
    </span>
  );
}
