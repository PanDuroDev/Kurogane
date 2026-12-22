import { useId } from "react";

/** The four pieces of the opening splash's disc (assets/splash-mark.svg): the gaps between them draw a K. */
const PIECES = [
  "M314 263.16A318 318 0 0 0 314 760.84Z",
  "M392 217.51A318 318 0 0 1 708.1 261.66L392 483Z",
  "M392 806.49A318 318 0 0 0 708.1 762.34L392 541Z",
];
const GATE = "M479.6 512H830A318 318 0 0 1 761.39 709.31Z";

/**
 * The app's mark. `filled` (0 to 1) fills it clockwise from the top, over a
 * faint copy of itself, so it can stand for progress.
 */
export function AppMark({ filled = 1 }: { filled?: number }) {
  const id = useId();
  const url = (name: string) => `url(#${id}${name})`;
  const piece = (path: string, glass: string) => (
    <g key={path}>
      <path d={path} fill={url("edge")} stroke={url("edge")} strokeWidth="28" />
      <path d={path} fill={url(glass)} stroke={url(glass)} strokeWidth="17" />
    </g>
  );
  return (
    <svg className="app-mark" viewBox="180 180 664 664" strokeLinejoin="round" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}glass`} gradientUnits="userSpaceOnUse" x1="253" y1="240" x2="800" y2="800">
          <stop className="splash-tone-1" /><stop className="splash-tone-2" offset=".45" /><stop className="splash-tone-3" offset="1" />
        </linearGradient>
        <linearGradient id={`${id}gate`} gradientUnits="userSpaceOnUse" x1="480" y1="512" x2="830" y2="700">
          <stop className="splash-tone-4" /><stop className="splash-tone-5" offset="1" />
        </linearGradient>
        <linearGradient id={`${id}edge`} gradientUnits="userSpaceOnUse" x1="280" y1="280" x2="744" y2="744">
          <stop className="splash-edge-1" /><stop className="splash-edge-2" offset="1" />
        </linearGradient>
        <mask id={`${id}sweep`} maskUnits="userSpaceOnUse" x="150" y="150" width="724" height="724">
          {/* A stroke as wide as the radius: its length is the slice that shows. */}
          <circle className="app-mark-sweep" cx="512" cy="512" r="180" pathLength="1" fill="none" stroke="#fff" strokeWidth="360"
            transform="rotate(-90 512 512)" style={{ strokeDashoffset: 1 - filled }} />
        </mask>
      </defs>
      <g className="app-mark-track">
        {[...PIECES, GATE].map((path) => <path key={path} d={path} strokeWidth="28" />)}
      </g>
      <g mask={url("sweep")}>
        {PIECES.map((path) => piece(path, "glass"))}
        {piece(GATE, "gate")}
      </g>
    </svg>
  );
}
