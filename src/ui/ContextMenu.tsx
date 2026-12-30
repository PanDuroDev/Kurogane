import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";
import { canMove, EASE, exits } from "../lib/motion";
import { BACK_DISMISSAL_PRIORITY, registerBackDismissal } from "../lib/navigation-history";
import { isRtl } from "../lib/i18n";
import { usePhoneWidth } from "../lib/phone-width";
import { cardCopy } from "./card-copy";

export type ContextMenuItem = {
  label: string;
  icon: IconName;
  onSelect: () => void;
  /** Takes something away: red, and last in the menu. */
  destructive?: boolean;
  /** Leaves the menu up, for an item that changes what the menu shows. */
  keepOpen?: boolean;
};

export type ContextMenuPoint = {
  x: number;
  y: number;
  /** The card the menu is about. It stays sharp over the blur, and the menu goes beside it. */
  card?: HTMLElement;
};

const MARGIN = 8;
/** Between a card and its menu. */
const GAP = 12;

/** The press point of a contextmenu event; keyboard menu keys report 0,0, so they use the element's centre. */
export function contextMenuPoint(event: ReactMouseEvent): ContextMenuPoint {
  if (event.clientX !== 0 || event.clientY !== 0) return { x: event.clientX, y: event.clientY };
  const box = event.currentTarget.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

/** For the menu of a card: the card itself, wherever on it the press was. */
export function cardMenuPoint(event: ReactMouseEvent, card = event.currentTarget as HTMLElement): ContextMenuPoint {
  return { ...contextMenuPoint(event), card };
}

const clamp = (value: number, max: number) => Math.max(MARGIN, Math.min(value, max - MARGIN));

/** A row of a list: too wide for a menu at its side. */
const isRow = (card: DOMRect) => card.width > card.height * 3;

/**
 * Where a card's menu goes on a computer: at the end side of the card, level
 * with its top; else at the other side; else, and for rows, under it or over it.
 */
function besideCard(card: DOMRect, width: number, height: number) {
  const rtl = isRtl();
  const right = card.right + GAP;
  const left = card.left - GAP - width;
  const fits = (at: number) => at >= MARGIN && at + width <= window.innerWidth - MARGIN;
  const side = isRow(card) ? undefined : (rtl ? [left, right] : [right, left]).find(fits);
  if (side !== undefined) {
    return { left: side, top: clamp(card.top, window.innerHeight - height), origin: `top ${side === right ? "left" : "right"}` };
  }
  const under = card.bottom + GAP + height <= window.innerHeight - MARGIN;
  return {
    left: clamp(rtl ? card.left : card.right - width, window.innerWidth - width),
    top: clamp(under ? card.bottom + GAP : card.top - GAP - height, window.innerHeight - height),
    origin: `${under ? "top" : "bottom"} ${rtl ? "left" : "right"}`,
  };
}

type CardPlace = { card: HTMLElement; left: number; top: number; scale: number };
/** The card of a menu that is closing, for its next step: that one takes the card from there. */
let handedOver: CardPlace | null = null;

/**
 * The app's own right-click / long-press menu, used instead of the WebView's.
 * It opens at the press point and flips to stay on screen; with a `card` it
 * opens beside the card, and on phones always at the bottom of the screen with
 * the card over it. Pressing outside it, scrolling, resizing or Escape closes
 * it; the outside press only closes it and never reaches the page.
 */
export function ContextMenu({
  x,
  y,
  card,
  label,
  title,
  note,
  items,
  onClose,
}: ContextMenuPoint & {
  /** Accessible name of the menu. */
  label: string;
  /** Optional heading shown above the items. */
  title?: string;
  /** A line of text above the items, such as what is loading or what failed. */
  note?: string;
  items: ContextMenuItem[];
  onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const copy = useRef<HTMLDivElement>(null);
  const cardPlace = useRef<CardPlace | null>(null);
  const docked = usePhoneWidth() && card !== undefined;
  const [place, setPlace] = useState<{ left?: number; top?: number; origin: string } | null>(null);

  useEffect(() => registerBackDismissal(onClose, BACK_DISMISSAL_PRIORITY.menu), [onClose]);

  useLayoutEffect(() => {
    const picture = copy.current;
    if (!card || !picture) return;
    const draw = () => picture.replaceChildren(cardCopy(card));
    draw();
    // A picture that comes while the menu is open is shown too, once the page has it.
    const onLoad = () => requestAnimationFrame(draw);
    card.addEventListener("load", onLoad, true);
    picture.classList.toggle("is-row", isRow(card.getBoundingClientRect()));
    return () => {
      card.removeEventListener("load", onLoad, true);
      handedOver = cardPlace.current;
      queueMicrotask(() => { handedOver = null; });
    };
  }, [card]);

  useLayoutEffect(() => {
    const box = menu.current;
    if (!box) return;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    if (!card) {
      const openLeft = isRtl() ? x - width >= MARGIN : x + width + MARGIN > window.innerWidth;
      const openUp = y + height + MARGIN > window.innerHeight;
      setPlace({
        left: clamp(openLeft ? x - width : x, window.innerWidth - width),
        top: clamp(openUp ? y - height : y, window.innerHeight - height),
        origin: `${openUp ? "bottom" : "top"} ${openLeft ? "right" : "left"}`,
      });
      return;
    }

    const home = card.getBoundingClientRect();
    let next: CardPlace = { card, left: home.left, top: home.top, scale: 1 };
    if (docked) {
      // The styles put the menu at the bottom; the card goes over it, smaller if it must.
      const roof = MARGIN + (parseFloat(getComputedStyle(box.parentElement!).paddingTop) || 0);
      const floor = box.offsetTop - GAP;
      const scale = Math.max(0, Math.min(1, (floor - roof) / home.height, (window.innerWidth - 4 * MARGIN) / home.width)) || 0;
      next = { card, left: (window.innerWidth - home.width * scale) / 2, top: floor - home.height * scale, scale };
      setPlace({ origin: "bottom" });
    } else {
      setPlace(besideCard(home, width, height));
    }

    const picture = copy.current!;
    const step = handedOver?.card === card ? handedOver : null;
    // Already shown: from where it is now, which may be on its way.
    const seen = cardPlace.current && picture.getBoundingClientRect();
    const before = seen
      ? { left: seen.left, top: seen.top, scale: seen.width / home.width }
      : step ?? { left: home.left, top: home.top, scale: 1 };
    // The blur is there already in a menu's next step.
    if (step) box.parentElement!.classList.add("is-next");
    cardPlace.current = next;
    Object.assign(picture.style, { left: `${next.left}px`, top: `${next.top}px`, width: `${home.width}px`, height: `${home.height}px`, scale: String(next.scale) });
    picture.style.setProperty("--home", `${home.left - next.left}px ${home.top - next.top}px`);
    if (canMove() && (before.left !== next.left || before.top !== next.top)) {
      for (const running of picture.getAnimations()) running.cancel();
      picture.animate(
        [{ translate: `${before.left - next.left}px ${before.top - next.top}px`, scale: String(before.scale) }, { translate: "0 0", scale: String(next.scale) }],
        { duration: 320, easing: EASE },
      );
    }
  }, [x, y, card, docked, note, items.length]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={exits.context}
      className={`card-menu-layer${docked ? " is-docked" : ""}`}
      data-tauri-drag-region="false"
      onPointerDown={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) { event.preventDefault(); onClose(); }
      }}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        ref={menu}
        className="card-context-menu"
        role="menu"
        aria-label={label}
        style={place
          ? { left: place.left, top: place.top, transformOrigin: place.origin }
          : { ...(docked ? {} : { left: x, top: y }), visibility: "hidden" }}
      >
        {title && <p className="card-context-title" dir="auto" aria-hidden="true">{title}</p>}
        {note && <p className="card-context-note" role="status">{note}</p>}
        {items.map((item) => (
          <button key={item.label} type="button" role="menuitem" className={item.destructive ? "is-destructive" : undefined} onClick={() => { if (!item.keepOpen) onClose(); item.onSelect(); }}>
            <span>{item.label}</span>
            <Icon name={item.icon} size={16} />
          </button>
        ))}
      </div>
      {card && <div ref={copy} className="card-menu-card" aria-hidden="true" inert />}
    </div>,
    document.body,
  );
}
