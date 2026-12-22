import { act, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { STORAGE_FULL_EVENT } from "../lib/storage-warning";
import { dismissToast, notify } from "../lib/toasts";
import { render, screen } from "../test/test-utils";
import Toasts from "./Toasts";

afterEach(() => {
  act(() => ["storage-full", "sample"].forEach(dismissToast));
  vi.useRealTimers();
});

it("keeps the full-storage message until it is dismissed, and takes the others away", () => {
  vi.useFakeTimers();
  render(<Toasts />);
  act(() => {
    window.dispatchEvent(new Event(STORAGE_FULL_EVENT));
    notify({ id: "sample", title: "Something failed" });
  });
  expect(screen.getAllByRole("alert")).toHaveLength(2);

  act(() => void vi.advanceTimersByTime(60_000));
  expect(screen.getByRole("alert").textContent).toContain("Couldn't save your changes");

  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows the same message once", () => {
  render(<Toasts />);
  act(() => {
    notify({ id: "sample", title: "First" });
    notify({ id: "sample", title: "Second" });
  });
  expect(screen.getAllByRole("alert").map((toast) => toast.textContent)).toEqual(["Second"]);
});
