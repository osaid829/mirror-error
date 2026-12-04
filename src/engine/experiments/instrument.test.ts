import { Object3D } from "three";
import { describe, expect, it, vi } from "vitest";
import { GATES } from "../nexus/registry";
import { load } from "./g02";
import { createInstrument, scienceHandle } from "./instrument";

describe("world and manual controls", () => {
  it("share bounded and quantified values through one observable store", () => {
    const param = { label: "x", initial: .35, min: -1.2, max: 1.2, step: .01 };
    const store = createInstrument([param], ([x]) => [String(x)]);
    const observed = vi.fn();
    const remove = store.subscribe(observed);
    const startDrag = scienceHandle(new Object3D(), store, 0, param, "move x", "y").begin();
    expect(startDrag(80, -10, 240)).toBe(true);
    expect(store.getSnapshot().values).toEqual([.45]);
    expect(store.set(0, 3)).toBe(true);
    expect(store.getSnapshot().values).toEqual([1.2]);
    expect(store.set(0, Infinity)).toBe(false);
    expect(observed).toHaveBeenCalledTimes(2);
    remove();
  });

  it("uses the Flatland prediction slice as the initial observed geometry", async () => {
    const gate = await load(GATES[1], new AbortController().signal);
    expect(gate.instrument?.getSnapshot()).toMatchObject({
      values: [.35],
      readouts: ["Live slice · h = 0.35", "Disk radius 0.93675"],
    });
    expect(gate.handles?.[0].anchor.position.z).toBe(.35);
    gate.handles?.[0].begin()(0, -65, 240);
    expect(gate.instrument?.getSnapshot().readouts[1]).toContain("Tangent point");
    gate.dispose();
  });
});
