import { describe, expect, it } from "vitest";
import { parameterRangeError, quantizeParam } from "./echoBridge";
import type { ManifestParameter } from "../spec/manifestSpec";

const parameter = {
  id: "amplitude", label: "Amplitude", min: 0.1, max: 2, step: 0.1, initial: 0.4, unit: "m",
} as ManifestParameter;

describe("MANIFEST parameter bounds", () => {
  it("refuses values outside the declared range instead of silently clamping them", () => {
    expect(parameterRangeError(3, parameter)).toBe(
      "Amplitude must stay between 0.1 and 2 m; 3 is outside the declared range.",
    );
    expect(parameterRangeError(-0.5, parameter)).toBe(
      "Amplitude must stay between 0.1 and 2 m; -0.5 is outside the declared range.",
    );
    expect(parameterRangeError(0.1, parameter)).toBeNull();
    expect(parameterRangeError(2, parameter)).toBeNull();
    expect(parameterRangeError(1.2, parameter)).toBeNull();
  });

  it("still quantizes in-range input onto the declared step", () => {
    expect(quantizeParam(0.44, parameter)).toBe(0.4);
    expect(quantizeParam(1.96, parameter)).toBe(2);
  });
});
