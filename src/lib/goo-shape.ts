/**
 * The gooey effect's geometry: the outline of a rounded box that melts into
 * whatever it comes near, on any side, like two drops of liquid. "Whatever"
 * is the window's edges and the other gooey boxes.
 *
 * Every point has a distance to the box and one to the nearest neighbour.
 * Joined as a rounded union, the two leave a concave corner of radius `reach`
 * where they meet. As the box nears, both sides swell towards each other and
 * join a little over half of `reach` apart; further than `reach`, the box
 * keeps its own outline.
 */
export type GooBox = { left: number; top: number; right: number; bottom: number; radius: number };
export type GooBounds = { left: number; top: number; right: number; bottom: number };

/** The grid the outline is traced on, in px. Points between are interpolated. */
const CELL = 3;

/** Distance from a point to a rounded box; negative inside. */
function toBox(x: number, y: number, box: GooBox): number {
  const halfW = (box.right - box.left) / 2;
  const halfH = (box.bottom - box.top) / 2;
  const radius = Math.min(box.radius, halfW, halfH);
  const dx = Math.abs(x - box.left - halfW) - halfW + radius;
  const dy = Math.abs(y - box.top - halfH) - halfH + radius;
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(dx, dy), 0) - radius;
}

/** Two distances joined with a concave corner of radius `reach`. */
function melt(a: number, b: number, reach: number): number {
  const u = Math.max(reach - a, 0);
  const v = Math.max(reach - b, 0);
  return Math.max(reach, Math.min(a, b)) - Math.sqrt(u * u + v * v);
}

// Which sides of a cell (0 top, 1 right, 2 bottom, 3 left) the outline runs
// between, by which corners are inside (8 top left, 4 top right, 2 bottom
// right, 1 bottom left), with the inside always on its right.
const RUNS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [], [[3, 2]], [[2, 1]], [[3, 1]], [[1, 0]], [[1, 0], [3, 2]], [[2, 0]], [[3, 0]],
  [[0, 3]], [[0, 2]], [[0, 3], [2, 1]], [[0, 1]], [[1, 3]], [[1, 2]], [[2, 3]], [],
];

/**
 * The outline of `box`, melted into the edges of `bounds` and into `others`.
 * `fill` is the closed shape. `line` is only its visible border: it leaves
 * out the stretches where the box is joined to something. Both are SVG paths
 * whose origin is `reach` px left of and above the box, empty when nothing shows.
 */
export function gooShape(box: GooBox, bounds: GooBounds, others: readonly GooBox[], reach: number): { fill: string; line: string } {
  const originX = box.left - reach;
  const originY = box.top - reach;
  const columns = Math.ceil((box.right - box.left + 2 * reach) / CELL) + 3;
  const rows = Math.ceil((box.bottom - box.top + 2 * reach) / CELL) + 3;
  const joined = (x: number, y: number, own: number) => {
    let near = Math.min(x - bounds.left, y - bounds.top, bounds.right - x, bounds.bottom - y);
    let other = Infinity;
    for (const item of others) other = Math.min(other, toBox(x, y, item));
    near = Math.min(near, other);
    return { value: melt(own, near, reach), other };
  };

  const field = new Float64Array(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = originX + (column - 1) * CELL;
      const y = originY + (row - 1) * CELL;
      const own = toBox(x, y, box);
      let value = own;
      // Out of reach, a neighbour's own shape is not this box's to draw.
      if (own < reach - .5) {
        const { value: together, other } = joined(x, y, own);
        // Between two boxes each draws the half nearer to it.
        value = Math.max(together, own - other);
      }
      const rim = row === 0 || column === 0 || row === rows - 1 || column === columns - 1;
      field[row * columns + column] = rim ? Math.max(value, .01) : value;
    }
  }

  // Each run of the outline starts on one side of a cell and ends on another.
  type Point = { x: number; y: number };
  const next = new Map<number, number>();
  const points = new Map<number, Point>();
  const side = (column: number, row: number, which: number) => {
    const across = which === 0 || which === 2;
    const c = which === 1 ? column + 1 : column;
    const r = which === 2 ? row + 1 : row;
    const key = (r * columns + c) * 2 + (across ? 0 : 1);
    if (!points.has(key)) {
      const from = field[r * columns + c];
      const to = across ? field[r * columns + c + 1] : field[(r + 1) * columns + c];
      const at = from / (from - to);
      points.set(key, { x: (c - 1 + (across ? at : 0)) * CELL, y: (r - 1 + (across ? 0 : at)) * CELL });
    }
    return key;
  };
  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const at = row * columns + column;
      const inside = (field[at] < 0 ? 8 : 0) | (field[at + 1] < 0 ? 4 : 0)
        | (field[at + columns + 1] < 0 ? 2 : 0) | (field[at + columns] < 0 ? 1 : 0);
      for (const [from, to] of RUNS[inside]) next.set(side(column, row, from), side(column, row, to));
    }
  }

  const text = (point: Point) => `${+point.x.toFixed(2)} ${+point.y.toFixed(2)}`;
  let fill = "";
  let line = "";
  while (next.size) {
    const loop: Point[] = [];
    let key: number | undefined = next.keys().next().value;
    while (key !== undefined && next.has(key)) {
      loop.push(points.get(key)!);
      const following: number = next.get(key)!;
      next.delete(key);
      key = following;
    }
    // Points along a straight side add nothing.
    const outline = loop.filter((point, index) => {
      const before = loop[(index + loop.length - 1) % loop.length];
      const after = loop[(index + 1) % loop.length];
      return Math.abs((point.x - before.x) * (after.y - point.y) - (point.y - before.y) * (after.x - point.x)) > .001;
    });
    if (outline.length < 3) continue;
    fill += `M${outline.map(text).join("L")}Z`;
    let drawing = false;
    outline.forEach((point, index) => {
      const after = outline[(index + 1) % outline.length];
      const x = originX + (point.x + after.x) / 2;
      const y = originY + (point.y + after.y) / 2;
      // Inside the joined shape: a seam with a neighbour, not a border.
      const border = joined(x, y, toBox(x, y, box)).value > -.5;
      if (border) line += drawing ? `L${text(after)}` : `M${text(point)}L${text(after)}`;
      drawing = border;
    });
  }
  return { fill, line };
}
