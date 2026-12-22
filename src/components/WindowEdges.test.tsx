import { render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const win = vi.hoisted(() => ({
  maximized: false,
  startResizeDragging: vi.fn(() => Promise.resolve()),
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    isMaximized: () => Promise.resolve(win.maximized),
    isFullscreen: () => Promise.resolve(false),
    onResized: () => Promise.resolve(() => {}),
    startResizeDragging: win.startResizeDragging,
  }),
}));

import { fireEvent, waitFor } from "@testing-library/react";
import { WindowEdges } from "./WindowEdges";

beforeEach(() => {
  win.maximized = false;
  win.startResizeDragging.mockClear();
});

it("resizes the Linux window from the edge that was pressed", () => {
  const { container } = render(<WindowEdges linux />);
  fireEvent.pointerDown(container.querySelector(".window-edge.is-southeast")!, { button: 0 });
  expect(win.startResizeDragging).toHaveBeenCalledWith("SouthEast");
});

it("leaves a touch on the edge to Tauri, which has already started the resize", () => {
  const { container } = render(<WindowEdges linux />);
  const press = new MouseEvent("pointerdown", { bubbles: true, button: 0 });
  Object.defineProperty(press, "pointerType", { value: "touch" });
  fireEvent(container.querySelector(".window-edge.is-east")!, press);
  expect(win.startResizeDragging).not.toHaveBeenCalled();
});

it("has no edges off Linux, or while the window is maximized", async () => {
  expect(render(<WindowEdges linux={false} />).container.querySelector(".window-edges")).toBeNull();
  win.maximized = true;
  const { container } = render(<WindowEdges linux />);
  await waitFor(() => expect(container.querySelector(".window-edges")).toBeNull());
});
