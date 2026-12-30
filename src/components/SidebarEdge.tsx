import { useRef, type PointerEvent } from "react";
import { SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_SMALL, sidebarDraggedTo, sidebarPixels, type SidebarSize } from "../lib/sidebar-size";
import { isRtl, t } from "../lib/i18n";

/** The sidebar is on the right in a right-to-left page. */
const FLOW = isRtl() ? -1 : 1;

/** The sidebar's edge: drag it to resize, double-click it to switch between small and open. */
export function SidebarEdge({ size, onSize }: { size: SidebarSize; onSize: (size: SidebarSize) => void }) {
  const drag = useRef<{ from: number; width: number; size: SidebarSize } | null>(null);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    const app = event.currentTarget.closest<HTMLElement>(".app");
    if (!held || !app) return;
    held.size = sidebarDraggedTo(held.width + (event.clientX - held.from) * FLOW, held.size);
    // Straight to the page: the app is not drawn again for every pixel.
    app.dataset.sidebar = held.size.open ? "open" : "small";
    app.style.setProperty("--sidebar-width", `${sidebarPixels(held.size)}px`);
  };
  const end = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    if (!held) return;
    drag.current = null;
    event.currentTarget.closest<HTMLElement>(".app")?.removeAttribute("data-sidebar-dragging");
    onSize(held.size);
  };

  return (
    <div
      className="sidebar-edge"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("Sidebar width")}
      aria-valuemin={SIDEBAR_SMALL}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={sidebarPixels(size)}
      tabIndex={0}
      data-tauri-drag-region="false"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.closest<HTMLElement>(".app")?.setAttribute("data-sidebar-dragging", "true");
        drag.current = { from: event.clientX, width: sidebarPixels(size), size };
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => onSize({ ...size, open: !size.open })}
      onKeyDown={(event) => {
        const step = (event.key === "ArrowRight" ? 16 : event.key === "ArrowLeft" ? -16 : 0) * FLOW;
        if (!step) return;
        event.preventDefault();
        if (size.open) onSize(size.width + step < SIDEBAR_MIN ? { ...size, open: false } : sidebarDraggedTo(size.width + step, size));
        else if (step > 0) onSize({ ...size, open: true });
      }}
    />
  );
}
