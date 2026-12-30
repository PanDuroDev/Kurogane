// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";

const MENU = { width: 200, height: 120 };
const items: ContextMenuItem[] = [{ label: "Play", icon: "play", onSelect: vi.fn() }];
const [width, height] = [window.innerWidth, window.innerHeight];

beforeEach(() => {
  window.innerWidth = 1200;
  window.innerHeight = 800;
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(MENU.width);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(MENU.height);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  window.innerWidth = width;
  window.innerHeight = height;
});

function cardAt(left: number, top: number, cardWidth = 150, cardHeight = 220): HTMLElement {
  const shelf = document.createElement("section");
  shelf.className = "rail is-wide";
  shelf.id = "shelf";
  shelf.innerHTML = `<button id="card" class="rail-card"><span class="card-name">Night Harbor</span></button>`;
  document.body.append(shelf);
  const card = shelf.querySelector<HTMLElement>("button")!;
  card.getBoundingClientRect = () => new DOMRect(left, top, cardWidth, cardHeight);
  return card;
}
const open = (card: HTMLElement) =>
  render(<ContextMenu x={5} y={5} card={card} label="Actions" items={items} onClose={vi.fn()} />);
const place = () => { const { left, top } = screen.getByRole("menu").style; return [left, top]; };

it("opens beside the card, wherever the press was", () => {
  open(cardAt(300, 100));
  expect(place()).toEqual(["462px", "100px"]);
});

it("takes the other side at the window's edge, and stays inside it", () => {
  open(cardAt(1000, 750));
  expect(place()).toEqual(["788px", "672px"]);
});

it("goes under a row, or over it at the bottom of the window", () => {
  const { unmount } = open(cardAt(100, 100, 1000, 60));
  expect(place()).toEqual(["900px", "172px"]);
  unmount();
  document.body.replaceChildren();
  open(cardAt(100, 700, 1000, 60));
  expect(place()).toEqual(["900px", "568px"]);
});

it("shows the card over the blur as a picture only, with the rules its parents give it", () => {
  open(cardAt(300, 100));
  const copy = document.querySelector<HTMLElement>(".card-menu-layer > .card-menu-card")!;
  expect(copy.getAttribute("aria-hidden")).toBe("true");
  expect(copy.hasAttribute("inert")).toBe(true);
  expect(copy.querySelector(".rail.is-wide > .rail-card > .card-name")?.textContent).toBe("Night Harbor");
  expect(copy.querySelector("[id]")).toBeNull();
  expect([copy.style.left, copy.style.top, copy.style.scale]).toEqual(["300px", "100px", "1"]);
});

it("stays in one place on phones, with the card in the middle over it", () => {
  window.innerWidth = 390;
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockReturnValue(600);
  open(cardAt(10, 20));
  expect(document.querySelector(".card-menu-layer")!.classList.contains("is-docked")).toBe(true);
  // The styles place the menu.
  expect(place()).toEqual(["", ""]);
  const copy = document.querySelector<HTMLElement>(".card-menu-card")!;
  expect([copy.style.left, copy.style.top, copy.style.scale]).toEqual(["120px", "368px", "1"]);
});

it("makes the card smaller where a phone has no room for it", () => {
  window.innerWidth = 390;
  vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockReturnValue(130);
  open(cardAt(10, 20));
  const copy = document.querySelector<HTMLElement>(".card-menu-card")!;
  expect(copy.style.scale).toBe("0.5");
  expect(copy.style.top).toBe("8px");
});

it("has no card for a button's menu, and closes with Escape", async () => {
  const onClose = vi.fn();
  render(<ContextMenu x={40} y={50} label="Options" items={items} onClose={onClose} />);
  expect(document.querySelector(".card-menu-card")).toBeNull();
  expect(place()).toEqual(["40px", "50px"]);
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledOnce();
});
