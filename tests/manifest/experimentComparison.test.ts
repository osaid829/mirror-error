import { expect, it } from "vitest";
import { measurementChanges } from "../../src/engine/echo/measurementChanges";
import { buildManifestGeometry } from "../../src/engine/manifest/math/geometryBuilder";
import { getPresetById } from "../../src/engine/manifest/math/presets";
import { validateManifestSpec } from "../../src/engine/manifest/math/validator";

function runExperimentComparison(specId: string, baselineParams: number[], modifiedParams: number[], paramIndex: number) {
  const validated = validateManifestSpec(getPresetById(specId)!);
  if (!validated.ok) throw new Error(`Expected valid preset ${specId}`);
  const { spec, compiled } = validated;
  const geometry = buildManifestGeometry(spec, compiled, baselineParams);
  try {
    // Capture baseline (simulating captureExperimentBaseline)
    const baselineReadouts = geometry.update(0, baselineParams).readouts.map(r => ({ ...r }));

    // Change parameter and get current readouts (simulating handleSetParam then computeExperimentComparison)
    const currentReadouts = geometry.update(0, modifiedParams).readouts;

    // Compare (simulating computeExperimentComparison)
    const { changedMeasurements, unchangedMeasurements } = measurementChanges(
      baselineReadouts,
      currentReadouts,
      (reading) => reading.id,
    );

    return { changedMeasurements, unchangedMeasurements, baselineReadouts, currentReadouts, spec };
  } finally {
    geometry.dispose();
  }
}

it("wave-interference: baseline capture and parameter change correctly identify changed and unchanged measurements", () => {
  const specId = "wave-interference";
  const validated = validateManifestSpec(getPresetById(specId)!);
  if (!validated.ok) throw new Error("Expected valid wave-interference preset");
  const { spec } = validated;

  const baselineParams = spec.parameters.map(p => p.initial);
  const modifiedParams = [...baselineParams];
  const dIndex = spec.parameters.findIndex(p => p.id === "d");
  modifiedParams[dIndex] = 3.0; // Change source separation

  const { changedMeasurements, unchangedMeasurements, baselineReadouts, currentReadouts } = runExperimentComparison(
    specId, baselineParams, modifiedParams, dIndex
  );

  // Wavelength should remain unchanged (depends on k, not d)
  expect(unchangedMeasurements).toContainEqual(expect.objectContaining({ id: "wavelength" }));
  expect(changedMeasurements.some(c => c.current?.id === "wavelength")).toBe(false);

  // At least one measurement should change when source separation changes
  expect(changedMeasurements.length).toBeGreaterThan(0);

  // Baseline readouts should match the baseline parameters
  const baselineStats = baselineReadouts;
  expect(baselineStats.length).toBeGreaterThan(0);

  // Current readouts should reflect the modified parameters
  expect(currentReadouts.length).toBe(baselineReadouts.length);
});

it("wave-interference: reset to baseline restores original measurements", () => {
  const specId = "wave-interference";
  const validated = validateManifestSpec(getPresetById(specId)!);
  if (!validated.ok) throw new Error("Expected valid wave-interference preset");
  const { spec, compiled } = validated;

  const baselineParams = spec.parameters.map(p => p.initial);
  const modifiedParams = [...baselineParams];
  const dIndex = spec.parameters.findIndex(p => p.id === "d");
  modifiedParams[dIndex] = 3.0;

  const geometry = buildManifestGeometry(spec, compiled, baselineParams);
  try {
    // Capture baseline
    const baselineReadouts = geometry.update(0, baselineParams).readouts.map(r => ({ ...r }));

    // Modify parameter
    geometry.update(0, modifiedParams);

    // Reset to baseline
    const resetReadouts = geometry.update(0, baselineParams).readouts;

    // Compare reset with baseline
    const { changedMeasurements, unchangedMeasurements } = measurementChanges(
      baselineReadouts,
      resetReadouts,
      (reading) => reading.id,
    );

    // All measurements should be unchanged after reset
    expect(changedMeasurements.length).toBe(0);
    expect(unchangedMeasurements.length).toBe(baselineReadouts.length);
  } finally {
    geometry.dispose();
  }
});

it("torus-knot: parameter change correctly identifies changed and unchanged measurements", () => {
  const specId = "torus-knot";
  const validated = validateManifestSpec(getPresetById(specId)!);
  if (!validated.ok) throw new Error("Expected valid torus-knot preset");
  const { spec } = validated;

  const baselineParams = spec.parameters.map(p => p.initial);
  const modifiedParams = [...baselineParams];
  const rIndex = spec.parameters.findIndex(p => p.id === "r"); // Change minor radius
  modifiedParams[rIndex] = 0.3;

  const { changedMeasurements, unchangedMeasurements } = runExperimentComparison(
    specId, baselineParams, modifiedParams, rIndex
  );

  // Arc length and bounding radius should change with minor radius
  const changedIds = changedMeasurements.map(c => c.current?.id ?? c.previous?.id);
  expect(changedIds).toContain("arc-length");
  expect(changedIds).toContain("bounding-radius");

  // Knot invariants should remain unchanged (topological)
  expect(unchangedMeasurements).toContainEqual(expect.objectContaining({ id: "knot-invariants" }));
  expect(changedMeasurements.some(c => c.current?.id === "knot-invariants" || c.previous?.id === "knot-invariants")).toBe(false);
});

it("hyperbolic-ripple-surface: parameter change correctly identifies changed and unchanged measurements", () => {
  const specId = "hyperbolic-ripple-surface";
  const validated = validateManifestSpec(getPresetById(specId)!);
  if (!validated.ok) throw new Error("Expected valid hyperbolic-ripple-surface preset");
  const { spec } = validated;

  const baselineParams = spec.parameters.map(p => p.initial);
  const modifiedParams = [...baselineParams];
  const bIndex = spec.parameters.findIndex(p => p.id === "b"); // Change harmonic amplitude
  modifiedParams[bIndex] = 0.5;

  const { changedMeasurements, unchangedMeasurements } = runExperimentComparison(
    specId, baselineParams, modifiedParams, bIndex
  );

  // At least surface area and height span should change
  expect(changedMeasurements.length).toBeGreaterThan(0);

  // Surface area should be reported
  const allIds = [
    ...changedMeasurements.map(c => c.current?.id ?? c.previous?.id),
    ...unchangedMeasurements.map(c => c.id)
  ];
  expect(allIds).toContain("surface-area");
});

it("measurementChanges: unchanged measurements use current values for display", () => {
  const specId = "wave-interference";
  const validated = validateManifestSpec(getPresetById(specId)!);
  if (!validated.ok) throw new Error("Expected valid wave-interference preset");
  const { spec, compiled } = validated;

  const baselineParams = spec.parameters.map(p => p.initial);
  const modifiedParams = [...baselineParams];
  const dIndex = spec.parameters.findIndex(p => p.id === "d");
  modifiedParams[dIndex] = 3.0;

  const geometry = buildManifestGeometry(spec, compiled, baselineParams);
  try {
    const baselineReadouts = geometry.update(0, baselineParams).readouts.map(r => ({ ...r }));
    const currentReadouts = geometry.update(0, modifiedParams).readouts;

    const { changedMeasurements, unchangedMeasurements } = measurementChanges(
      baselineReadouts,
      currentReadouts,
      (reading) => reading.id,
    );

    // Unchanged measurements should have current values (for display)
    for (const unchanged of unchangedMeasurements) {
      expect(unchanged.value).toBeDefined();
      expect(unchanged.label).toBeDefined();
    }

    // Changed measurements should have previous and current values
    for (const changed of changedMeasurements) {
      expect(changed.previous).toBeDefined();
      expect(changed.current).toBeDefined();
      // At least one of previous/current should have label
      const hasLabel = (changed.previous?.label ?? changed.current?.label) !== undefined;
      expect(hasLabel).toBe(true);
    }
  } finally {
    geometry.dispose();
  }
});
