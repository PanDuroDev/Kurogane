import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { IS_LINUX_DESKTOP } from "../lib/platform";

type Direction = "North" | "South" | "East" | "West" | "NorthEast" | "NorthWest" | "SouthEast" | "SouthWest";

const EDGES: Direction[] = ["North", "South", "East", "West", "NorthEast", "NorthWest", "SouthEast", "SouthWest"];

/**
 * Thin strips along the window's edges that resize it. The Linux window has
 * no system frame and the page covers all of it, so nothing else catches a
 * drag on the edge. Windows and macOS resize from their own borders.
 */
export function WindowEdges({ linux = IS_LINUX_DESKTOP }: { linux?: boolean }) {
  const [fixed, setFixed] = useState(false);

  useEffect(() => {
    if (!linux || !isTauri()) return;
    let active = true;
    let stop: (() => void) | undefined;
    const appWindow = getCurrentWindow();
    const sync = () => {
      void Promise.all([appWindow.isMaximized(), appWindow.isFullscreen()])
        .then(([maximized, fullscreen]) => { if (active) setFixed(maximized || fullscreen); })
        .catch(() => {});
    };
    sync();
    void appWindow.onResized(sync).then((unlisten) => {
      if (active) stop = unlisten;
      else unlisten();
    }).catch(() => {});
    return () => {
      active = false;
      stop?.();
    };
  }, [linux]);

  if (!linux || !isTauri() || fixed) return null;
  return (
    <div className="window-edges" aria-hidden="true">
      {EDGES.map((direction) => (
        <span
          key={direction}
          className={`window-edge is-${direction.toLowerCase()}`}
          onPointerDown={(event) => {
            // Tauri resizes from a touch on the edge itself, before the page
            // hears of it. Asking a second time can crash GNOME Shell.
            if (event.button !== 0 || event.pointerType === "touch") return;
            event.preventDefault();
            void getCurrentWindow().startResizeDragging(direction).catch(() => {});
          }}
        />
      ))}
    </div>
  );
}
