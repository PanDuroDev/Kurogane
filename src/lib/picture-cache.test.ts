import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PictureCache } from "./picture-cache";

const picture = (size: number) => new Blob([new Uint8Array(size)]);
let revoked: string[];

beforeEach(() => {
  let next = 0;
  revoked = [];
  vi.stubGlobal("URL", Object.assign(class extends URL {}, {
    createObjectURL: () => `blob:${(next += 1)}`,
    revokeObjectURL: (url: string) => { revoked.push(url); },
  }));
});
afterEach(() => vi.unstubAllGlobals());

it("lets go of what was used longest ago once the pictures weigh too much", () => {
  const cache = new PictureCache(100);
  cache.add("a", picture(40));
  cache.add("b", picture(40));
  expect(cache.use("a")).toBe("blob:1");
  cache.add("c", picture(40));
  expect(cache.peek("b")).toBeUndefined();
  expect(revoked).toEqual(["blob:2"]);
  expect([cache.peek("a"), cache.peek("c")]).toEqual(["blob:1", "blob:3"]);
});

it("keeps a picture heavier than the limit while it is the newest", () => {
  const cache = new PictureCache(10);
  expect(cache.add("big", picture(50))).toBe("blob:1");
  cache.add("small", picture(5));
  expect(cache.peek("big")).toBeUndefined();
  expect(cache.peek("small")).toBe("blob:2");
});

it("replaces a picture without counting it twice", () => {
  const cache = new PictureCache(100);
  cache.add("a", picture(60));
  cache.add("a", picture(60));
  cache.add("b", picture(40));
  expect(cache.peek("a")).toBe("blob:2");
  expect(revoked).toEqual(["blob:1"]);
});
