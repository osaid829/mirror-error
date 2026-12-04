import { describe, expect, it } from "vitest";
import { ballSection } from "./ballSection";

describe("exact ball sections", () => {
  it.each([[0, 1], [0.35, 0.9367496997597597], [0.6, 0.8], [-0.6, 0.8]])("computes the radius at h=%s", (offset, radius) => {
    expect(ballSection(3, 1, [offset]).radius).toBeCloseTo(radius, 12);
  });
  it("distinguishes a tangent point and a missed section", () => {
    expect(ballSection(3, 1, [-1])).toEqual({ kind: "point", radius: 0 });
    expect(ballSection(3, 1, [1.1])).toEqual({ kind: "empty", radius: null });
  });
  it("supports the six-ball slice and rejects invalid coordinates", () => {
    expect(ballSection(6, 1, [0.3, 0.4, 0.5]).radius).toBeCloseTo(Math.SQRT1_2, 12);
    expect(() => ballSection(3, 1, [NaN])).toThrow(RangeError);
    expect(() => ballSection(3, 1, [0, 0, 0])).toThrow(RangeError);
    expect(() => ballSection(3, 0, [0])).toThrow(RangeError);
  });
});
