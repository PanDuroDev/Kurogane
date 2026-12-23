import { afterEach, expect, it, vi } from "vitest";
import { vidfastStyle } from "./vidfast-look";

const css = () => vidfastStyle().css as string;

afterEach(() => vi.unstubAllGlobals());

// VidFast silently drops what breaks its rules for a stylesheet, so an icon would be its own again.
it("keeps to what VidFast takes from a stylesheet", () => {
  vi.stubGlobal("CSS", { supports: () => true });
  expect(css()).toContain("{d:path(");
  expect(css().length).toBeLessThan(20_000);
  expect(css()).not.toMatch(/url\(|@import|[<\\]/);
  for (const [, selectors, body] of css().replace(/@media[^{]*\{/g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const selector of selectors!.split(",")) expect(selector.trim()).toMatch(/^\.vf-[a-z-]+[\w\s>.:#()[\]="*-]{0,160}$/);
    for (const value of body!.split(";")) expect(value.length).toBeLessThan(500);
  }
});

it("leaves the icons alone where a stylesheet can't swap them", () => {
  vi.stubGlobal("CSS", { supports: () => false });
  expect(css()).toContain(".vf-button");
  expect(css()).not.toContain("{d:path(");
});
