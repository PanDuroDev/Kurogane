/**
 * An SVG filter that melts shapes together, like metaballs: everything under
 * it is blurred, then cut back to solid where it is dense. Apart, each shape
 * keeps its own outline; as two near, their blurs add up between them and a
 * bridge with concave sides grows, widening as they meet and stretching thin
 * as they part. Used on a plain silhouette (never on text, which it would
 * soften) by `filter: url(#id)`. `blur` is the melt's reach in px: shapes
 * start to join about 1.3x this far apart.
 */
export function GooFilter({ id, blur }: { id: string; blur: number }) {
  return (
    <svg className="goo-filter" width="0" height="0" aria-hidden="true" focusable="false">
      <filter id={id} x="-10%" y="-40%" width="120%" height="180%" colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation={blur} />
        <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -12" />
      </filter>
    </svg>
  );
}
