import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { IslandLyrics } from "./IslandLyrics";

const rows = [
  { timeMs: 0, text: "First line" },
  { timeMs: 5000, text: "Second line" },
  { timeMs: 9000, text: "Third line" },
];
const scrollTo = vi.fn();
beforeEach(() => {
  scrollTo.mockClear();
  Element.prototype.scrollTo = scrollTo;
});
const lyrics = (props: Partial<Parameters<typeof IslandLyrics>[0]> = {}) => (
  <IslandLyrics rows={rows} plain={null} active={1} open running={false} clock={() => 5000} {...props} />
);

it("shows every line, with the one being sung lit", () => {
  render(lyrics());
  expect(screen.getAllByRole("listitem").map((line) => line.textContent)).toEqual(["First line", "Second line", "Third line"]);
  expect(screen.getByText("Second line").className).toContain("is-active");
  expect(screen.getByText("First line").className).toContain("is-past");
});

it("jumps to the sung line when it opens and glides from line to line", () => {
  const { rerender } = render(lyrics({ open: false }));
  expect(scrollTo).not.toHaveBeenCalled();
  rerender(lyrics());
  expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "auto" }));
  rerender(lyrics({ active: 2 }));
  expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: "smooth" }));
});

it("seeks to a picked line", async () => {
  const onSeek = vi.fn();
  render(lyrics({ onSeek }));
  await userEvent.setup().click(screen.getByText("Third line"));
  expect(onSeek).toHaveBeenCalledWith(9000);
});

it("shows lyrics that are only text", () => {
  render(lyrics({ rows: null, plain: "Just the words", active: -1 }));
  expect(screen.getByText("Just the words")).toBeTruthy();
});
