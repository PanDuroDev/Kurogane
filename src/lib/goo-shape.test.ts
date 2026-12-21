import { describe, expect, it } from "vitest";
import { gooShape, type GooBox } from "./goo-shape";

const SCREEN = { left: 0, top: 0, right: 400, bottom: 400 };
const REACH = 10;
const box = (left: number, top: number, right: number, bottom: number): GooBox => ({ left, top, right, bottom, radius: 16 });

/** The drawn points, back in screen coordinates. */
function points(path: string, at: GooBox) {
  return [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => ({ x: Number(x) + at.left - REACH, y: Number(y) + at.top - REACH }));
}
const pieces = (path: string) => path.split("Z").length - 1;

describe("gooShape", () => {
  it("keeps a box away from everything as it is, with a border all around", () => {
    const alone = box(100, 100, 300, 160);
    const { fill, line } = gooShape(alone, SCREEN, [], REACH);
    const xs = points(fill, alone).map(({ x }) => x);
    const ys = points(fill, alone).map(({ y }) => y);
    expect([Math.min(...xs), Math.max(...xs)].map(Math.round)).toEqual([100, 300]);
    expect([Math.min(...ys), Math.max(...ys)].map(Math.round)).toEqual([100, 160]);
    expect(pieces(fill)).toBe(1);
    expect(line.match(/M/g)).toHaveLength(1);
  });

  it("rests apart at exactly its reach, with no line along the edge", () => {
    const resting = box(100, 330, 300, 390);
    const { line } = gooShape(resting, SCREEN, [], REACH);
    expect(Math.max(...points(line, resting).map(({ y }) => y))).toBeLessThan(391);
  });

  // The same box, partly past each side: the effect is the same one, turned.
  it.each([
    ["top", box(100, -20, 300, 40), (p: { x: number; y: number }) => p.y, (p: { x: number; y: number }) => p.x],
    ["bottom", box(100, 360, 300, 420), (p: { x: number; y: number }) => 400 - p.y, (p: { x: number; y: number }) => p.x],
    ["left", box(-20, 100, 40, 300), (p: { x: number; y: number }) => p.x, (p: { x: number; y: number }) => p.y],
    ["right", box(360, 100, 420, 300), (p: { x: number; y: number }) => 400 - p.x, (p: { x: number; y: number }) => p.y],
  ] as const)("flows into the %s edge with concave corners and no border along it", (_, at, away, along) => {
    const { fill, line } = gooShape(at, SCREEN, [], REACH);
    const atEdge = points(fill, at).filter((p) => away(p) > -.5 && away(p) < 1.5).map(along);
    // Wider than the box where it meets the edge: 100 to 300 plus the reach on both sides.
    expect(Math.min(...atEdge)).toBeLessThan(95);
    expect(Math.max(...atEdge)).toBeGreaterThan(305);
    const inTheJoint = points(line, at).filter((p) => away(p) < 1 && along(p) > 115 && along(p) < 285);
    expect(inTheJoint).toEqual([]);
  });

  it("joins before it touches, and parts further away", () => {
    const joined = gooShape(box(100, 335, 300, 395), SCREEN, [], REACH);
    const apart = gooShape(box(100, 332, 300, 392), SCREEN, [], REACH);
    // Joined, the border opens at the bottom; apart, the box's own stays whole.
    const under = (line: string, at: GooBox) => points(line, at).filter((p) => p.y > at.bottom - 1 && p.y < 399 && p.x > 130 && p.x < 270);
    expect(under(joined.line, box(100, 335, 300, 395))).toEqual([]);
    expect(pieces(apart.fill)).toBeGreaterThan(1);
  });

  it("leaves nothing once it has sunk out of the screen", () => {
    const { fill, line } = gooShape(box(100, 412, 300, 472), SCREEN, [], REACH);
    const visible = (path: string) => points(path, box(100, 412, 300, 472)).filter((p) => p.y < 399.9);
    expect(visible(fill)).toEqual([]);
    expect(visible(line)).toEqual([]);
  });

  it("melts two boxes into each other, each drawing its own half", () => {
    const upper = box(100, 100, 300, 160);
    const lower = { ...box(140, 162, 260, 220), radius: 2 };
    const above = gooShape(upper, SCREEN, [lower], REACH);
    const below = gooShape(lower, SCREEN, [upper], REACH);
    // They meet halfway across the 2px between them, with no border at the seam.
    const seam = (path: string, at: GooBox) => points(path, at).filter((p) => p.x > 170 && p.x < 230 && p.y > 150 && p.y < 172);
    expect(Math.max(...points(above.fill, upper).filter((p) => p.x > 170 && p.x < 230).map(({ y }) => y), 161)).toBeCloseTo(161, 0);
    expect(seam(above.line, upper)).toEqual([]);
    expect(seam(below.line, lower)).toEqual([]);
    // The concave corner beside the lower box reaches past its side.
    expect(Math.min(...points(below.fill, lower).map(({ x }) => x))).toBeLessThan(138.5);
  });
});
