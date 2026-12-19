import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { EPISODES_PER_PAGE, EpisodePager, pageOf } from "./Pager";

const episodes = Array.from({ length: 30 }, (_, index) => index + 1);

it("shows episodes twelve at a time", () => {
  expect(EPISODES_PER_PAGE).toBe(12);
  expect(pageOf(episodes, 2, EPISODES_PER_PAGE)).toEqual({ page: 2, shown: episodes.slice(12, 24) });
});

it("lands a page saved under a larger page size on the last page", () => {
  // Page 5 of 25 is past the end of thirty episodes at twelve a page.
  expect(pageOf(episodes, 5, EPISODES_PER_PAGE)).toEqual({ page: 3, shown: [25, 26, 27, 28, 29, 30] });
});

it("labels the range and the page", () => {
  render(<EpisodePager page={3} perPage={EPISODES_PER_PAGE} total={30} onPage={() => {}} />);
  expect(screen.getByLabelText("Episodes 25 to 30 of 30")).toBeTruthy();
  expect(screen.getByLabelText("Page 3 of 3")).toBeTruthy();
});
