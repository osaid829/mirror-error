import { expect, it } from "vitest";
import { measurementChanges } from "../../src/engine/echo/measurementChanges";
import { buildManifestGeometry } from "../../src/engine/manifest/math/geometryBuilder";
import { getPresetById } from "../../src/engine/manifest/math/presets";
import { validateManifestSpec } from "../../src/engine/manifest/math/validator";

it("distinguishes the wavelength invariant from changed wave measurements at the same time", () => {
  const validated = validateManifestSpec(getPresetById("wave-interference"));
  if (!validated.ok) throw new Error("Expected a valid wave-interference preset.");
  const { spec, compiled } = validated;
  const separation = spec.parameters.findIndex(param => param.id === "d");
  const values = spec.parameters.map(param => param.initial);
  const geometry = buildManifestGeometry(spec, compiled, values);
  try {
    const before = geometry.update(0, values).readouts.map(reading => ({ ...reading }));
    values[separation] = 3;
    const after = geometry.update(0, values).readouts;
    const { changedMeasurements, unchangedMeasurements } = measurementChanges(before, after, reading => reading.id);
    expect(unchangedMeasurements).toContainEqual(expect.objectContaining({ id: "wavelength", value: "1.142", unit: "m" }));
    expect(changedMeasurements.length).toBeGreaterThan(0);
    expect(changedMeasurements.some(change => change.current?.id === "wavelength")).toBe(false);
  } finally {
    geometry.dispose();
  }
});
