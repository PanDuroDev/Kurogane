import { keepsNativeContextMenu } from "./native-context-menu";

const HOLD_MS = 500;
/** A finger that moves further than this scrolls or drags. */
const MOVE_PX = 10;

/**
 * iOS sends no contextmenu event for a long press, so the app's own menus never
 * opened there. This sends one after a finger has rested on something. When a
 * menu took it, the lifted finger doesn't also press what is under it.
 * Install it before the native menu guard, which claims every event.
 */
export function installLongPressMenu(doc: Document = document): () => void {
  let timer = 0;
  let start: { id: number; x: number; y: number } | null = null;
  let sent: MouseEvent | null = null;
  let taken: boolean | null = null;
  let swallowClick = false;

  const cancel = () => {
    window.clearTimeout(timer);
    start = null;
  };
  const onDown = (event: PointerEvent) => {
    cancel();
    swallowClick = false;
    if (event.pointerType !== "touch" || !event.isPrimary) return;
    const target = event.target;
    if (!(target instanceof Element) || keepsNativeContextMenu(target, "") || target.closest('input[type="range"]')) return;
    const { clientX, clientY } = event;
    start = { id: event.pointerId, x: clientX, y: clientY };
    timer = window.setTimeout(() => {
      start = null;
      if (!target.isConnected) return;
      taken = null;
      sent = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, composed: true, clientX, clientY, button: 2 });
      target.dispatchEvent(sent);
      // A menu that stops the event keeps it from reaching onMenu.
      swallowClick = taken ?? sent.defaultPrevented;
      sent = null;
    }, HOLD_MS);
  };
  const onMove = (event: PointerEvent) => {
    if (start?.id === event.pointerId && Math.hypot(event.clientX - start.x, event.clientY - start.y) > MOVE_PX) cancel();
  };
  const onMenu = (event: MouseEvent) => { if (event === sent) taken = event.defaultPrevented; };
  const onClick = (event: MouseEvent) => {
    // A press from a keyboard or a script has no place on the screen.
    if (!swallowClick || event.detail === 0) return;
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  };

  doc.addEventListener("pointerdown", onDown, true);
  doc.addEventListener("pointermove", onMove, true);
  doc.addEventListener("pointerup", cancel, true);
  doc.addEventListener("pointercancel", cancel, true);
  doc.addEventListener("scroll", cancel, true);
  doc.addEventListener("click", onClick, true);
  doc.addEventListener("contextmenu", onMenu);
  return () => {
    cancel();
    doc.removeEventListener("pointerdown", onDown, true);
    doc.removeEventListener("pointermove", onMove, true);
    doc.removeEventListener("pointerup", cancel, true);
    doc.removeEventListener("pointercancel", cancel, true);
    doc.removeEventListener("scroll", cancel, true);
    doc.removeEventListener("click", onClick, true);
    doc.removeEventListener("contextmenu", onMenu);
  };
}
