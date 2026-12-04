/**
 * Pure n-cube construction and 3-face (cell) extraction.
 *
 * Adapted from Hypercube Playground `src/hypercube/geometry.ts`
 * (MIT, commit 031bdf0) — vertex/edge bit-pattern construction and the
 * k-face enumeration are preserved; types and labels are trimmed for the
 * Phase 01 scene.
 */

export type Vec = number[];

export interface NCube {
  dimension: number;
  halfWidth: number;
  /** 2^n vertices; vertex i uses bit d of i for coordinate d. */
  vertices: Vec[];
  /** n·2^(n−1) undirected edges; each pair differs in exactly one bit. */
  edges: [number, number][];
}

export interface CubicCell {
  /** Eight vertex indices, ordered by the mask bits of the three free axes. */
  vertices: number[];
  freeAxes: [number, number, number];
  fixed: { axis: number; value: -1 | 1 }[];
}

export function buildNCube(dimension: number, halfWidth = 1): NCube {
  if (!Number.isInteger(dimension) || dimension < 1 || dimension > 11) {
    throw new RangeError("dimension must be an integer in [1, 11]");
  }
  if (!Number.isFinite(halfWidth) || halfWidth <= 0) {
    throw new RangeError("halfWidth must be finite and positive");
  }

  const count = 1 << dimension;
  const vertices: Vec[] = [];
  for (let i = 0; i < count; i++) {
    const v = new Array<number>(dimension);
    for (let d = 0; d < dimension; d++) {
      v[d] = i & (1 << d) ? halfWidth : -halfWidth;
    }
    vertices.push(v);
  }

  const edges: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    for (let d = 0; d < dimension; d++) {
      const j = i ^ (1 << d);
      if (j > i) edges.push([i, j]);
    }
  }

  return { dimension, halfWidth, vertices, edges };
}

/**
 * Enumerate every 3-dimensional face (cubic cell) of an n-cube.
 * For n = 4 this yields the eight cells of the tesseract.
 */
export function buildCubicCells(n: number): CubicCell[] {
  if (n < 3) return [];
  const out: CubicCell[] = [];

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        const free: [number, number, number] = [i, j, k];
        const others: number[] = [];
        for (let a = 0; a < n; a++) if (a !== i && a !== j && a !== k) others.push(a);

        const combos = 1 << others.length;
        for (let c = 0; c < combos; c++) {
          let base = 0;
          const fixed: { axis: number; value: -1 | 1 }[] = [];
          for (let m = 0; m < others.length; m++) {
            const bit = (c >> m) & 1;
            const axis = others[m];
            if (bit) base |= 1 << axis;
            fixed.push({ axis, value: bit ? 1 : -1 });
          }

          const verts: number[] = [];
          for (let mask = 0; mask < 8; mask++) {
            let v = base;
            if (mask & 1) v |= 1 << i;
            if (mask & 2) v |= 1 << j;
            if (mask & 4) v |= 1 << k;
            verts.push(v);
          }

          out.push({ vertices: verts, freeAxes: free, fixed });
        }
      }
    }
  }

  return out;
}

/**
 * Six quads of a cube, indexed by mask bits (bit0 = first free axis).
 * Shared with the cell face index buffer in the renderer.
 */
export const CUBE_QUADS: readonly [number, number, number, number][] = [
  [0, 2, 6, 4],
  [1, 5, 7, 3],
  [0, 4, 5, 1],
  [2, 3, 7, 6],
  [0, 1, 3, 2],
  [4, 6, 7, 5],
];

export function centroid4D(vertices: Vec[], cell: CubicCell): Vec {
  const c = new Array<number>(4).fill(0);
  for (const index of cell.vertices) {
    const v = vertices[index];
    for (let d = 0; d < 4; d++) c[d] += v[d];
  }
  for (let d = 0; d < 4; d++) c[d] /= cell.vertices.length;
  return c;
}
