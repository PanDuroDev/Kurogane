import { useEffect, useRef, type CSSProperties } from "react";
import type { LyricRow } from "../../lib/lyrics-timing";
import { prefersReducedMotion } from "../../lib/motion";
import { SungWords } from "./SungWords";
import { t } from "../../lib/i18n";

/** How long the list stays where the listener scrolled it. */
const SCROLL_HOLD_MS = 3500;

/**
 * All of the song's lyrics, beside the controls in the open island: the same
 * list as Now Playing, with the line being sung lit and the rest fading away.
 */
export function IslandLyrics({ rows, plain, active, open, running, clock, onSeek }: {
  /** Timed lines, or none for lyrics that are only text. */
  rows: LyricRow[] | null;
  plain: string | null;
  /** The row being sung, or -1. */
  active: number;
  open: boolean;
  running: boolean;
  /** The time in the lyrics' own milliseconds. */
  clock: () => number;
  /** A line was picked, in the lyrics' own milliseconds. None when they don't follow the song. */
  onSeek?: (ms: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const scrolledAt = useRef(0);
  const placed = useRef(false);
  useEffect(() => {
    if (!open) {
      // The next time it opens, it opens at the line being sung.
      placed.current = false;
      scrolledAt.current = 0;
      return;
    }
    const line = box.current?.querySelectorAll<HTMLElement>("li")[Math.max(active, 0)];
    if (!box.current || !line || Date.now() - scrolledAt.current < SCROLL_HOLD_MS) return;
    box.current.scrollTo({
      top: line.offsetTop - box.current.clientHeight * 0.32,
      behavior: placed.current && !prefersReducedMotion() ? "smooth" : "auto",
    });
    placed.current = true;
  }, [active, open, rows]);

  return (
    <div ref={box} className="island-lyrics" onWheel={() => { scrolledAt.current = Date.now(); }}>
      {rows ? (
        <ol aria-label={t("Lyrics")}>
          {rows.map((row, index) => (
            <li
              key={`${row.timeMs}-${index}`}
              className={`${index === active ? "is-active" : index < active ? "is-past" : ""}${row.rest ? " is-rest" : ""}`}
              style={{ "--distance": active < 0 ? 0 : Math.min(Math.abs(index - active), 5) } as CSSProperties}
              dir="auto"
              onClick={onSeek && (() => {
                scrolledAt.current = 0;
                onSeek(row.timeMs);
              })}
            >
              {index === active && row.words?.length
                ? <SungWords words={row.words} clock={clock} running={running && open} />
                : row.text}
            </li>
          ))}
        </ol>
      ) : <p dir="auto">{plain}</p>}
    </div>
  );
}
