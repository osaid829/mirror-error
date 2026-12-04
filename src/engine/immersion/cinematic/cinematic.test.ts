import { BufferGeometry, Group, InstancedMesh, LineSegments, Matrix4, Mesh, ShaderMaterial } from "three";
import { describe, expect, it, vi } from "vitest";
import { GATES } from "../../nexus/registry";
import { createImmersionWorld } from "../world";
import { installCinematicInterior } from ".";

function mount(gateIndex: number) {
  const gate = GATES[gateIndex];
  const world = createImmersionWorld(gate, "cinematic-test", 1.6);
  const detached = vi.fn();
  let remove: (() => void) | undefined;
  installCinematicInterior(gate, (object, release, layer, tick, cue) => {
    remove = world.attach(object, () => { release(); detached(); }, layer, tick, cue);
    return remove;
  }, new AbortController().signal);
  const group = world.group.children[1].children.at(-1) as Group;
  return { group, world, detached, remove };
}

describe("cinematic scenery", () => {
  it("installs each gate independently and releases it once", () => {
    GATES.forEach((gate, index) => {
      const { group, world, detached, remove } = mount(index);
      expect(group.name).toContain(gate.id);
      expect(group.children.length).toBeGreaterThan(0);
      remove?.();
      expect(group.parent).toBeNull();
      expect(world.group.children).toHaveLength(3);
      world.dispose();
      expect(detached).toHaveBeenCalledOnce();
    });
  });

  it("reuses folding matrices and string buffers across animation and reduced motion", () => {
    const fold = mount(4);
    const frame = fold.group.children[0] as InstancedMesh;
    const first = new Matrix4(), later = new Matrix4();
    frame.getMatrixAt(0, first);
    fold.world.update(1, 1, false, false, 1);
    frame.getMatrixAt(0, later);
    expect(first.equals(later)).toBe(false);
    fold.world.update(2, 2, false, true, 1);
    frame.getMatrixAt(0, first);
    expect(first.equals(later)).toBe(true);
    expect(frame.count).toBe(64);
    fold.world.update(2, 2, false, true, 1, "reduced");
    expect(frame.count).toBe(40);
    fold.world.dispose();

    const strings = mount(9);
    const line = strings.group.children[0] as LineSegments;
    const attribute = line.geometry.getAttribute("position");
    const storage = attribute.array;
    const value = storage[1];
    strings.world.cue("reveal");
    strings.world.update(.7, .7, false, false, .7);
    expect(attribute.array).toBe(storage);
    expect(storage[1]).not.toBe(value);
    strings.world.dispose();
  });

  it("moves all five constructions toward a single focal point and recovers their initial scale", () => {
    const { world, group } = mount(10);
    const arms = group.children.slice(0, 5);
    const initial = arms.map(arm => arm.position.clone());
    world.cue("reveal");
    world.update(4, 4, false, false, 4);
    expect(arms.every(arm => arm.position.distanceTo(arms[0].position) < 1e-6 && Math.abs(arm.scale.x - .15) < 1e-6)).toBe(true);
    world.update(10, 10, false, false, 6);
    expect(arms.every((arm, i) => Math.abs(arm.position.x - initial[i].x) < 1e-6 && arm.scale.x === 1)).toBe(true);
    world.dispose();
  });

  it("retains the main specialist geometry at adaptive quality", () => {
    const hole = mount(3);
    hole.world.update(1, 1, false, false, 1, "reduced");
    expect(hole.group.children.filter(child => child.visible)).toHaveLength(5);
    hole.world.dispose();

    const shards = mount(5);
    shards.world.update(1, 1, false, false, 1, "reduced");
    expect((shards.group.children[0] as InstancedMesh).count).toBe(28);
    expect(shards.group.children.slice(1).every(child => !child.visible)).toBe(true);
    shards.world.dispose();

    const membranes = mount(6);
    membranes.world.update(1, 1, false, false, 1, "reduced");
    expect(membranes.group.children.filter(child => child.visible)).toHaveLength(4);
    expect((membranes.group.children[0] as Mesh<BufferGeometry, ShaderMaterial>).material.uniforms.time.value).toBe(1);
    membranes.world.dispose();
  });
});
