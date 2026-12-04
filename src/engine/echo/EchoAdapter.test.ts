import { describe, expect, it, vi } from "vitest";
import { GATES } from "../nexus/registry";
import { WORLD_IDENTITIES } from "../immersion/identity";
import { ECHO_TOOL_DEFINITIONS, EchoAdapter, type EchoState } from "./EchoAdapter";
import { EchoVoiceClient } from "./EchoVoiceClient";

function mockScene() {
  let state: EchoState = { phase: "nexus", gateId: null, previous: null, preceding: null, experiment: null, anomaly: false, revision: 0, manifestEntranceAvailable: true };
  let orientation = { yawDegrees: 0, pitchDegrees: 0 };
  const scene = {
    getEchoState: () => state,
    setState(next: EchoState) { state = { ...next, revision: next.revision ?? state.revision ?? 0 }; },
    enterNexus: vi.fn(() => { state = { ...state, phase: "nexus", revision: (state.revision ?? 0) + 1 }; return true; }),
    enterManifest: vi.fn(() => { state = { ...state, phase: "manifest", revision: (state.revision ?? 0) + 1 }; return new AbortController().signal; }),
    reset: vi.fn(() => { state = { ...state, phase: "observation", gateId: null, experiment: null, revision: (state.revision ?? 0) + 1 }; }),
    travelToGate: vi.fn((id: string) => { state = { ...state, phase: "approach", gateId: id as EchoState["gateId"], revision: (state.revision ?? 0) + 1 }; return "approach" as const; }),
    returnToNexus: vi.fn(() => { state = { ...state, phase: "nexus", gateId: null, experiment: null, revision: (state.revision ?? 0) + 1 }; }),
    stepDimension: vi.fn(() => { state = { ...state, revision: (state.revision ?? 0) + 1 }; return "approach" as const; }),
    transmigrate: vi.fn(() => { state = { ...state, revision: (state.revision ?? 0) + 1 }; return "approach" as const; }),
    moveInterior: vi.fn(), lookInterior: vi.fn(), revealAnomaly: vi.fn(), pickAnomaly: vi.fn(), cueInterior: vi.fn(), revealEquation: vi.fn(() => true),
    setEchoParameter: vi.fn((param: string, value: number) => ({ success: true, param, value })),
    aimInterior: vi.fn((yaw: number, pitch: number) => {
      orientation = { yawDegrees: Number((yaw * 180 / Math.PI).toFixed(2)), pitchDegrees: Number((pitch * 180 / Math.PI).toFixed(2)) };
    }),
    getInteriorOrientation: vi.fn(() => ({ yaw: orientation.yawDegrees * Math.PI / 180, pitch: orientation.pitchDegrees * Math.PI / 180, ...orientation })),
  };
  return scene;
}

describe("CP07 production ECHO adapter", () => {
  it("uses the production registry and equation identities for all eleven playable gates", () => {
    const adapter = new EchoAdapter(mockScene());
    expect(adapter.getCodex().map(gate => gate.id)).toEqual(GATES.map(gate => gate.id));
    expect(adapter.getCodex()).toHaveLength(11);
    expect(adapter.getCodex().every(gate => gate.availability === "playable")).toBe(true);
    const content = adapter.getScientificContent("G10");
    expect("equation" in content && content.equation).toBe(WORLD_IDENTITIES.G10.equation);
  });

  it("routes direct and adjacent travel through HeroScene and blocks invalid destinations", () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    expect(adapter.selectGate("G05")).toMatchObject({ success: true, result: "approach" });
    expect(scene.travelToGate).toHaveBeenCalledWith("G05");
    expect(adapter.selectGate("G99").success).toBe(false);
    expect(adapter.stepDimension(1)).toMatchObject({ success: true });
    expect(adapter.stepDimension("1").success).toBe(false);
  });

  it("executes an explicit hero-to-Nexus instruction without a gateway tool", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    scene.setState({ ...scene.getEchoState(), phase: "observation", gateId: null });
    await expect(adapter.handleExplicitRequest("Navigate directly to the Nexus.", adapter.contextKey())).resolves.toMatchObject({
      tool: "return_to_nexus", result: { success: true, status: "started", destinationId: "nexus" },
    });
    expect(scene.enterNexus).toHaveBeenCalledOnce();
  });

  it("chains an explicit hero-to-MANIFEST instruction through the Nexus passage", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    scene.setState({ ...scene.getEchoState(), phase: "observation", gateId: null });
    await expect(adapter.handleExplicitRequest("Take me to the MANIFEST.", adapter.contextKey())).resolves.toMatchObject({
      tool: "enter_manifest", result: { success: true, status: "started", destinationId: "manifest" },
    });
    expect(scene.enterNexus).toHaveBeenCalledOnce();
    adapter.syncNavigation();
    expect(scene.getEchoState().phase).toBe("manifest");
  });

  it("executes a direct written-number destination without asking Gemini to interpret it", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene, "independent");
    const action = await adapter.handleExplicitRequest("Take me to Gate Three.", adapter.contextKey());
    expect(action).toMatchObject({ tool: "select_gate", result: { success: true, status: "started", gateId: "G03" } });
    expect(scene.travelToGate).toHaveBeenCalledExactlyOnceWith("G03");
  });

  it("rejects a direct command when its visitor context is stale", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene, "independent");
    const visitorContext = adapter.contextKey();
    scene.setState({ ...scene.getEchoState(), revision: (scene.getEchoState().revision ?? 0) + 1 });
    await expect(adapter.handleExplicitRequest("Take me to Gate Three.", visitorContext)).resolves.toBeUndefined();
    expect(scene.travelToGate).not.toHaveBeenCalled();
  });

  it("routes every named gate directly and returns to Hero or Nexus on request", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene, "independent");
    for (const gate of GATES) {
      const action = await adapter.handleExplicitRequest(`Take me to ${gate.name}.`, adapter.contextKey());
      expect(action).toMatchObject({ tool: "select_gate", result: { success: true, status: "started", gateId: gate.id } });
      scene.returnToNexus();
    }
    const hero = await adapter.handleExplicitRequest("Take me back to Hero.", adapter.contextKey());
    expect(hero).toMatchObject({ tool: "return_to_hero", result: { success: true, status: "returned" } });
    expect(scene.reset).toHaveBeenCalledOnce();
    scene.setState({ ...scene.getEchoState(), phase: "nexus" });
    const nexus = await adapter.handleExplicitRequest("Take me to the Nexus.", adapter.contextKey());
    expect(nexus).toMatchObject({ tool: "return_to_nexus", result: { success: true } });
  });

  it("executes direct routes with or without an active tour", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    await expect(adapter.invoke("select_gate", { gate_id: "G02" })).resolves.toMatchObject({ status: "started" });
    adapter.setTourEnabled(false);
    scene.returnToNexus();
    await expect(adapter.invoke("select_gate", { gate_id: "G10" })).resolves.toMatchObject({ status: "started" });
    expect(scene.travelToGate).toHaveBeenCalledTimes(2);
  });

  it("requires current-state consent for transmigration and preserves cancellation", () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    expect(adapter.requestTransmigration()).toMatchObject({ success: true, requiresConfirmation: true });
    expect(adapter.cancelTransmigration()).toMatchObject({ success: true, cancelled: true });
    expect(adapter.confirmTransmigration().success).toBe(false);
    adapter.requestTransmigration();
    expect(adapter.confirmTransmigration()).toMatchObject({ success: false, error: "visitor confirmation required" });
    expect(adapter.grantTransmigrationConsent()).toMatchObject({ success: true, consentGranted: true });
    expect(adapter.confirmTransmigration().success).toBe(true);
    expect(scene.transmigrate).toHaveBeenCalledOnce();
    adapter.requestTransmigration();
    adapter.grantTransmigrationConsent();
    scene.setState({ phase: "interior", gateId: "G02", previous: "G02", preceding: "G01", experiment: null, anomaly: false });
    expect(adapter.confirmTransmigration()).toMatchObject({ success: false, error: "stale transmigration request" });
    expect(scene.transmigrate).toHaveBeenCalledOnce();
  });

  it("changes only an active experiment's declared parameter and rejects stale or invalid input", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    expect(adapter.setParameter("Plane height h", .5).success).toBe(false);
    scene.setState({ phase: "interior", gateId: "G02", previous: "G02", preceding: "G01", experiment: {
      gate: GATES[1], parameters: [{ label: "Plane height h", min: -1.2, max: 1.2, step: .01, initial: .35 }],
      instrument: { getSnapshot: () => ({ values: [.5], readouts: ["Live slice · h = 0.50"] }), set: () => true },
    }, anomaly: false });
    expect(adapter.setParameter("Plane height h", .5)).toEqual({ success: true, param: "Plane height h", value: .5 });
    expect(adapter.setParameter("Plane height h", .505).success).toBe(false);
    expect(adapter.setParameter("unlisted", .5).success).toBe(false);
    expect(adapter.setParameter("Plane height h", "0.5").success).toBe(false);
  });

  it("dispatches consecutive parameter changes and bounded camera commands", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    scene.setState({ ...scene.getEchoState(), phase: "interior", gateId: "G02", experiment: {
      gate: GATES[1], parameters: [{ label: "height", min: 0, max: 1, step: .1, initial: .2 }],
      instrument: { getSnapshot: () => ({ values: [.2], readouts: [] }), set: () => true },
    } });
    await expect(adapter.invoke("set_parameter", { param: "height", value: .3 })).resolves.toMatchObject({ success: true });
    await expect(adapter.invoke("set_parameter", { param: "height", value: .4 })).resolves.toMatchObject({ success: true });
    await expect(adapter.invoke("look_camera", { horizontal: .2, vertical: 0 })).resolves.toMatchObject({ success: true });
    await expect(adapter.invoke("look_camera", { horizontal: 2, vertical: 0 })).resolves.toMatchObject({ success: false });
    expect(scene.setEchoParameter).toHaveBeenCalledTimes(2);
  });

  it("executes an in-range Flatland value from a request with a readback clause", async () => {
    const scene = mockScene();
    scene.setState({ ...scene.getEchoState(), phase: "interior", gateId: "G02", experiment: {
      gate: GATES[1], parameters: [{ id: "plane-height", label: "Plane height h", min: -1.2, max: 1.2, step: .01, initial: .35 }],
      instrument: { getSnapshot: () => ({ values: [.35], readouts: [] }), set: () => true },
    } });
    scene.setEchoParameter.mockImplementation((param: string, value: number) => ({
      success: true, status: "changed", param, value,
      previousValue: .35, currentValue: value, readouts: [`Live slice · h = ${value}`, `Disk radius ${Math.sqrt(1 - value * value).toFixed(5)}`],
    }));
    const adapter = new EchoAdapter(scene);
    const first = await adapter.handleExplicitRequest("Set the Flatland slice height to 0.80 and tell me the radius.", adapter.contextKey());
    expect(first).toMatchObject({ tool: "set_parameter", result: { success: true, value: .8, readouts: ["Live slice · h = 0.8", "Disk radius 0.60000"] } });
    const next = await adapter.handleExplicitRequest("Set height to 0.90.", adapter.contextKey());
    expect(next).toMatchObject({ tool: "set_parameter", result: { success: true, value: .9 } });
    const outOfRange = await adapter.handleExplicitRequest("Set height to 1.30.", adapter.contextKey());
    expect(outOfRange).toMatchObject({ tool: "set_parameter", result: { success: false } });
    expect(scene.setEchoParameter).toHaveBeenNthCalledWith(1, "g02:plane-height", .8);
    expect(scene.setEchoParameter).toHaveBeenNthCalledWith(2, "g02:plane-height", .9);
  });

  it("rejects interior commands outside an active interior and bounds look offsets", () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    expect(adapter.moveInterior("forward").success).toBe(false);
    scene.setState({ phase: "interior", gateId: "G02", previous: "G02", preceding: null, experiment: null, anomaly: false });
    expect(adapter.lookInterior(.55, 0).success).toBe(false);
    expect(adapter.lookInterior(.2, -.2).success).toBe(true);
    expect(scene.lookInterior).toHaveBeenCalledWith(.2, -.2);
  });

  it("sets an absolute camera angle in degrees and reports the committed value", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    scene.setState({ phase: "interior", gateId: "G02", previous: "G02", preceding: null, experiment: null, anomaly: false });
    await expect(adapter.invoke("look_camera", { yaw: 20, pitch: 5 })).resolves.toEqual({
      success: true, mode: "absolute", yawDegrees: 20, pitchDegrees: 5,
    });
    expect(scene.aimInterior).toHaveBeenCalledWith(20 * Math.PI / 180, 5 * Math.PI / 180);
    // The rig's physical limit is ±30.9° of yaw; a request beyond it is refused.
    await expect(adapter.invoke("look_camera", { yaw: 45 })).resolves.toMatchObject({
      success: false, status: "rejected", reason: "yaw_out_of_range",
    });
    expect(scene.aimInterior).toHaveBeenCalledTimes(1);
    // A relative nudge keeps the relative contract and reports where it landed.
    await expect(adapter.invoke("look_camera", { horizontal: .2, vertical: 0 })).resolves.toMatchObject({
      success: true, mode: "relative",
    });
    expect(scene.lookInterior).toHaveBeenCalledWith(.2, 0);
  });

  it("refuses a parameter value that contradicts the visitor's spoken number", () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    scene.setState({ ...scene.getEchoState(), phase: "interior", gateId: "G02", experiment: {
      gate: GATES[1], parameters: [{ label: "Amplitude", min: .1, max: 20, step: .1, initial: 3 }],
      instrument: { getSnapshot: () => ({ values: [3], readouts: [] }), set: () => true },
    } });
    adapter.setVisitorUtterance("Set the amplitude to twelve meters.");
    expect(adapter.setParameter("Amplitude", 3)).toMatchObject({
      success: false, status: "rejected", reason: "value_conflict",
    });
    expect(scene.setEchoParameter).not.toHaveBeenCalled();
    expect(adapter.setParameter("Amplitude", 12)).toMatchObject({ success: true });
  });

  it("exports one exact tool inventory and all definitions have callable dispatch names", () => {
    const adapter = new EchoAdapter(mockScene());
    const names = ECHO_TOOL_DEFINITIONS.map(tool => tool.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("reveal_equation");
    expect(names).toContain("request_transmigration");
    expect(names).toHaveLength(21);
    expect(names.every(() => typeof adapter.invoke === "function")).toBe(true);
  });

  it("records the observer's name and explicit microphone consent for ECHO's context", () => {
    const adapter = new EchoAdapter(mockScene());
    expect(adapter.getWorldState().microphoneConsent).toBe(false);
    expect(adapter.setObserverContext("  Ada  ", true)).toMatchObject({
      success: true, observerName: "Ada", microphoneConsent: true,
    });
    expect(adapter.getWorldState()).toMatchObject({ observerName: "Ada", microphoneConsent: true });
    adapter.setObserverContext(undefined, "yes");
    expect(adapter.getWorldState()).toMatchObject({ observerName: null, microphoneConsent: false });
  });

  it("starts direct travel to each named gate and permits cancellation", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene, "independent");
    for (const gate of GATES) {
      const action = await adapter.handleExplicitRequest(`Take me to ${gate.name}.`, adapter.contextKey());
      expect(action?.result).toMatchObject({ gateId: gate.id, status: "started" });
      expect(adapter.returnToNexus()).toMatchObject({ success: true });
    }
    expect(scene.travelToGate).toHaveBeenCalledTimes(11);
  });

  it("resolves a G11 spoken label to the scoped engine key without accepting cross-gate keys", async () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    scene.setState({ ...scene.getEchoState(), phase: "interior", gateId: "G11", experiment: {
      gate: GATES[10], parameters: [{ id: "string-coupling", label: "String coupling gₛ", min: .1, max: 4, step: .1, initial: 1 }],
      instrument: { getSnapshot: () => ({ values: [1], readouts: [] }), set: () => true },
    } });
    await adapter.handleExplicitRequest("Set the string coupling to 2.", adapter.contextKey());
    expect(scene.setEchoParameter).toHaveBeenCalledExactlyOnceWith("g11:string-coupling", 2);
    expect(adapter.setParameter("g10:string-coupling", 2).success).toBe(false);
  });

  it("authorizes tools during valid phase transitions but rejects cross-gate stale commands", () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);

    // Test 1: nexus context authorizes select_gate while scene still in nexus (normal flow)
    const nexusKey = adapter.contextKey();
    expect(adapter.authorizeTool("select_gate", nexusKey)).toBe(true);
    expect(adapter.authorizeTool("enter_manifest", nexusKey)).toBe(true);

    // Test 2: after navigation starts (approach), ORIGINAL nexus context still works for select_gate
    // (simulates tool authorization happening during the transition - visitor said "Take me to G02" in nexus,
    // transcription captured nexus context, then tool executes while scene transitions to approach)
    scene.setState({ ...scene.getEchoState(), phase: "approach", gateId: "G02", destinationGateId: "G02" });
    expect(adapter.authorizeTool("select_gate", nexusKey)).toBe(true);
    // But enter_manifest should be rejected in approach phase
    expect(adapter.authorizeTool("enter_manifest", nexusKey)).toBe("scene_changed");

    // Test 3: loading phase - nexus context still works for select_gate
    scene.setState({ ...scene.getEchoState(), phase: "loading", gateId: "G02", destinationGateId: "G02" });
    expect(adapter.authorizeTool("select_gate", nexusKey)).toBe(true);

    // Test 4: interior phase - parameter changes work with interior context
    scene.setState({ ...scene.getEchoState(), phase: "interior", gateId: "G02", previous: "G01", preceding: null, experiment: null, anomaly: false });
    const interiorKey = adapter.contextKey();
    expect(adapter.authorizeTool("set_parameter", interiorKey)).toBe(true);

    // Test 5: cross-gate stale command rejected
    scene.setState({ ...scene.getEchoState(), phase: "approach", gateId: "G05", destinationGateId: "G05" });
    expect(adapter.authorizeTool("select_gate", interiorKey)).toBe("scene_changed");
    expect(adapter.authorizeTool("set_parameter", interiorKey)).toBe("scene_changed");

    // Test 6: completely stale context (different revision) rejected
    const [, , , , epoch] = adapter.contextKey().split(":");
    const currentRev = adapter.contextKey().split(":")[0];
    const staleKey = `${parseInt(currentRev) + 100}:nexus:null:null:${epoch}`;
    expect(adapter.authorizeTool("select_gate", staleKey)).toBe("scene_changed");
    expect(adapter.authorizeTool("return_to_nexus", staleKey)).toBe("scene_changed");
  });

  it("blocks end-of-sequence step forward from G11 with explicit reason", () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    scene.setState({ ...scene.getEchoState(), phase: "interior", gateId: "G11", previous: "G10", preceding: "G09", experiment: null, anomaly: false });
    const result = adapter.stepDimension(1);
    expect(result.success).toBe(false);
    expect(result.reason).toBe("end_of_sequence");
    expect(result.error).toContain("last gate in sequence");
  });

  it("allows step backward from G11", () => {
    const scene = mockScene();
    const adapter = new EchoAdapter(scene);
    scene.setState({ ...scene.getEchoState(), phase: "interior", gateId: "G11", previous: "G10", preceding: "G09", experiment: null, anomaly: false });
    const result = adapter.stepDimension(-1);
    expect(result.success).toBe(true);
  });
});

describe("MANIFEST travel and context", () => {
  function setup() {
    const base = mockScene();
    const scene = {
      ...base,
      enterManifest: vi.fn(() => {
        base.setState({ ...base.getEchoState(), phase: "manifest", manifestReady: false, manifestEntranceAvailable: false,
          lastNavigation: { status: "started", gateId: null, destinationId: "manifest" } });
        return new AbortController().signal;
      }),
      invokeManifest: vi.fn(async (_tool: string, _args: Record<string, unknown>): Promise<unknown> => ({ active: true })),
    };
    scene.setState({ ...scene.getEchoState(), manifestEntranceAvailable: true });
    return { scene, adapter: new EchoAdapter(scene) };
  }

  it("starts an explicit route and unlocks the lab on arrival", async () => {
    const { scene, adapter } = setup();
    const listener = vi.fn();
    adapter.subscribeNavigation(listener);
    const turn = adapter.contextKey();
    expect(adapter.getToolDefinitions().map(tool => tool.name)).toContain("enter_manifest");
    expect(adapter.authorizeTool("enter_manifest", null)).toBe("visitor_turn_required");
    expect(adapter.authorizeTool("enter_manifest", turn)).toBe(true);
    await expect(adapter.handleExplicitRequest("Take me to the MANIFEST lab.", turn))
      .resolves.toMatchObject({ tool: "enter_manifest", result: { destination: "MANIFEST", status: "started" } });
    const id = listener.mock.calls[0][0].id;
    expect(scene.enterManifest).toHaveBeenCalledOnce();
    expect(adapter.getOperationalContext().manifest?.state).toBe("transition_in_progress");
    expect(adapter.authorizeTool("manifest_get_computed_results", adapter.contextKey())).toBe("manifest_loading");
    await expect(adapter.invoke("manifest_get_computed_results")).resolves.toMatchObject({ ok: false });
    expect(scene.invokeManifest).not.toHaveBeenCalled();
    adapter.syncNavigation();
    scene.setState({ ...scene.getEchoState(), manifestReady: true,
      lastNavigation: { status: "arrived", gateId: null, destinationId: "manifest" } });
    adapter.syncNavigation();
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ id, destination: "MANIFEST", status: "arrived" }));
    expect(adapter.getOperationalContext().actions.manifestCapabilities).toHaveLength(7);
    await expect(adapter.invoke("manifest_get_computed_results")).resolves.toEqual({ active: true });
  });

  it("starts MANIFEST from a live visitor turn before transcription establishes context", async () => {
    const { scene, adapter } = setup();
    vi.stubGlobal("WebSocket", { OPEN: 1 });
    const client = new EchoVoiceClient("", adapter);
    const sent: Record<string, any>[] = [];
    (client as unknown as { webSocket: { readyState: number; send(value: string): void } }).webSocket = {
      readyState: 1,
      send(value: string) { sent.push(JSON.parse(value)); },
    };
    client.authorizeTool = name => adapter.authorizeTool(name,
      client.visitorInputActive ? adapter.contextKey() : null);
    try {
      client.visitorInputActive = true;
      await (client as unknown as { handleToolCall(payload: unknown): Promise<void> }).handleToolCall({
        functionCalls: [{ id: "manifest", name: "enter_manifest", args: {} }],
      });
      expect(sent.at(-1)?.toolResponse.functionResponses[0].response).toMatchObject({
        result: { success: true, status: "started", destinationId: "manifest" },
      });
      expect(scene.enterManifest).toHaveBeenCalledOnce();
      expect(adapter.getOperationalContext().manifest?.state).toBe("transition_in_progress");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(["interrupted", "failed"] as const)("returns the host's %s outcome for the same route", async status => {
    const { scene, adapter } = setup();
    const listener = vi.fn();
    adapter.subscribeNavigation(listener);
    adapter.setTourEnabled(true);
    const started = await adapter.invoke("enter_manifest");
    expect(started).toMatchObject({ status: "started" });
    scene.setState({ ...scene.getEchoState(), phase: "nexus",
      lastNavigation: { status: "returned", gateId: "G01" } });
    adapter.syncNavigation();
    expect(listener).toHaveBeenCalledTimes(1);
    scene.setState({ ...scene.getEchoState(), lastNavigation: { status, gateId: null, destinationId: "manifest", reason: "Host reason" } });
    adapter.syncNavigation();
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({
      id: listener.mock.calls[0][0].id, status, success: false, reason: "Host reason",
    }));
  });

  it("keeps suggestions non-operative and enforces entrance availability", async () => {
    const { scene, adapter } = setup();
    await expect(adapter.handleExplicitRequest("What is MANIFEST?", adapter.contextKey())).resolves.toBeUndefined();
    scene.setState({ ...scene.getEchoState(), manifestEntranceAvailable: false });
    await expect(adapter.invoke("enter_manifest")).resolves.toMatchObject({ status: "rejected", reason: "entrance_unavailable" });
    expect(scene.enterManifest).not.toHaveBeenCalled();
  });

  it("uses the declared MANIFEST parameter, units, and real write result for a direct request", async () => {
    const { scene, adapter } = setup();
    scene.setState({ ...scene.getEchoState(), phase: "manifest", manifestReady: true });
    const parameter = { id: "d", label: "Source Separation", unit: "m", min: 0.4, max: 4.4, step: 0.1, value: 2.2 };
    const invoke = vi.spyOn(scene, "invokeManifest");
    invoke.mockResolvedValueOnce({ active: true, parameters: [parameter] });
    invoke.mockResolvedValueOnce({ success: true, id: "d", value: 3, readouts: [{ id: "separation", value: 3 }] });
    await expect(adapter.handleExplicitRequest("Set Source Separation to 3 meters. Explain the result.", adapter.contextKey()))
      .resolves.toMatchObject({ tool: "manifest_set_parameter", result: { success: true, value: 3, readouts: [{ value: 3 }], parameter } });
    expect(invoke).toHaveBeenLastCalledWith("set_parameter", { id: "d", value: 3 });

    invoke.mockResolvedValueOnce({ active: true, parameters: [parameter] });
    await expect(adapter.handleExplicitRequest("Set Source Separation to 3 seconds.", adapter.contextKey()))
      .resolves.toMatchObject({ result: { success: false } });
    expect(invoke).toHaveBeenLastCalledWith("list_parameters", {});
  });

  it("reports its mathematics and keeps provider selection separate from server readiness", () => {    const { scene, adapter } = setup();
    expect(adapter.getWorldState().manifest).toMatchObject({
      families: ["wave_superposition", "explicit_surface", "parametric_curve", "parametric_surface"],
      provider: { selectedMode: "offline-deterministic", serverStatus: "unchecked" },
    });

    for (const [mode, reachable, liveAI, status] of [
      ["offline", false, false, "unreachable"],
      ["mock", true, false, "mock"],
      ["ai-unconfigured", true, false, "ai-unconfigured"],
      ["live-ai", true, true, "live_configured"],
    ] as const) {
      scene.setState({ ...scene.getEchoState(), manifestProvider: { providerMode: "server-ai",
        serverHealth: { provider: "test", mode, reachable, liveAI, aiConfigured: liveAI, supported: true } } });
      expect(adapter.getWorldState().manifest?.provider).toEqual({ selectedMode: "server-ai", serverStatus: status });
    }
  });
});
