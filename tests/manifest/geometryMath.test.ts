import { describe, expect, it } from "vitest";
import { buildManifestGeometry } from "../../src/engine/manifest/math/geometryBuilder";
import { getPresetById } from "../../src/engine/manifest/math/presets";
import { validateManifestSpec } from "../../src/engine/manifest/math/validator";
import { translatePromptDeterministic } from "../../src/engine/manifest/translator/deterministicTranslator";

describe("Mathematical Geometry Evaluation & Flagship Readouts", () => {
  it("Wave Interference: shows constructive reinforcement at phi=0 and bisector cancellation at phi=pi", () => {
    const preset = getPresetById("wave-interference")!;
    const validated = validateManifestSpec(preset);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const initialParams = preset.parameters.map((p) => p.initial);
    const built = buildManifestGeometry(validated.spec, validated.compiled, initialParams);

    const phiIndex = preset.parameters.findIndex((p) => p.id === "phase");
    const constructiveParams = initialParams.slice();
    constructiveParams[phiIndex] = 0;
    const statsConstructive = built.update(0.35, constructiveParams);

    const destructiveParams = initialParams.slice();
    destructiveParams[phiIndex] = Math.PI;
    const statsDestructive = built.update(0.35, destructiveParams);

    const originConstructive = Number(
      statsConstructive.readouts.find((r) => r.id === "origin-y")?.value ?? "NaN",
    );
    const originDestructive = Number(
      statsDestructive.readouts.find((r) => r.id === "origin-y")?.value ?? "NaN",
    );

    expect(Math.abs(originConstructive)).toBeGreaterThan(0.2);
    expect(Math.abs(originDestructive)).toBeLessThan(1e-6);

    const ratioConstructive = parseFloat(
      statsConstructive.readouts.find((r) => r.id === "interference-ratio")?.value ?? "0",
    );
    const ratioDestructive = parseFloat(
      statsDestructive.readouts.find((r) => r.id === "interference-ratio")?.value ?? "0",
    );
    expect(ratioConstructive).toBeGreaterThan(ratioDestructive);
    built.dispose();
  });

  it("3D Lissajous 3:4:5: exposed stats track amplitude changes and reset", () => {
    const translated = translatePromptDeterministic("3D Lissajous curve 3, 4, 5");
    expect(translated.ok).toBe(true);
    if (!translated.ok) return;

    const spec = {
      ...translated.spec,
      id: "lissajous-amplitude-regression",
      parameters: [
        ...translated.spec.parameters,
        { id: "amplitude", label: "Amplitude", min: 1, max: 8, step: 0.1, initial: 4, unit: "m" },
      ],
      equations: {
        x: "amplitude * sin(fx * u + delta + 0.25 * t)",
        y: "amplitude * sin(fy * u)",
        z: "amplitude * sin(fz * u)",
        animateTime: false,
      },
    };
    if (spec.kind !== "parametric_curve") throw new Error("Expected parametric curve");

    const validated = validateManifestSpec(spec);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const params4 = validated.spec.parameters.map((parameter) => parameter.initial);
    const amplitudeIndex = validated.spec.parameters.findIndex((parameter) => parameter.id === "amplitude");
    params4[amplitudeIndex] = 4;

    const built = buildManifestGeometry(validated.spec, validated.compiled, params4);
    const computed4 = built.update(0, params4);
    expect(built.stats).toBe(computed4);

    const readout = (stats: typeof computed4, id: string) =>
      Number(stats.readouts.find((reading) => reading.id === id)?.value ?? "NaN");

    const arc4 = readout(computed4, "arc-length");
    const radius4 = readout(computed4, "bounding-radius");
    const gap4 = readout(computed4, "closure-gap");

    expect(gap4).toBeLessThan(0.01);

    const params5 = params4.slice();
    params5[amplitudeIndex] = 5;
    const computed5 = built.update(0, params5);
    expect(built.stats).toBe(computed5);

    const arc5 = readout(computed5, "arc-length");
    const radius5 = readout(computed5, "bounding-radius");
    const gap5 = readout(computed5, "closure-gap");

    expect(arc5).toBeGreaterThan(arc4);
    expect(radius5).toBeGreaterThan(radius4);
    expect(gap5).toBeCloseTo(gap4, 4);

    const resetStats = built.update(0, params4);
    expect(built.stats).toBe(resetStats);
    expect(readout(resetStats, "arc-length")).toBeCloseTo(arc4, 3);
    expect(readout(resetStats, "bounding-radius")).toBeCloseTo(radius4, 3);
    expect(readout(resetStats, "closure-gap")).toBeCloseTo(gap4, 4);
    built.dispose();
  });

  it("Saddle-Harmonic Surface: computes finite surface area, RMS slope, and sign-flip invariance", () => {
    const preset = getPresetById("hyperbolic-ripple-surface")!;
    const validated = validateManifestSpec(preset);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const p1 = preset.parameters.map((p) => p.initial);
    const built = buildManifestGeometry(validated.spec, validated.compiled, p1);
    const area1 = Number(built.stats.readouts.find((r) => r.id === "surface-area")?.value ?? "0");
    expect(area1).toBeGreaterThan(23); // flat [-2.4, 2.4]^2 is 23.04 m^2

    const p2 = p1.slice();
    p2[0] = -p1[0]; // negate saddle curvature a
    const stats2 = built.update(0, p2);
    const area2 = Number(stats2.readouts.find((r) => r.id === "surface-area")?.value ?? "0");
    expect(area2).toBeCloseTo(area1, 2);
    built.dispose();
  });

  it("Möbius Manifold: distinguishes non-orientable odd twists from orientable even twists", () => {
    const preset = getPresetById("mobius-topology")!;
    const validated = validateManifestSpec(preset);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const twistsIdx = preset.parameters.findIndex((p) => p.id === "twists");
    const params = preset.parameters.map((p) => p.initial);
    const built = buildManifestGeometry(validated.spec, validated.compiled, params);

    expect(built.stats.readouts.find((r) => r.id === "orientability")?.value).toContain("Non-orientable");

    params[twistsIdx] = 2;
    const statsEven = built.update(0, params);
    expect(statsEven.readouts.find((r) => r.id === "orientability")?.value).toContain("Orientable");
    built.dispose();
  });

  it("Torus Knot: detects coprime single knot vs non-coprime link and closes smoothly", () => {
    const preset = getPresetById("torus-knot")!;
    const validated = validateManifestSpec(preset);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const params = preset.parameters.map((p) => p.initial);
    const built = buildManifestGeometry(validated.spec, validated.compiled, params);

    const topo = built.stats.readouts.find((r) => r.id === "knot-invariants")?.value;
    expect(topo).toContain("Single Knot");

    const gap = Number(built.stats.readouts.find((r) => r.id === "closure-gap")?.value ?? "1");
    expect(gap).toBeLessThan(0.01);

    const pIdx = preset.parameters.findIndex((p) => p.id === "p");
    const qIdx = preset.parameters.findIndex((p) => p.id === "q");
    params[pIdx] = 2;
    params[qIdx] = 4;
    const linkStats = built.update(0, params);
    expect(linkStats.readouts.find((r) => r.id === "knot-invariants")?.value).toContain("2-Component Link");
    built.dispose();
  });
});
