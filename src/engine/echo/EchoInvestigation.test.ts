import { describe, expect, it, vi } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { HeroScene } from "../HeroScene";
import { GATES, type GateId } from "../nexus/registry";
import { NexusNavigation } from "../nexus/navigation";
import { experimentLoaders } from "../experiments/loaders";
import { createImmersionWorld } from "../immersion/world";
import { EchoAdapter } from "./EchoAdapter";
import { EchoVoiceClient } from "./EchoVoiceClient";

describe("ECHO investigation through the production action path", () => {
  it("navigates directly, changes G02, completes a prediction and crosses to G05 and G10", async () => {
    const navigation = new NexusNavigation();
    const scene: HeroScene = Object.assign(Object.create(HeroScene.prototype), {
      navigation, journey: { frame: { phase: "nexus" } }, echoRevision: 0,
      options: { experimentLoaders, onEchoReveal: vi.fn() },
      cueInterior: vi.fn(),
    });
    const adapter = new EchoAdapter(scene);
    const client = new EchoVoiceClient("", adapter);
    const clientInternals = client as unknown as {
      webSocket: { readyState: number; send(value: string): void };
      handleToolCall(payload: unknown): Promise<void>;
    };
    let answer: unknown;
    vi.stubGlobal("WebSocket", { OPEN: 1 });
    clientInternals.webSocket = { readyState: 1, send(value: string) {
      answer = JSON.parse(value).toolResponse.functionResponses[0].response;
    } };
    const call = async (name: string, args: object = {}) => {
      await clientInternals.handleToolCall({ functionCalls: [{ id: name, name, args }] });
      return answer;
    };
    const enter = async (id: GateId) => {
      expect(await call("select_gate", { gate_id: id })).toMatchObject({ result: { status: "started" } });
      const signal = navigation.advance(2, true)!;
      const gate = navigation.selection!;
      const experiment = await experimentLoaders[id.toLowerCase() as Lowercase<GateId>](gate, signal);
      expect(navigation.mount(signal)).toBe(true);
      Object.assign(scene, { experiment, interior: { dispose() {} }, interiorAge: 0, scene: { remove() {} } });
      adapter.recordVisit(id);
      return experiment;
    };
    const loaded = [];
    try {
      loaded.push(await enter("G02"));
      expect(await call("predict", { choice: 0 })).toMatchObject({ result: { success: true } });
      expect(await call("demonstrate", { gate_id: "G02", param: "Plane height h", value: .6, reveal: true }))
        .toMatchObject({ result: { value: .6, readouts: expect.arrayContaining(["Disk radius 0.8"]), reveal: { completed: true } } });
      expect(loaded[0].instrument?.getSnapshot().values[0]).toBe(.6);
      loaded.push(await enter("G05"));
      expect(await call("demonstrate", { gate_id: "G02", param: "Plane height h", value: .5 })).toMatchObject({ result: { success: false } });
      expect(await call("set_parameter", { param: "Rotation in degrees", value: 60 })).toMatchObject({ result: { value: 60 } });
      loaded.push(await enter("G10"));
      expect(await call("set_parameter", { param: "Radius r = R/ℓₛ", value: 1 })).toMatchObject({ result: { value: 1 } });
      expect(await call("get_world_state")).toMatchObject({ result: { visited: ["G02", "G05", "G10"], completed: ["G02"] } });
      await call("return_to_nexus");
      expect(navigation.phase).toBe("nexus");
      expect(navigation.phase).toBe("nexus");
      expect(navigation.previous).toBe("G10");
    } finally {
      for (const experiment of loaded) experiment.dispose();
      vi.unstubAllGlobals();
    }
  });

  it("separates a gate in transit from the current environment and reports cancellation", () => {
    const navigation = new NexusNavigation();
    const scene: HeroScene = Object.assign(Object.create(HeroScene.prototype), {
      navigation, journey: { frame: { phase: "nexus" } }, echoRevision: 0,
      options: { experimentLoaders },
    });
    const adapter = new EchoAdapter(scene);
    adapter.setTourEnabled(true);
    const start = adapter.selectGate("G07");
    expect(adapter.getWorldState()).toMatchObject({
      currentGate: null, destinationGate: { id: "G07" }, phase: "approach",
    });
    expect(start).toMatchObject({ status: "started" });
    const signal = navigation.advance(2, true)!;
    scene.returnToNexus();
    expect(signal.aborted).toBe(true);
    expect(adapter.getWorldState()).toMatchObject({
      currentGate: null, destinationGate: null, phase: "nexus",
      lastNavigation: { status: "interrupted", gateId: "G07" },
    });
  });

  it("moves the existing orb beside an object and dissolves it during transit", () => {
    const world = createImmersionWorld(GATES[1], "echo-fixture", 1.5);
    const camera = new PerspectiveCamera();
    camera.position.set(0, 0, 8);
    const before = world.echoAnchor.position.clone();
    world.updateEcho(camera, new Vector3(0, 0, 0), 1, .05, 0, false, "speaking", .8);
    expect(world.echoAnchor.position.x).toBeLessThan(before.x);
    expect(world.echoAnchor.scale.x).toBeGreaterThan(1);
    world.updateEcho(camera, null, 1, .05, 1, true, "idle", 0);
    expect(world.echoAnchor.visible).toBe(false);
    world.dispose();
  });
});
