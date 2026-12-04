import { describe, expect, it } from "vitest";
import { distance1D, e8Roots, extraCircle, properTime, windingContribution } from "./experimentMath";
import { buildNCube } from "./ncube";
import { rotatePoint } from "./rotation4d";

describe("Codex fixtures", () => {
  it("measures line separation in either order", () => {
    expect(distance1D(-.6, .3)).toBeCloseTo(.9, 12);
    expect(distance1D(5, 2)).toBe(3);
    expect(() => distance1D(Infinity, 2)).toThrow(RangeError);
  });
  it("preserves geometric distance under true XW rotation", () => {
    const point = rotatePoint([1, 1, 1, 1], { xw: Math.PI / 2 });
    expect(point[0]).toBeCloseTo(-1, 12);
    expect(Math.hypot(...point)).toBeCloseTo(2, 12);
    for (const [n, v, e] of [[4, 16, 32], [5, 32, 80], [6, 64, 192], [7, 128, 448], [8, 256, 1024]]) {
      const cube = buildNCube(n);
      expect([cube.vertices.length, cube.edges.length]).toEqual([v, e]);
    }
  });
  it("computes proper time and enforces the timelike domain", () => {
    expect(properTime(10, .6)).toBeCloseTo(8, 12);
    expect(properTime(10, 0)).toBe(10);
    expect(() => properTime(10, 1)).toThrow(RangeError);
    expect(() => properTime(-2, .5)).toThrow(RangeError);
  });
  it("computes both T-dual contributions independently and rejects the fixed-mode trap", () => {
    expect(windingContribution(2, 2, 1)).toEqual({ momentum: 1, winding: 4, total: 5 });
    expect(windingContribution(.5, 1, 2)).toEqual({ momentum: 4, winding: 1, total: 5 });
    expect(windingContribution(.5, 2, 1).total).toBe(16.25);
    for (const r of [.25, .4, .8, 1, 1.9, 3.1, 4]) {
      for (let n = -3; n <= 3; n++) for (let w = -3; w <= 3; w++) {
        expect(windingContribution(r, n, w).total).toBeCloseTo(windingContribution(1 / r, w, n).total, 10);
      }
    }
    expect(() => windingContribution(0, 2, 2)).toThrow(RangeError);
    expect(() => windingContribution(1, .5, 2)).toThrow(RangeError);
  });
  it("builds every E8 root once with the specified norm and neighbors", () => {
    const roots = e8Roots();
    expect(roots.length).toBe(240);
    expect(new Set(roots.map(root => root.join())).size).toBe(240);
    expect(roots.filter(root => root.every(Number.isInteger))).toHaveLength(112);
    expect(roots.every(root => root.reduce((s, v) => s + v * v, 0) === 2)).toBe(true);
    const dot = roots.map(root => root.reduce((s, v, i) => s + v * roots[0][i], 0));
    expect([-2, -1, 0, 1, 2].map(value => dot.filter(v => v === value).length)).toEqual([1, 56, 126, 56, 1]);
  });
  it("scales the extra circle radius in conventional normalized units", () => {
    expect(extraCircle(.1)).toBe(.1);
    expect(extraCircle(1)).toBe(1);
    expect(extraCircle(4)).toBe(4);
    expect(extraCircle(.6, 2)).toBe(1.2);
    expect(() => extraCircle(NaN)).toThrow(RangeError);
  });
});
