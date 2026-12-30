import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installLongPressMenu } from "./long-press-menu";
import { installNativeContextMenuGuard } from "./native-context-menu";

let undo: (() => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<button id="card"></button><button id="plain"></button><input id="text">';
  undo = [installLongPressMenu(), installNativeContextMenuGuard()];
});
afterEach(() => {
  undo.forEach((remove) => remove());
  vi.useRealTimers();
  document.body.innerHTML = "";
});

const node = (id: string) => document.getElementById(id)!;
function touch(type: string, id: string, x = 20, y = 30) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperties(event, { pointerType: { value: "touch" }, isPrimary: { value: true }, pointerId: { value: 1 } });
  node(id).dispatchEvent(event);
}
const click = (id: string) => node(id).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));

it.each([false, true])("opens the menu where the finger rests, and lifting it presses nothing (stops: %s)", (stops) => {
  const menu = vi.fn((event: MouseEvent) => { event.preventDefault(); if (stops) event.stopPropagation(); });
  const pressed = vi.fn();
  node("card").addEventListener("contextmenu", menu);
  node("card").addEventListener("click", pressed);
  touch("pointerdown", "card");
  vi.advanceTimersByTime(499);
  expect(menu).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(menu).toHaveBeenCalledOnce();
  expect(menu.mock.calls[0][0]).toMatchObject({ clientX: 20, clientY: 30 });
  touch("pointerup", "card");
  click("card");
  expect(pressed).not.toHaveBeenCalled();
  touch("pointerdown", "card");
  touch("pointerup", "card");
  click("card");
  expect(pressed).toHaveBeenCalledOnce();
});

it("leaves scrolling, short presses and text fields alone", () => {
  const menu = vi.fn();
  document.body.addEventListener("contextmenu", menu);
  touch("pointerdown", "card");
  touch("pointermove", "card", 20, 60);
  vi.advanceTimersByTime(600);
  touch("pointerdown", "card");
  touch("pointerup", "card");
  vi.advanceTimersByTime(600);
  touch("pointerdown", "text");
  vi.advanceTimersByTime(600);
  document.body.removeEventListener("contextmenu", menu);
  expect(menu).not.toHaveBeenCalled();
});

it("still presses a button that has no menu", () => {
  const pressed = vi.fn();
  node("plain").addEventListener("click", pressed);
  touch("pointerdown", "plain");
  vi.advanceTimersByTime(600);
  touch("pointerup", "plain");
  click("plain");
  expect(pressed).toHaveBeenCalledOnce();
});
