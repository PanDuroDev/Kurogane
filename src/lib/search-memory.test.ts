import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Card } from "./api";
import { titleMemory } from "./search-memory";

const card = (name: string, url = `https://a.test/${encodeURIComponent(name)}`): Card => ({ name, url, image: "" });
const names = (query: string, findsAll?: boolean) => titleMemory.recall("a", query, findsAll).items.map((item) => item.name);

beforeEach(() => titleMemory.clear());
afterEach(() => vi.useRealTimers());

it("recalls the earlier titles that still match, while typing on and going back", () => {
  titleMemory.remember("a", "mo", [card("Monster"), card("Mob Psycho"), card("Moon")]);
  expect(names("mon")).toEqual(["Monster"]);
  expect(names("m")).toEqual(["Monster", "Mob Psycho", "Moon"]);
  expect(titleMemory.recall("a", "MO").exact).toBe(true);
  expect(titleMemory.recall("b", "mon").items).toEqual([]);
  // Another search altogether brings nothing back.
  expect(names("psycho")).toEqual([]);
});

it("finds a title by the name in its address", () => {
  titleMemory.remember("a", "shin", [card("Attack on Titan", "https://anime3rb.com/titles/shingeki-no-kyojin")]);
  expect(names("shingeki")).toEqual(["Attack on Titan"]);
});

it("keeps the answer first and adds what else is known to match", () => {
  titleMemory.remember("a", "one", [card("One Punch Man"), card("One Piece")]);
  titleMemory.remember("a", "one p", [card("One Piece Film")]);
  expect(names("one p")).toEqual(["One Piece Film", "One Punch Man", "One Piece"]);
});

it("calls an answer complete only for a provider that finds everything, by its names", () => {
  titleMemory.remember("a", "cap", [card("Captain Tsubasa"), card("Capeta")]);
  const complete = (query: string, findsAll?: boolean) => titleMemory.recall("a", query, findsAll).complete;
  expect(complete("capt")).toBe(false);
  expect(complete("capt", true)).toBe(true);
  // Nothing left: the provider may know another spelling.
  expect(complete("capx", true)).toBe(false);
  // A shorter text can match more.
  expect(complete("ca", true)).toBe(false);
  // A title found some other way than by its name.
  titleMemory.remember("a", "cap", [card("Captain Tsubasa"), card("كابتن")]);
  expect(complete("capt", true)).toBe(false);
});

it("forgets after a while", () => {
  vi.useFakeTimers();
  titleMemory.remember("a", "mo", [card("Moon")]);
  vi.advanceTimersByTime(5 * 60 * 1000 + 1);
  expect(names("moon")).toEqual([]);
});
