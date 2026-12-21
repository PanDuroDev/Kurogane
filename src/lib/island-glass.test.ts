import { beforeEach, describe, expect, it, vi } from "vitest";
import { blurBox, blurOutlines, followWithBlur } from "./island-glass";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn(() => Promise.resolve()) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

const WINDOW = { left: 0, top: 0, right: 460, bottom: 208 };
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

  it("takes the melted shape, with the curves beside the pill", () => {
    const across = (box: typeof small) => blurOutlines(box, WINDOW, 8).flat().filter(([, y]) => y > -.5 && y < 1.5).map(([x]) => x);
    // Tucked away, the pill is 115 to 345 wide and meets the edge wider than that.
    const tucked = across({ ...small, top: -20, bottom: 12, radius: 11 });
    expect(Math.min(...tucked)).toBeLessThan(111);
    expect(Math.max(...tucked)).toBeGreaterThan(349);
    // At rest it is apart: only its own outline reaches near its top.
    const own = blurOutlines(small, WINDOW, 8).flat().filter(([, y]) => y > 8.5);
    expect(Math.round(Math.min(...own.map(([x]) => x)))).toBe(115);
    expect(Math.round(Math.max(...own.map(([, y]) => y)))).toBe(40);
  });

  it("is nothing while the pill has no size", () => {
    expect(blurOutlines({ ...small, right: small.left }, WINDOW, 8)).toEqual([]);
  });

  it("is sent only when it changes, and ends exactly on the pill", () => {
    const follow = followWithBlur(8);
    follow(large, WINDOW);
    follow(large, WINDOW);
    expect(invoke).toHaveBeenCalledTimes(1);
    follow(small, WINDOW);
    follow(small, WINDOW);
    follow(small, WINDOW);
    expect(invoke).toHaveBeenCalledTimes(3);
    expect(invoke).toHaveBeenLastCalledWith("music_island_shape", { outlines: blurOutlines(small, WINDOW, 8) });
  });
});
