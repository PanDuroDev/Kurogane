import { useEffect, useRef, useState, type RefObject } from "react";

/*
 * Phones tuck the bottom menu bar away while the page scrolls down and bring
 * it back as soon as it scrolls up, like YouTube. App puts the answer on
 * `.app[data-bars]`; the CSS (shell/layout.css) moves the bar and everything
 * stacked over it.
 */

export interface BarsScroll {
  hidden: boolean;
  /** Where the page was at the last scroll. */
  top: number;
  /** How far it has moved in one direction since it last turned. */
  travel: number;
}

export const BARS_SHOWN: BarsScroll = { hidden: false, top: 0, travel: 0 };

/** Near the top the bars always show. */
export const BARS_REVEAL_TOP = 64;
/** A page with less to scroll than this keeps its bars: hiding them would save nothing. */
export const BARS_MIN_ROOM = 160;
const HIDE_AFTER = 24;
const SHOW_AFTER = 12;

/**
 * The bars after the page scrolled to `top`, out of `room` pixels it can
 * scroll. Small moves and the bounce past either end change nothing.
 */
export function nextBars(state: BarsScroll, top: number, room: number): BarsScroll {
  if (room < BARS_MIN_ROOM) return BARS_SHOWN;
  const at = Math.min(Math.max(top, 0), room);
  const delta = at - state.top;
  if (delta === 0) return state;
  const travel = Math.sign(delta) === Math.sign(state.travel) ? state.travel + delta : delta;
  let hidden = state.hidden;
  if (at < BARS_REVEAL_TOP) hidden = false;
  else if (travel >= HIDE_AFTER) hidden = true;
  else if (travel <= -SHOW_AFTER) hidden = false;
  return { hidden, top: at, travel };
}

/**
 * Whether the phone bars are tucked away. `enabled` is false where there is
 * no menu bar; `blocked` while a menu or Now Playing is open, which always
 * shows them. A new page starts with them shown.
 */
export function useBottomBarsHidden(
  enabled: boolean,
  blocked: boolean,
  pageKey: string,
  mainRef: RefObject<HTMLElement | null>,
): boolean {
  const [hidden, setHidden] = useState(false);
  const stateRef = useRef(BARS_SHOWN);
  const active = enabled && !blocked;

  useEffect(() => {
    const scroller = () => {
      const main = mainRef.current;
      return main && /auto|scroll/.test(getComputedStyle(main).overflowY) ? main : document.scrollingElement;
    };
    const page = scroller();
    stateRef.current = { ...BARS_SHOWN, top: page?.scrollTop ?? 0 };
    setHidden(false);
    if (!active) return;
    const onScroll = (event: Event) => {
      // Shelves, lists and menus scroll too; only the page itself counts.
      if (event.target !== document && event.target !== mainRef.current) return;
      const element = scroller();
      if (!element) return;
      const next = nextBars(stateRef.current, element.scrollTop, element.scrollHeight - element.clientHeight);
      stateRef.current = next;
      setHidden(next.hidden);
    };
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", onScroll, { capture: true });
  }, [active, pageKey, mainRef]);

  return active && hidden;
}
