import { beforeEach, expect, it } from "vitest";
import { readSidebarSize, sidebarDraggedTo, sidebarPixels, writeSidebarSize } from "./sidebar-size";

beforeEach(() => localStorage.clear());

it("starts small and remembers the size it was given", () => {
  expect(sidebarPixels(readSidebarSize())).toBe(100);
  writeSidebarSize({ open: true, width: 260 });
  expect(readSidebarSize()).toEqual({ open: true, width: 260 });
});

it("snaps small when dragged narrow, and opens again at the width it had", () => {
  const small = sidebarDraggedTo(120, { open: true, width: 260 });
  expect(small).toEqual({ open: false, width: 260 });
  expect(sidebarDraggedTo(150, small)).toEqual({ open: true, width: 180 });
  expect(sidebarDraggedTo(900, small)).toEqual({ open: true, width: 340 });
});

it("ignores a saved size it can't read", () => {
  localStorage.setItem("a3:device:sidebar", "{");
  expect(readSidebarSize().open).toBe(false);
  localStorage.setItem("a3:device:sidebar", JSON.stringify({ open: true, width: "wide" }));
  expect(readSidebarSize()).toEqual({ open: true, width: 232 });
});
