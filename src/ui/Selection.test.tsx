// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dismissTopmostBackDismissal } from "../lib/navigation-history";
import { SelectionTools, SelectOverlay, useSelection } from "./Selection";

const width = window.innerWidth;
beforeEach(() => { window.innerWidth = 390; });
afterEach(() => { cleanup(); window.innerWidth = width; });

function List({ onRemove }: { onRemove: (keys: string[] | "all") => void }) {
  const keys = ["a", "b", "c"];
  const selection = useSelection(keys);
  return (
    <div className="app">
      <SelectionTools selection={selection} total={keys.length} noun="item" listName="Recently played" onRemove={onRemove} />
      {keys.map((key) => <div key={key}><SelectOverlay selection={selection} itemKey={key} label={key} /></div>)}
    </div>
  );
}

const openMenu = async () => userEvent.click(screen.getByRole("button", { name: "Options for Recently played" }));

it("puts Select and Clear all in one menu on phones", async () => {
  render(<List onRemove={vi.fn()} />);
  expect(screen.queryByText("Clear all")).toBeNull();
  await openMenu();
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Select", "Clear all"]);
});

it("chooses items from a bar and asks in a sheet before removing them", async () => {
  const onRemove = vi.fn();
  render(<List onRemove={onRemove} />);
  await openMenu();
  await userEvent.click(screen.getByRole("menuitem", { name: "Select" }));
  expect((screen.getByRole("button", { name: "Remove" }) as HTMLButtonElement).disabled).toBe(true);
  await userEvent.click(screen.getByRole("checkbox", { name: "Select a" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Select b" }));
  expect(screen.getByText("2 selected")).toBeTruthy();

  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  const sheet = screen.getByRole("alertdialog", { name: "Remove 2 items from Recently played?" });
  expect(document.activeElement?.textContent).toBe("Cancel");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onRemove).not.toHaveBeenCalled();
  expect(screen.getByText("2 selected")).toBeTruthy();

  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(sheet.isConnected).toBe(false);
  await userEvent.click(screen.getByRole("alertdialog").querySelector(".confirm-sheet-action")!);
  expect(onRemove).toHaveBeenCalledWith(["a", "b"]);
  expect(screen.queryByRole("checkbox")).toBeNull();
});

it("closes the question first, then the choosing, with Android's Back", async () => {
  const onRemove = vi.fn();
  render(<List onRemove={onRemove} />);
  await openMenu();
  await userEvent.click(screen.getByRole("menuitem", { name: "Select" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Select a" }));
  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  act(() => { expect(dismissTopmostBackDismissal()).toBe(true); });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.getByText("1 selected")).toBeTruthy();
  act(() => { expect(dismissTopmostBackDismissal()).toBe(true); });
  expect(screen.queryByText("1 selected")).toBeNull();
  expect(dismissTopmostBackDismissal()).toBe(false);
  expect(onRemove).not.toHaveBeenCalled();
});

it("keeps everything when a press outside or Escape closes Clear all", async () => {
  const onRemove = vi.fn();
  render(<List onRemove={onRemove} />);
  await openMenu();
  await userEvent.click(screen.getByRole("menuitem", { name: "Clear all" }));
  expect(screen.getByRole("alertdialog", { name: "Remove all 3 items from Recently played?" })).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await openMenu();
  await userEvent.click(screen.getByRole("menuitem", { name: "Clear all" }));
  await userEvent.click(document.querySelector(".confirm-layer")!);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(onRemove).not.toHaveBeenCalled();
});

it("has the same bar and question on computers, with Select and Clear all in the page", async () => {
  window.innerWidth = 1280;
  const onRemove = vi.fn();
  render(<List onRemove={onRemove} />);
  await userEvent.click(screen.getByRole("button", { name: "Select" }));
  expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(document.querySelector(".selection-bar")?.textContent).toContain("3 selected");
  await userEvent.click(screen.getByRole("button", { name: "Remove" }));
  expect(screen.getByRole("alertdialog", { name: "Remove 3 items from Recently played?" })).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  expect(screen.getByText("3 selected")).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  expect(document.querySelector(".selection-bar")).toBeNull();
  expect(onRemove).not.toHaveBeenCalled();
});
