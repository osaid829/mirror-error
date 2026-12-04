import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Group, PerspectiveCamera, Scene } from "three";
import { HeroScene } from "../HeroScene";
import { GATES } from "../nexus/registry";
import { NexusNavigation } from "../nexus/navigation";
import { experimentLoaders } from "../experiments/loaders";
import { EchoAdapter } from "./EchoAdapter";
import { EchoVoiceClient } from "./EchoVoiceClient";

class LiveSocket {
  static OPEN = 1;
  readyState = 1;
  sent: Record<string, any>[] = [];
  onopen!: () => void;
  onmessage!: (event: { data: string }) => Promise<void>;
  send(text: string) { this.sent.push(JSON.parse(text)); }
  close() { this.readyState = 3; }
  receive(payload: object) { return this.onmessage({ data: JSON.stringify(payload) }); }
}

function fixture(loaders: Partial<typeof experimentLoaders> = experimentLoaders, options: { hero?: boolean } = {}) {
  const navigation = new NexusNavigation();
  const journey = options.hero
    ? {
        frame: { phase: "observation" as string },
        enterNexus() { this.frame.phase = "threshold"; },
        arriveNexus() { this.frame.phase = "nexus"; },
        reset() { this.frame.phase = "observation"; },
      }
    : { frame: { phase: "nexus" } };
  const scene = Object.assign(Object.create(HeroScene.prototype), {
    navigation, journey, echoRevision: 0,
    options: { experimentLoaders: loaders }, camera: new PerspectiveCamera(), scene: new Scene(),
    seed: "echo-navigation", interiorCamera: { reset() {} },
    // GENESIS renders through WebGL materials that need a document; the voice
    // path only needs its begin/release lifecycle to track the MANIFEST visit.
    genesis: { entrance: new Group(), fold: new Group(), begin: vi.fn(), release: vi.fn() },
  }) as HeroScene;
  const adapter = new EchoAdapter(scene);
  const voice = new EchoVoiceClient("", adapter);
  let turn: string | null = null;
  voice.onReceiveResponse = message => {
    if (message.type === "INPUT_TRANSCRIPTION" && turn === null) turn = adapter.contextKey();
    if (message.type === "TURN_COMPLETE" || message.type === "INTERRUPTED") turn = null;
  };
  voice.authorizeTool = name => adapter.authorizeTool(name,
    turn ?? (voice.visitorInputActive || voice.visitorTurnRecent() ? adapter.contextKey() : null));
  const start = async () => {
    turn = null;
    voice.visitorInputActive = false;
    voice.setToken("fixture");
    voice.connect();
    const socket = (voice as unknown as { webSocket: LiveSocket }).webSocket;
    socket.onopen();
    await socket.receive({ setupComplete: {} });
    return socket;
  };
  const call = async (socket: LiveSocket, name: string, args: object = {}, speech?: string) => {
    await socket.receive({
      ...(speech ? { serverContent: { inputTranscription: { text: speech, finished: true } } } : {}),
      toolCall: { functionCalls: [{ name, args, id: "navigation-test" }] },
    });
    const response = socket.sent.at(-1)?.toolResponse.functionResponses[0].response;
    await socket.receive({ serverContent: { turnComplete: true } });
    return response;
  };
  const mount = async () => {
    const signal = navigation.advance(2, true);
    expect(signal).not.toBeNull();
    const gate = navigation.selection!;
    await (scene as unknown as { enterExperiment(gate: typeof GATES[number], signal: AbortSignal): Promise<void> }).enterExperiment(gate, signal!);
  };
  return { navigation, scene, adapter, voice, start, call, mount, arriveNexus: () => (journey as { arriveNexus?: () => void }).arriveNexus?.() };
}

describe("ECHO operational navigation", () => {
  beforeEach(() => vi.stubGlobal("WebSocket", LiveSocket));
  afterEach(() => vi.unstubAllGlobals());

  it("routes speech-derived Gemini tool calls to each of the eleven production loaders", async () => {
    const f = fixture();
    try {
      const socket = await f.start();
      const initial = socket.sent[0].setup.systemInstruction.parts[0].text;
      for (const gate of GATES) expect(initial).toContain(JSON.stringify({ id: gate.id, name: gate.name, availability: "playable" }));
      f.adapter.setTourEnabled(true);
      for (const gate of GATES) {
        const response = await f.call(socket, "select_gate", { gate_id: gate.id }, `Take me to ${gate.name}.`);
        expect(response).toMatchObject({
          result: { success: true, status: "started", gateId: gate.id },
          world: { destinationGate: { id: gate.id } },
        });
        expect(response.world.currentGate?.id).not.toBe(gate.id);
        await f.mount();
        expect(await f.call(socket, "get_world_state", {}, "Where are we now?")).toMatchObject({
          result: { phase: "interior", tourActive: true, currentGate: { id: gate.id },
            destinationGate: null, lastNavigation: { status: "arrived", gateId: gate.id } },
        });
      }
      expect(await f.call(socket, "step_dimension", { direction: 1 }, "Next gate.")).toMatchObject({
        result: { success: false, reason: "end_of_sequence" },
      });
      expect(await f.call(socket, "select_gate", { gate_id: "G11" }, "Go to G11.")).toMatchObject({
        result: { success: false, reason: "already_here" },
      });
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("refreshes context after manual navigation, permission changes, recovery and reconnection", async () => {
    const f = fixture();
    try {
      const socket = await f.start();
      expect(f.scene.selectGate("G09")).toBe("approach");
      await f.mount();
      expect(await f.call(socket, "get_world_state", {}, "What can I change here?")).toMatchObject({
        result: { currentGate: { id: "G09" }, actions: { selectGate: "direct_with_visitor_request", setParameter: true } },
      });
      // Host-initiated narration ends the visitor turn's authorization window.
      expect(f.voice.sendText("Host observation.")).toBe(true);
      expect(await f.call(socket, "select_gate", { gate_id: "G06" })).toMatchObject({
        reason: "visitor_turn_required", world: { currentGate: { id: "G09" } },
      });
      expect(await f.call(socket, "select_gate", { gate_id: "G06" }, "Take me to G06.")).toMatchObject({
        result: { status: "started" }, world: { destinationGate: { id: "G06" } },
      });
      f.scene.returnToNexus();
      f.voice.disconnect();
      const reconnected = await f.start();
      const setup = reconnected.sent[0].setup.systemInstruction.parts[0].text;
      expect(setup).toContain('"phase":"nexus","currentGate":null,"destinationGate":null');
      expect(setup).toContain('"lastNavigation":{"status":"interrupted","gateId":"G06",');
      f.voice.visitorInputActive = true;
      expect(await f.call(reconnected, "select_gate", { gate_id: "G03" })).toMatchObject({
        result: { status: "started", gateId: "G03" },
      });
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("authorizes a spoken navigation call that arrives before its transcription packet", async () => {
    const f = fixture();
    try {
      const socket = await f.start();
      // Live microphone audio is visitor input. The provider can call the tool
      // before the separately-timed input transcription packet establishes a
      // scene context.
      f.voice.visitorInputActive = true;
      expect(await f.call(socket, "select_gate", { gate_id: "G02" })).toMatchObject({
        result: { success: true, status: "started", gateId: "G02" },
      });
      await f.mount();
      expect(f.scene.getEchoState()).toMatchObject({ phase: "interior", gateId: "G02" });
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("opens MANIFEST and returns to the Nexus across consecutive spoken turns", async () => {
    const f = fixture();
    try {
      const socket = await f.start();
      expect(await f.call(socket, "enter_manifest", {}, "Take me to the MANIFEST.")).toMatchObject({
        result: { success: true, status: "started", destinationId: "manifest" },
      });
      expect(f.scene.getEchoState().phase).toBe("manifest");
      expect(f.navigation.phase).toBe("manifest");
      expect(await f.call(socket, "return_to_nexus", {}, "Take me back to the Nexus.")).toMatchObject({
        result: { success: true, status: "returned" },
      });
      expect(f.scene.getEchoState().phase).toBe("nexus");
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("authorizes a spoken navigation call that arrives just after turn completion", async () => {
    const f = fixture();
    try {
      const socket = await f.start();
      await socket.receive({ serverContent: { inputTranscription: { text: "Take me to G03.", finished: true } } });
      f.voice.visitorInputActive = true;
      await socket.receive({ serverContent: { turnComplete: true } });
      expect(f.voice.visitorInputActive).toBe(false);
      expect(f.voice.visitorTurnRecent()).toBe(true);
      await socket.receive({ toolCall: { functionCalls: [{ name: "select_gate", args: { gate_id: "G03" }, id: "late" }] } });
      expect(socket.sent.at(-1)?.toolResponse.functionResponses[0].response).toMatchObject({
        result: { success: true, status: "started", gateId: "G03" },
      });
      expect(f.navigation.phase).toBe("approach");
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("still rejects an unsupported destination during a live visitor turn", async () => {
    const f = fixture();
    try {
      const socket = await f.start();
      f.voice.visitorInputActive = true;
      expect(await f.call(socket, "select_gate", { gate_id: "G99" })).toMatchObject({
        result: { success: false, status: "rejected", reason: "unknown_or_unplayable_gate" },
      });
      expect(f.scene.getEchoState().phase).toBe("nexus");
      expect(f.navigation.selection).toBeNull();
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("executes consecutive in-range Flatland requests and returns the actual disk radius", async () => {
    const f = fixture();
    try {
      await f.start();
      expect(f.scene.selectGate("G02")).toBe("approach");
      await f.mount();
      const first = await f.adapter.handleExplicitRequest(
        "Set the Flatland slice height to 0.80 and tell me the radius.",
        f.adapter.contextKey(),
      );
      expect(first).toMatchObject({ tool: "set_parameter", result: {
        success: true, previousValue: .35, currentValue: .8,
        readouts: ["Live slice · h = 0.8", "Disk radius 0.6"],
      } });
      expect(f.adapter.getWorldState().parameters).toEqual([expect.objectContaining({ label: "Plane height h", value: .8 })]);
      const second = await f.adapter.handleExplicitRequest("Set height to 0.90.", f.adapter.contextKey());
      expect(second).toMatchObject({ tool: "set_parameter", result: { success: true, previousValue: .8, currentValue: .9 } });
      expect(f.adapter.getWorldState().readouts).toEqual(["Live slice · h = 0.9", "Disk radius 0.43589"]);
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("rejects stale speech, then lets the newest spoken destination supersede an in-flight transition", async () => {
    const f = fixture({ ...experimentLoaders, g05: async () => { throw new Error("loader failed"); } });
    try {
      const socket = await f.start();
      f.adapter.setTourEnabled(true);
      await socket.receive({ serverContent: { inputTranscription: { text: "Open G09.", finished: true } } });
      expect(f.scene.selectGate("G02")).toBe("approach");
      expect(await f.call(socket, "select_gate", { gate_id: "G09" })).toMatchObject({
        reason: "scene_changed", world: { destinationGate: { id: "G02" } },
      });
      // The newest authorized instruction cancels the older journey instead of
      // being silently rejected with transition_in_progress.
      expect(await f.call(socket, "select_gate", { gate_id: "G09" }, "Open G09.")).toMatchObject({
        result: { success: true, status: "started", gateId: "G09" },
        world: { destinationGate: { id: "G09" } },
      });
      expect(f.navigation.selection?.id).toBe("G09");
      expect(f.navigation.phase).toBe("approach");
      const signal = f.navigation.advance(2, true)!;
      expect(await f.call(socket, "return_to_nexus", {}, "Return to the Nexus.")).toMatchObject({
        result: { success: true, status: "interrupted", gateId: "G09" },
        world: { phase: "nexus", destinationGate: null },
      });
      expect(signal.aborted).toBe(true);
      expect(f.navigation.mount(signal)).toBe(false);
      await f.call(socket, "select_gate", { gate_id: "G05" }, "Open G05.");
      await f.mount();
      expect(await f.call(socket, "get_world_state", {}, "What happened?")).toMatchObject({
        result: { phase: "nexus", currentGate: null, lastNavigation: { status: "failed", gateId: "G05" },
          loadedGates: expect.arrayContaining([{ id: "G05", name: GATES[4].name, availability: "playable" }]) },
      });
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("chains an observation→Nexus instruction without a second authorization", async () => {
    const f = fixture(experimentLoaders, { hero: true });
    try {
      const socket = await f.start();
      expect(await f.call(socket, "return_to_nexus", {}, "Navigate directly to the Nexus.")).toMatchObject({
        result: { success: true, status: "started", destinationId: "nexus" },
      });
      expect(f.scene.getEchoState().phase).toBe("threshold");
      f.arriveNexus();
      f.adapter.syncNavigation();
      expect(f.scene.getEchoState().phase).toBe("nexus");
      expect(f.navigation.phase).toBe("nexus");
      expect(f.adapter.getWorldState()).toMatchObject({ lastEchoNavigation: { destinationId: "nexus" } });
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("chains an observation→gate instruction through the Nexus passage on one authorization", async () => {
    const f = fixture(experimentLoaders, { hero: true });
    try {
      const socket = await f.start();
      expect(await f.call(socket, "select_gate", { gate_id: "G05" }, "Take me to G05.")).toMatchObject({
        result: { success: true, status: "started", gateId: "G05" },
      });
      expect(f.scene.getEchoState().phase).toBe("threshold");
      f.arriveNexus();
      f.adapter.syncNavigation();
      expect(f.navigation.phase).toBe("approach");
      expect(f.navigation.selection?.id).toBe("G05");
      // The queued destination executes once; a second pump is a no-op.
      f.adapter.syncNavigation();
      expect(f.navigation.selection?.id).toBe("G05");
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("chains an observation→MANIFEST instruction through the Nexus passage", async () => {
    const f = fixture(experimentLoaders, { hero: true });
    try {
      const socket = await f.start();
      expect(await f.call(socket, "enter_manifest", {}, "Take me to the MANIFEST.")).toMatchObject({
        result: { success: true, status: "started", destinationId: "manifest" },
      });
      expect(f.scene.getEchoState().phase).toBe("threshold");
      f.arriveNexus();
      f.adapter.syncNavigation();
      expect(f.scene.getEchoState().phase).toBe("manifest");
      expect(f.navigation.phase).toBe("manifest");
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("enters MANIFEST directly from a gate interior", async () => {
    const f = fixture();
    try {
      const socket = await f.start();
      expect(f.scene.selectGate("G02")).toBe("approach");
      await f.mount();
      expect(f.scene.getEchoState().phase).toBe("interior");
      expect(await f.call(socket, "enter_manifest", {}, "Open the MANIFEST.")).toMatchObject({
        result: { success: true, status: "started", destinationId: "manifest" },
      });
      expect(f.scene.getEchoState().phase).toBe("manifest");
      expect(f.navigation.phase).toBe("manifest");
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("cancels a queued AI journey when the visitor takes manual control", async () => {
    const f = fixture(experimentLoaders, { hero: true });
    try {
      const socket = await f.start();
      await f.call(socket, "select_gate", { gate_id: "G05" }, "Take me to G05.");
      const authorizedBefore = f.adapter.contextKey();
      f.adapter.noteManualNavigation();
      // The pre-manual authorization can no longer act on the new scene.
      expect(f.adapter.authorizeTool("select_gate", authorizedBefore)).toBe("superseded_by_manual_navigation");
      f.arriveNexus();
      f.adapter.syncNavigation();
      expect(f.navigation.phase).toBe("nexus");
      expect(f.navigation.selection).toBeNull();
      f.adapter.syncNavigation();
      expect(f.navigation.phase).toBe("nexus");
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("follows only the newest of two rapid destinations", async () => {
    const f = fixture();
    try {
      const socket = await f.start();
      expect(await f.call(socket, "select_gate", { gate_id: "G02" }, "Take me to G02.")).toMatchObject({
        result: { success: true, status: "started", gateId: "G02" },
      });
      expect(await f.call(socket, "select_gate", { gate_id: "G05" }, "No, take me to G05.")).toMatchObject({
        result: { success: true, status: "started", gateId: "G05" },
        world: { destinationGate: { id: "G05" } },
      });
      expect(f.navigation.phase).toBe("approach");
      expect(f.navigation.selection?.id).toBe("G05");
      expect(f.adapter.getWorldState()).toMatchObject({ lastEchoNavigation: { status: "started", gateId: "G05" } });
      await f.mount();
      expect(f.scene.getEchoState()).toMatchObject({ phase: "interior", gateId: "G05" });
      expect(f.navigation.selection?.id).toBe("G05");
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });

  it("reports a missing loader independently of the registry entry", async () => {
    const { g07: _, ...loaders } = experimentLoaders;
    const f = fixture(loaders);
    try {
      const socket = await f.start();
      expect(await f.call(socket, "select_gate", { gate_id: "G07" }, "Take me to G07.")).toMatchObject({
        result: { success: false, reason: "no_loader" },
        world: { gates: expect.arrayContaining([{ id: "G07", name: GATES[6].name, availability: "unavailable" }]) },
      });
      expect(f.navigation.selection).toBeNull();
    } finally { f.voice.disconnect(); f.scene.returnToNexus(); }
  });
});
