import { describe, expect, it, vi } from "vitest";
import { BufferGeometry, Material } from "three";
import { GATES, type GateId } from "../nexus/registry";
import { experimentLoaders } from "./loaders";

describe("lazy GateExperiment lifecycle", () => {
  it.each(GATES)("registers and disposes $id independently", async gate => {
    const loader = experimentLoaders[gate.sceneEntry as Lowercase<GateId>];
    expect(gate.availability).toBe("playable");
    const signal = new AbortController().signal;
    const first = await loader(gate, signal);
    const second = await loader(gate, signal);
    expect(first.group).not.toBe(second.group);
    expect(first.Panel).toBeDefined();
    const resources = new Set<BufferGeometry | Material>();
    first.group.traverse(object => {
      if ("geometry" in object && object.geometry instanceof BufferGeometry) {
        resources.add(object.geometry);
        const position = object.geometry.getAttribute("position");
        expect(Array.from(position.array).every(Number.isFinite)).toBe(true);
      }
      if ("material" in object && object.material instanceof Material) resources.add(object.material);
    });
    expect(resources.size).toBeGreaterThan(0);
    const cleanup = [...resources].map(resource => {
      const listener = vi.fn();
      resource.addEventListener("dispose", listener);
      return listener;
    });
    first.layout?.(.46);
    first.layout?.(1.6);
    first.dispose();
    first.dispose();
    expect(first.group.children).toHaveLength(0);
    cleanup.forEach(listener => expect(listener).toHaveBeenCalledTimes(1));
    expect(second.group.children.length).toBeGreaterThan(0);
    second.dispose();
  });

  it("rejects a cancelled request before creating a group", async () => {
    const gate = GATES.find(record => record.id === "G02")!;
    const controller = new AbortController();
    const loading = experimentLoaders.g02(gate, controller.signal);
    controller.abort();
    await expect(loading).rejects.toHaveProperty("name", "AbortError");
  });
});
