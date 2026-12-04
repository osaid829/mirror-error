import { describe, expect, it } from "vitest";
import { buildCubicCells, buildNCube, centroid4D } from "./ncube";
import {
  applyMatrix,
  composeRotationMatrix,
  determinant4,
  rotatePoint,
  type PlaneAngles,
} from "./rotation4d";
import { projectOrthographic, projectPerspective } from "./projection";
import { createStreams, hashSeed } from "./seeded";

function distance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}

describe("n-cube construction (M01/M02)", () => {
  it("builds the 4-cube with 16 vertices, 32 edges and degree 4", () => {
    const cube = buildNCube(4);
    expect(cube.vertices).toHaveLength(16);
    expect(cube.edges).toHaveLength(32);

    const degree = new Array(16).fill(0);
    for (const [a, b] of cube.edges) {
      expect(a).not.toBe(b);
      const diff = a ^ b;
      expect(diff & (diff - 1)).toBe(0);
      degree[a]++;
      degree[b]++;
    }
    expect(degree.every((d) => d === 4)).toBe(true);
  });

  it("has the n-cube count formula for n = 1..8", () => {
    for (let n = 1; n <= 8; n++) {
      const cube = buildNCube(n);
      expect(cube.vertices).toHaveLength(2 ** n);
      expect(cube.edges).toHaveLength(n * 2 ** (n - 1));
    }
  });

  it("has edge length 2 before and after rotation", () => {
    const cube = buildNCube(4);
    const angles: PlaneAngles = { xw: 0.71, yz: 0.33, xy: 0.12 };
    const rotated = cube.vertices.map((v) => rotatePoint(v, angles));

    for (const [a, b] of cube.edges) {
      expect(distance(cube.vertices[a], cube.vertices[b])).toBeCloseTo(2, 12);
      expect(distance(rotated[a], rotated[b])).toBeCloseTo(2, 12);
    }
  });

  it("extracts eight cubic cells for the tesseract", () => {
    const cube = buildNCube(4);
    const cells = buildCubicCells(4);
    expect(cells).toHaveLength(8);
    for (const cell of cells) {
      expect(cell.vertices).toHaveLength(8);
      expect(new Set(cell.vertices).size).toBe(8);
      const c = centroid4D(cube.vertices, cell);
      const fixed = cell.fixed[0];
      expect(c[fixed.axis]).toBeCloseTo(fixed.value, 12);
    }
  });
});

describe("4D rotation (M03/M04)", () => {
  it("maps (1,0,2,3) through a π/2 XY rotation to (0,1,2,3)", () => {
    const out = rotatePoint([1, 0, 2, 3], { xy: Math.PI / 2 });
    expect(out[0]).toBeCloseTo(0, 12);
    expect(out[1]).toBeCloseTo(1, 12);
    expect(out[2]).toBeCloseTo(2, 12);
    expect(out[3]).toBeCloseTo(3, 12);
  });

  it("restores the input when the rotation is reversed", () => {
    const v = [0.31, -1.2, 0.77, 2.4];
    const forward = rotatePoint(v, { xw: 0.91, yz: -0.44 });
    const back = rotatePoint(forward, { xw: -0.91, yz: 0.44 });
    back.forEach((x, i) => expect(x).toBeCloseTo(v[i], 12));
  });

  it("preserves norm and pairwise distances for seeded rotations", () => {
    const v = [0.2, -0.5, 1.1, -0.9];
    const w = [-1.3, 0.4, 0.6, 0.1];
    for (let k = 0; k < 100; k++) {
      const angles: PlaneAngles = {
        xy: k * 0.013,
        xz: Math.sin(k) * 0.9,
        xw: k * 0.031,
        yz: Math.cos(k * 1.7) * 0.8,
        yw: k * 0.007,
        zw: Math.sin(k * 0.3) * 0.5,
      };
      const rv = rotatePoint(v, angles);
      const rw = rotatePoint(w, angles);
      expect(Math.hypot(...rv)).toBeCloseTo(Math.hypot(...v), 10);
      expect(distance(rv, rw)).toBeCloseTo(distance(v, w), 10);
    }
  });

  it("composes the Givens path and matrix path identically", () => {
    const angles: PlaneAngles = { xy: 0.3, xz: -0.7, xw: 1.1, yz: 0.2, yw: -0.4, zw: 0.9 };
    const matrix = composeRotationMatrix(angles);
    for (const v of [
      [1, 1, 1, 1],
      [-1, 0.5, 0.25, -0.75],
      [0.1, -0.2, 0.3, -0.4],
    ]) {
      const viaMatrix = applyMatrix(matrix, v);
      const viaGivens = rotatePoint(v, angles);
      viaMatrix.forEach((x, i) => expect(x).toBeCloseTo(viaGivens[i], 12));
    }
  });

  it("produces an orthogonal, orientation-preserving matrix", () => {
    const m = composeRotationMatrix({ xy: 0.3, xz: -0.7, xw: 1.1, yz: 0.2, yw: -0.4, zw: 0.9 });
    const mt = m[0].map((_, col) => m.map((row) => row[col]));
    const product = mt.map((row) => row.map((_, j) => row.reduce((s, x, k) => s + x * m[k][j], 0)));
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        expect(product[i][j]).toBeCloseTo(i === j ? 1 : 0, 12);
      }
    }
    expect(determinant4(m)).toBeCloseTo(1, 12);
  });

  it("has exactly six independent coordinate planes", () => {
    const planes = new Set<string>();
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) planes.add(`${i}${j}`);
    expect(planes.size).toBe(6);
  });
});

describe("projection (M05/M12)", () => {
  it("drops the trailing coordinate orthographically and zero-pads", () => {
    expect(projectOrthographic([1, 2, 3, 4])).toEqual([1, 2, 3]);
    expect(projectOrthographic([1, 2])).toEqual([1, 2, 0]);
  });

  it("projects perspective correctly", () => {
    const atZero = projectPerspective([1, 2, 3, 0], 4);
    expect(atZero.ok).toBe(true);
    if (atZero.ok) {
      expect(atZero.point[0]).toBeCloseTo(1, 12);
      expect(atZero.point[1]).toBeCloseTo(2, 12);
      expect(atZero.point[2]).toBeCloseTo(3, 12);
    }

    const atTwo = projectPerspective([1, 2, 3, 2], 4);
    expect(atTwo.ok).toBe(true);
    if (atTwo.ok) {
      expect(atTwo.point[0]).toBeCloseTo(2, 12);
      expect(atTwo.point[1]).toBeCloseTo(4, 12);
      expect(atTwo.point[2]).toBeCloseTo(6, 12);
    }
  });

  it("reports clipping rather than clamping at the viewing hyperplane", () => {
    const clipped = projectPerspective([1, 2, 3, 4], 4);
    expect(clipped).toEqual({ ok: false, reason: "clipped" });
    expect(projectPerspective([1, 2, 3, 5], 4)).toEqual({ ok: false, reason: "clipped" });
  });

  it("rejects invalid parameters and non-finite values", () => {
    expect(projectPerspective([1, 2, 3, 0], 0).ok).toBe(false);
    expect(projectPerspective([1, 2, 3, 0], -1).ok).toBe(false);
    expect(projectPerspective([1, 2, 3, 0], Number.NaN).ok).toBe(false);
    expect(projectPerspective([1, Number.NaN, 3, 0], 4).ok).toBe(false);
    expect(projectPerspective([1, 2, 3, Number.POSITIVE_INFINITY], 4).ok).toBe(false);
    expect(projectPerspective([1e6, 2, 3, 0], 4).ok).toBe(false);
  });
});

describe("seeded streams (M11)", () => {
  it("reproduces the same stream for the same seed", () => {
    const a = createStreams("mirror-error-phase-01");
    const b = createStreams("mirror-error-phase-01");
    for (let i = 0; i < 20; i++) expect(a.cosmetic()).toBe(b.cosmetic());
  });

  it("keeps the route stream independent of cosmetic draws", () => {
    const a = createStreams("director-7");
    const b = createStreams("director-7");
    const routeA = [a.route(), a.route(), a.route()];
    for (let i = 0; i < 50; i++) b.cosmetic();
    const routeB = [b.route(), b.route(), b.route()];
    expect(routeA).toEqual(routeB);
  });

  it("hashes seeds deterministically", () => {
    expect(hashSeed("abc")).toBe(hashSeed("abc"));
    expect(hashSeed("abc")).not.toBe(hashSeed("abd"));
  });
});
