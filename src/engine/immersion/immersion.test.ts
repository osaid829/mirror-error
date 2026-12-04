import { describe, expect, it, vi } from "vitest";
import { Group, PerspectiveCamera, Vector3 } from "three";
import { GATES } from "../nexus/registry";
import { InteriorCamera } from "./camera";
import { createImmersionWorld } from "./world";

describe("dimensional immersion", () => {
  it("bounds first-person position and tilt and resets to the scientific view", () => {
    const view = new InteriorCamera();
    const camera = new PerspectiveCamera(46, 1.6, .08, 150);
    const doorway = new Vector3(6, .18, -2.2);
    for (let i = 0; i < 100; i++) {
      view.move("right");
      view.move("up");
      view.move("forward");
      view.look(3, 3);
    }
    view.update(camera, .02, true, 0, doorway);
    expect(camera.position.x).toBeCloseTo(2.6);
    expect(camera.position.y).toBeCloseTo(1.2);
    expect(camera.position.z).toBeCloseTo(7.4);
    expect(camera.rotation.y).toBeGreaterThan(.5);
    expect(camera.rotation.y).toBeLessThan(.6);
    view.update(camera, .02, true, 1, doorway);
    expect(camera.position.x).toBe(2.6);
    view.update(camera, .02, false, 1, doorway);
    expect(camera.position.distanceTo(doorway)).toBeCloseTo(1);
    view.move("home");
    view.update(camera, .02, true, 0, doorway);
    expect(camera.position.toArray()).toEqual([0, 0, 8.6]);
    expect(camera.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  });

  it("keeps spatial landmarks static as the atmosphere animates and releases enhancement assets once", () => {
    const world = createImmersionWorld(GATES[1], "test", 1.6);
    const camera = new PerspectiveCamera(46, 1.6, .08, 150);
    camera.position.z = 8.6;
    camera.updateMatrixWorld();
    const position = world.projectEquation(camera);
    expect(position.visible).toBe(true);
    expect(world.update(1, 3, false, false)).toBe(false);
    expect(world.update(21, 23, false, false)).toBe(true);
    expect(world.projectEquation(camera)).toEqual(position);
    const external = new Group();
    const dispose = vi.fn();
    const detach = world.attach(external, dispose, "echo");
    expect(external.parent).toBe(world.echoAnchor);
    world.dispose();
    detach();
    expect(external.parent).toBeNull();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
