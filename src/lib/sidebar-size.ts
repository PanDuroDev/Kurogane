/**
 * How wide the sidebar is on this device: small, with an icon over each name,
 * or open at a width the listener drags it to.
 */
export type SidebarSize = { open: boolean; width: number };

const KEY = "a3:device:sidebar";
export const SIDEBAR_SMALL = 100;
export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 340;
const SIDEBAR_USUAL = 232;
/** Dragged narrower than this, it becomes small; wider, it opens. */
const SIDEBAR_SNAP = 145;

const within = (width: number) => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width)));

export function readSidebarSize(): SidebarSize {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<SidebarSize> | null;
    if (value) {
      const width = Number.isFinite(value.width) ? within(value.width as number) : SIDEBAR_USUAL;
      return { open: value.open === true, width };
    }
  } catch {
    // Unreadable: the usual size.
  }
  return { open: false, width: SIDEBAR_USUAL };
}

export function writeSidebarSize(size: SidebarSize): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(size));
  } catch {
    // The size just isn't remembered.
  }
}

export const sidebarPixels = (size: SidebarSize) => size.open ? size.width : SIDEBAR_SMALL;

/** The size for an edge dragged to `x`. Made small, it keeps the width it opens at. */
export const sidebarDraggedTo = (x: number, size: SidebarSize): SidebarSize =>
  x < SIDEBAR_SNAP ? { ...size, open: false } : { open: true, width: within(x) };
