import { describe, expect, it } from "vitest";
import { FLAGSHIP_PRESETS } from "../../src/engine/manifest/math/presets";
import { validateManifestSpec } from "../../src/engine/manifest/math/validator";

describe("ManifestSpec Validator & Resource Guards", () => {
  it("accepts all built-in flagship and gallery presets", () => {
    for (const preset of FLAGSHIP_PRESETS) {
      const result = validateManifestSpec(preset);
      expect(result.ok, `Preset ${preset.id} should validate`).toBe(true);
    }
  });

  it("rejects oversized geometry requests", () => {
    const hugeSurface = structuredClone(FLAGSHIP_PRESETS[1]);
    if (hugeSurface.kind === "explicit_surface") {
      hugeSurface.domain.segmentsX = 240;
      hugeSurface.domain.segmentsZ = 240;
    }
    const resSurface = validateManifestSpec(hugeSurface);
    expect(resSurface.ok).toBe(false);

    const hugeCurve = structuredClone(FLAGSHIP_PRESETS[3]);
    if (hugeCurve.kind === "parametric_curve") {
      hugeCurve.domain.segments = 2500;
    }
    const resCurve = validateManifestSpec(hugeCurve);
    expect(resCurve.ok).toBe(false);
  });

  it("rejects non-finite numerical outputs (division by zero, log of negative)", () => {
    const divZero = structuredClone(FLAGSHIP_PRESETS[1]);
    if (divZero.kind === "explicit_surface") {
      divZero.equations.y = "1 / (x - x)";
    }
    const res1 = validateManifestSpec(divZero);
    expect(res1.ok).toBe(false);

    const logNeg = structuredClone(FLAGSHIP_PRESETS[1]);
    if (logNeg.kind === "explicit_surface") {
      logNeg.equations.y = "log(-1 - r)";
    }
    const res2 = validateManifestSpec(logNeg);
    expect(res2.ok).toBe(false);
  });

  it("rejects degenerate zero-span geometry and out-of-range outputs", () => {
    const flat = structuredClone(FLAGSHIP_PRESETS[2]);
    if (flat.kind === "parametric_surface") {
      flat.equations.x = "0";
      flat.equations.y = "0";
      flat.equations.z = "0";
    }
    expect(validateManifestSpec(flat).ok).toBe(false);

    const exploded = structuredClone(FLAGSHIP_PRESETS[1]);
    if (exploded.kind === "explicit_surface") {
      exploded.equations.y = "1000 * (x^2 + 1)";
    }
    expect(validateManifestSpec(exploded).ok).toBe(false);
  });

  it("rejects malformed parameter bounds and missing scientific metadata", () => {
    const badParam = structuredClone(FLAGSHIP_PRESETS[0]);
    badParam.parameters[0].min = 10;
    badParam.parameters[0].max = 2;
    expect(validateManifestSpec(badParam).ok).toBe(false);

    const missingMeta = structuredClone(FLAGSHIP_PRESETS[0]) as unknown as Record<string, unknown>;
    delete missingMeta.assumptions;
    expect(validateManifestSpec(missingMeta).ok).toBe(false);
  });
});
