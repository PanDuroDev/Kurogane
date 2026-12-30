import { beforeEach, expect, it, vi } from "vitest";
import FavoritesScreen from "./FavoritesScreen";
import { addPersonalLibraryRecord } from "../lib/personal-library";
import { readPersonalLibrary } from "../lib/personal-library";
import { render, screen, userEvent, within } from "../test/test-utils";

const savedAnime = {
  name: "Saved Fixture",
  url: "https://anime3rb.com/titles/saved-fixture",
  image: "",
};

beforeEach(() => {
  localStorage.clear();
});

it("shows the empty state when there are no saved titles", async () => {
  render(<FavoritesScreen open={() => undefined} />);
  expect(await screen.findByRole("heading", { name: "No favorites yet" })).toBeTruthy();
});

it("renders saved titles and removes them from the list immediately", async () => {
  addPersonalLibraryRecord({ ...savedAnime, lists: ["favorites"] });
  render(<FavoritesScreen open={() => undefined} />);

  expect(await screen.findByRole("button", { name: "Saved Fixture" })).toBeTruthy();
  await userEvent.click(await screen.findByRole("button", { name: "Remove Saved Fixture from Favorites" }));
  expect(await screen.findByRole("heading", { name: "No favorites yet" })).toBeTruthy();
  expect(readPersonalLibrary().some((record) => record.url === savedAnime.url)).toBe(false);
});

it("opens a selected favorite through the owning navigation callback", async () => {
  addPersonalLibraryRecord({ ...savedAnime, lists: ["favorites"] });
  const open = vi.fn();
  render(<FavoritesScreen open={open} />);

  await userEvent.click(await screen.findByRole("button", { name: "Saved Fixture" }));
  expect(open).toHaveBeenCalledWith(savedAnime.url);
});

it("preserves provider identity and disables navigation until provider routes are available", async () => {
  addPersonalLibraryRecord({
    name: "External Saved Work",
    url: "https://provider.example.test/title/17",
    image: "",
    providerId: "provider-c",
    mediaId: "provider-c:17",
    canonicalWorkId: "kitsu:17",
    lists: ["favorites"],
  });
  const open = vi.fn();
  render(<FavoritesScreen open={open} />);

  const openButton = await screen.findByRole("button", { name: "External Saved Work" });
  expect(openButton.hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("button", { name: "Remove External Saved Work from Favorites" })).toBeTruthy();
  await userEvent.click(openButton);
  expect(open).not.toHaveBeenCalled();
});

it("keeps a saved CNo favorite, from before CNo was removed, without blocking the others", async () => {
  addPersonalLibraryRecord({
    name: "Saved CNo Movie",
    url: "https://cno.to/movie/414906",
    image: "",
    providerId: "cno",
    mediaId: "cno:movie:414906",
    lists: ["favorites"],
  });
  addPersonalLibraryRecord({ ...savedAnime, lists: ["favorites"] });
  const open = vi.fn();
  render(<FavoritesScreen open={open} />);

  const cno = await screen.findByRole("button", { name: "Saved CNo Movie" });
  expect(cno.hasAttribute("disabled")).toBe(true);
  expect(cno.getAttribute("title")).toContain("CNo is no longer available");
  await userEvent.click(cno);
  expect(open).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("button", { name: "Saved Fixture" }));
  expect(open).toHaveBeenCalledWith(savedAnime.url);

  await userEvent.click(screen.getByRole("button", { name: "Remove Saved CNo Movie from Favorites" }));
  expect(readPersonalLibrary().some((record) => record.providerId === "cno")).toBe(false);
});

it("preserves the Watchlist membership when removing a Favorite", async () => {
  const { addPersonalLibraryRecord } = await import("../lib/personal-library");
  addPersonalLibraryRecord({ ...savedAnime, lists: ["favorites", "watchlist"] });
  render(<FavoritesScreen open={() => undefined} />);

  await userEvent.click(await screen.findByRole("button", { name: "Remove Saved Fixture from Favorites" }));
  const saved = readPersonalLibrary().find((record) => record.url === savedAnime.url);
  expect(saved?.lists).toEqual(["watchlist"]);
});

it("removes chosen favorites, and all of them, and keeps them in the Watchlist", async () => {
  const user = userEvent.setup();
  addPersonalLibraryRecord({ ...savedAnime, lists: ["favorites", "watchlist"] });
  addPersonalLibraryRecord({ name: "Second Fixture", url: "https://anime3rb.com/titles/second-fixture", image: "", lists: ["favorites"] });
  render(<FavoritesScreen open={() => undefined} />);

  await user.click(await screen.findByRole("button", { name: "Select" }));
  await user.click(screen.getByRole("checkbox", { name: "Select Second Fixture" }));
  await user.click(screen.getByRole("button", { name: "Remove" }));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove" }));
  expect(readPersonalLibrary().some((record) => record.url.includes("second-fixture"))).toBe(false);
  expect(await screen.findByRole("button", { name: "Saved Fixture" })).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Clear all" }));
  await user.click(screen.getByRole("button", { name: "Remove all" }));
  expect(await screen.findByRole("heading", { name: "No favorites yet" })).toBeTruthy();
  const kept = readPersonalLibrary().find((record) => record.url === savedAnime.url);
  expect(kept?.lists).toEqual(["watchlist"]);
});
