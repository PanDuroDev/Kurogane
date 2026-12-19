/**
 * An SVG filter that melts shapes together, like metaballs: everything under
 * it is blurred, then cut back to solid where it is dense. Apart, each shape
 * keeps its own outline; as two near, their blurs add up between them and a
 * bridge with concave sides grows, widening as they meet and stretching thin
 * as they part. Used on a plain silhouette (never on text, which it would
 * soften) by `filter: url(#id)`.
 *
 * `blur` is the melt's reach in px: shapes start to join about 1.3× this far
 * apart. `alpha` makes the solid result see-through, for glass. `shadow`
 * drops a soft shadow that follows the melted outline, outside it only, so it
 * never darkens see-through glass from below. `ring` draws a 1px border along
 * the melted outline in the filter's CSS `color` (so it can follow the theme).
 */
export function GooFilter({ id, blur, alpha = 1, shadow = false, ring = false }: {
  id: string;
  blur: number;
  alpha?: number;
  shadow?: boolean;
  ring?: boolean;
}) {
  return (
    <svg className="goo-filter" width="0" height="0" aria-hidden="true" focusable="false">
      <filter id={id} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation={blur} />
        <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -12" result="solid" />
        {shadow && (
          <>
            <feGaussianBlur in="solid" stdDeviation="18" />
            <feOffset dy="14" result="drop" />
            <feFlood floodColor="#000" floodOpacity="0.38" />
            <feComposite in2="drop" operator="in" />
            <feComposite in2="solid" operator="out" result="outside" />
          </>
        )}
        {ring && (
          <>
            <feMorphology in="solid" operator="erode" radius="1" result="inner" />
            <feComposite in="solid" in2="inner" operator="out" result="edge" />
            <feFlood floodColor="currentColor" />
            <feComposite in2="edge" operator="in" result="border" />
          </>
        )}
        <feComponentTransfer in="solid" result="glass">
          <feFuncA type="linear" slope={alpha} />
        </feComponentTransfer>
        <feMerge>
          {shadow && <feMergeNode in="outside" />}
          <feMergeNode in="glass" />
          {ring && <feMergeNode in="border" />}
        </feMerge>
      </filter>
    </svg>
  );
}
