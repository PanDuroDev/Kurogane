import { beforeEach, describe, expect, it, vi } from "vitest";
import { blurBox, followWithBlur } from "./island-glass";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn(() => Promise.resolve()) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const small = { left: 115, top: 8, right: 345, bottom: 40, radius: 16 };
const large = { left: 50, top: 8, right: 410, bottom: 158, radius: 30 };

beforeEach(() => invoke.mockClear());

describe("the island's blur", () => {
  it("is the pill's own box at rest", () => {
    expect(blurBox(small, small)).toEqual(small);
  });

  it("never reaches outside the pill, growing, shrinking or rising", () => {
    expect(blurBox(small, large)).toEqual(large);
    const closing = blurBox(large, { ...large, left: 60, right: 400, bottom: 140 });
    expect(closing).toMatchObject({ left: 80, right: 380, bottom: 104 });
    const rising = blurBox(small, { ...small, top: 4, bottom: 36 });
    expect(rising).toMatchObject({ top: 4, bottom: 28 });
  });

  it("is sent only when it changes, and ends exactly on the pill", () => {
    const follow = followWithBlur();
    follow(large);
    follow(large);
    expect(invoke).toHaveBeenCalledTimes(1);
    follow(small);
    follow(small);
    follow(small);
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(invoke).toHaveBeenLastCalledWith("music_island_shape", { shape: { left: 115, top: 8, width: 230, height: 32, radius: 16 } });
  });
});
