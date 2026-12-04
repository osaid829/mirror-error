import { MANIFEST_KINDS } from "../manifest/spec/manifestSpec";
import { MANIFEST_ECHO_CAPABILITIES, type ManifestEchoBridge } from "../manifest/bridge/echoBridge";
import { GATES, type GateId } from "../nexus/registry";
import { WORLD_IDENTITIES } from "../immersion/identity";
import type { Selection } from "../nexus/navigation";
import type { HeroScene } from "../HeroScene";
import { parameterId, parameterValueError, resolveParameter, type Parameter } from "../experiments/instrument";

type ActiveExperiment = {
  gate: (typeof GATES)[number];
  activity?: { question: string; choices?: readonly string[]; answer?: number; explanation: string; equation: string; source: string };
  parameters: readonly Parameter[];
  instrument: { getSnapshot(): { values: readonly number[]; readouts: readonly string[] }; set(index: number, value: number): boolean };
};

export type EchoState = {
  phase: string;
  revision?: number;
  manifestReady?: boolean;
  manifestEntranceAvailable?: boolean;
  manifestProvider?: ReturnType<HeroScene["getEchoState"]>["manifestProvider"];
  objects?: readonly { id: string; label: string }[];
  gateId: GateId | null;
  destinationGateId?: GateId | null;
  loadedGateIds?: readonly GateId[];
  lastNavigation?: ReturnType<HeroScene["getEchoState"]>["lastNavigation"];
  previous: GateId | null;
  preceding: GateId | null;
  experiment: ActiveExperiment | null;
  anomaly: boolean;
};

export interface EchoScene extends Pick<HeroScene, "travelToGate" | "returnToNexus" | "stepDimension" | "transmigrate" | "moveInterior" | "lookInterior" | "revealAnomaly" | "pickAnomaly" | "cueInterior"> {
  getEchoState(): EchoState;
  setEchoParameter(key: string, value: number): { success: boolean; status?: string; error?: string; parameterId?: string; param?: string; value?: number; readouts?: readonly string[] };
  revealEquation(): boolean;
  reset?: HeroScene["reset"];
  enterNexus?: HeroScene["enterNexus"];
  enterManifest?: HeroScene["enterManifest"];
  invokeManifest?: HeroScene["invokeManifest"];
  aimInterior?: HeroScene["aimInterior"];
  getInteriorOrientation?: HeroScene["getInteriorOrientation"];
  focusEchoObject?(id: string): boolean;
  focusEchoGateway?(id: GateId): void;
}

export const ECHO_MANIFEST_TOOL_DEFINITIONS = Object.freeze(MANIFEST_ECHO_CAPABILITIES.map(tool => ({
  ...tool,
  name: `manifest_${tool.name}`,
})));
const MANIFEST_TOOL_NAMES = new Set(ECHO_MANIFEST_TOOL_DEFINITIONS.map(tool => tool.name));

export const ECHO_TOOL_DEFINITIONS = Object.freeze([
  { name: "get_world_state", description: "Read the live production registry, current environment, destination, last navigation result and visitor permissions. Call before interpreting or acting on the world.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "get_codex", description: "Read the production gate registry and equation identities.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "get_scientific_content", description: "Read the Scientific Codex entry for a production gate.", parameters: { type: "object", properties: { gate_id: { type: "string", enum: GATES.map(g => g.id) } }, required: ["gate_id"] } },
  { name: "get_all_equations", description: "Read the equations attached to all production gates.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "select_gate", description: "Use the exact requested gate. A direct visitor request is sufficient authorization. Starts travel immediately when requested or during an active guided tour. A started transition is not arrival.", parameters: { type: "object", properties: { gate_id: { type: "string", enum: GATES.map(g => g.id) } }, required: ["gate_id"] } },
  { name: "request_transmigration", description: "Start a history-aware transmigration when directly requested by the visitor.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "confirm_transmigration", description: "Commit a pending transmigration after the visitor confirms.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "cancel_transmigration", description: "Cancel a pending transmigration.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "return_to_nexus", description: "Use production recovery to return to the Nexus. A direct visitor request is sufficient authorization.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "step_dimension", description: "Travel to an adjacent playable gate. Use -1 for previous or 1 for next.", parameters: { type: "object", properties: { direction: { type: "integer", minimum: -1, maximum: 1 } }, required: ["direction"] } },
  { name: "return_to_hero", description: "Return to the opening hero environment. A direct visitor request is sufficient authorization.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "start_guided_tour", description: "Start the guided automatic tour when the visitor requests it.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "move_camera", description: "Move the camera in the active gate using a supported command.", parameters: { type: "object", properties: { command: { type: "string", enum: ["home", "forward", "back", "left", "right", "up", "down", "look-left", "look-right", "look-up", "look-down"] } }, required: ["command"] } },
  { name: "look_camera", description: "Adjust the active gate camera. For an absolute viewing direction in degrees, pass yaw and/or pitch: 0 faces the subject, yaw is clamped to ±30.9°, pitch to ±16.6°. For a relative nudge, pass horizontal/vertical in radians instead. The result reports the committed orientation.", parameters: { type: "object", properties: { horizontal: { type: "number" }, vertical: { type: "number" }, yaw: { type: "number" }, pitch: { type: "number" } }, required: [] } },
  { name: "get_destination_history", description: "Read the navigator's previous and preceding gate IDs.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "highlight_object", description: "Move ECHO beside an object listed in get_world_state.", parameters: { type: "object", properties: { object_id: { type: "string" } }, required: ["object_id"] } },
  { name: "predict", description: "Record the visitor's stated prediction using its zero-based choice index. Never choose for them.", parameters: { type: "object", properties: { choice: { type: "integer" } }, required: ["choice"] } },
  { name: "demonstrate", description: "Change one parameter using its id from get_world_state, show the computed result, and optionally reveal the equation. Use only at the specified current gate.", parameters: { type: "object", properties: { gate_id: { type: "string" }, param: { type: "string" }, value: { type: "number" }, reveal: { type: "boolean" } }, required: ["gate_id", "param", "value"] } },
  { name: "reveal_anomaly", description: "Request the production experiment's timed anomaly reveal.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "reveal_equation", description: "Reveal the active environment's equation in the production view.", parameters: { type: "object", properties: {}, required: [] } },
  { name: "set_parameter", description: "Set an active experiment parameter by its id from get_world_state, using the declared range and step.", parameters: { type: "object", properties: { param: { type: "string", maxLength: 80 }, value: { type: "number" } }, required: ["param", "value"] } },
]);

const ENTER_MANIFEST_TOOL = {
  name: "enter_manifest",
  description: "Travel through GENESIS to the MANIFEST mathematical laboratory when requested or during a guided tour. A direct visitor request is sufficient authorization. Arrival follows the completed transition.",
  parameters: { type: "object", properties: {}, required: [] },
};

function manifestProviderContext(state: EchoState) {
  const { providerMode = "offline-deterministic", serverHealth } = state.manifestProvider ?? {};
  const serverStatus = !serverHealth ? "unchecked" :
    !serverHealth.reachable ? "unreachable" :
    !serverHealth.supported ? "unsupported" :
    serverHealth.mode === "live-ai" ? (serverHealth.liveAI && serverHealth.aiConfigured ? "live_configured" : "ai-unconfigured") :
    serverHealth.mode;
  return { selectedMode: providerMode, serverStatus };
}

const WORLD_READ_TOOLS = new Set(["get_world_state", "get_codex", "get_scientific_content", "get_all_equations", "get_destination_history"]);

const VIEW_COMMANDS = new Set(["home", "forward", "back", "left", "right", "up", "down", "look-left", "look-right", "look-up", "look-down"]);
const GATE_NUMBER_WORDS: Readonly<Record<string, number>> = Object.freeze({
  one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4,
  five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8,
  nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11,
});
const PARAMETER_FILLER_WORDS = new Set(["a", "an", "the", "parameter", "value", "flatland", "slice", "plane"]);

const NUMBER_WORDS: Readonly<Record<string, number>> = Object.freeze({
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
});
const DIGIT_WORDS: Readonly<Record<string, number>> = Object.freeze({
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
});

/** Numeric values a visitor actually said, used to catch provider misreads. */
function spokenNumbers(text: string): number[] {
  const values: number[] = [];
  const pattern = /(?:negative\s+)?(\d+(?:\.\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)(?:\s+point\s+(zero|one|two|three|four|five|six|seven|eight|nine))?/gi;
  for (const match of text.matchAll(pattern)) {
    const negative = /^negative/i.test(match[0]);
    const base = NUMBER_WORDS[match[1].toLowerCase()] ?? Number(match[1]);
    const fraction = match[2] ? DIGIT_WORDS[match[2].toLowerCase()] : null;
    if (!Number.isFinite(base)) continue;
    const value = fraction === null ? base : Number(`${base}.${fraction}`);
    values.push(negative ? -value : value);
  }
  return values;
}

function trimRequestedReadback(text: string) {
  return text.replace(/\s+and\s+(?:tell|show|read|report)\s+me\b.*$/i, "").trim();
}

function parameterWords(value: string) {
  return value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function resolveSpokenParameter(gateId: string, parameters: readonly Parameter[], requested: string) {
  const exact = resolveParameter(gateId, parameters, requested);
  if (exact) return exact;
  const words = parameterWords(requested).filter(word => !PARAMETER_FILLER_WORDS.has(word));
  if (!words.length) return;
  const matches = parameters.flatMap((parameter, index) => {
    const declared = new Set([
      ...parameterWords(parameter.label),
      ...(parameter.id ? parameterWords(parameter.id.replaceAll("-", " ")) : []),
    ]);
    const score = words.filter(word => declared.has(word)).length;
    return score ? [{ parameter, index, id: parameterId(gateId, parameter, index), score }] : [];
  }).sort((a, b) => b.score - a.score);
  if (!matches.length || (matches[1] && matches[0].score === matches[1].score)) return;
  const { parameter, index, id } = matches[0];
  return { parameter, index, id };
}

type RouteResult = { success: boolean; status: string; destinationId?: "manifest" | "nexus"; gateId?: GateId | null; reason?: string; error?: string };
export type NavigationReceipt = RouteResult & { id: number; destination: string };
type PendingIntent = { kind: "gate"; gateId: GateId } | { kind: "manifest" };

export class EchoAdapter {
  private pendingTransmigration = false;
  private pendingTransmigrationState: string | null = null;
  private transmigrationConsent = false;
  private transmigrationExpiry = 0;
  private transmigrationId = 0;
  private routeOffer: { id: number; label: string; destinationId?: "manifest"; expires: number; state: string; run: () => RouteResult } | null = null;
  private pendingIntent: PendingIntent | null = null;
  private manualEpoch = 0;
  private lastUtterance: { text: string; at: number } | null = null;
  private sequence = 0;
  private navigationReceipt: NavigationReceipt | null = null;
  private tracking: { receipt: NavigationReceipt; start: EchoState["lastNavigation"] } | null = null;
  private onReceipt: ((receipt: NavigationReceipt) => void) | null = null;
  private tourEnabled = false;
  onStartTour: (() => void) | null = null;
  private visited = new Set<GateId>();
  private completed = new Set<GateId>();
  private prediction: { state: string; choice: number } | null = null;
  private manipulated: string | null = null;
  private observerName: string | null = null;
  private observerMicrophoneConsent = false;
  private explorationMode: "guided" | "independent";

  constructor(private readonly scene: EchoScene, mode: "guided" | "independent" = "guided") {
    this.explorationMode = mode;
  }

  getToolDefinitions() {
    return [
      ...ECHO_TOOL_DEFINITIONS,
      ...(this.scene.enterManifest ? [ENTER_MANIFEST_TOOL] : []),
      ...(this.scene.invokeManifest ? ECHO_MANIFEST_TOOL_DEFINITIONS : []),
    ];
  }

  setTourEnabled(enabled: boolean) {
    this.tourEnabled = enabled;
    this.clearOffers();
  }

  contextKey() {
    const { revision, phase, gateId, destinationGateId } = this.scene.getEchoState();
    return `${revision}:${phase}:${gateId}:${destinationGateId}:${this.manualEpoch}`;
  }

  /**
   * A visitor's own navigation supersedes anything ECHO had in flight. Bumping
   * the epoch invalidates every authorization captured before the manual act.
   */
  noteManualNavigation() {
    this.manualEpoch++;
    this.pendingIntent = null;
    this.tracking = null;
    this.clearOffers();
  }

  setVisitorUtterance(text: string) {
    if (typeof text === "string" && text.trim()) this.lastUtterance = { text, at: Date.now() };
  }

  /** The provider's requested value contradicts what the visitor just said. */
  private spokenValueConflict(value: number) {
    const utterance = this.lastUtterance;
    if (!utterance || Date.now() - utterance.at > 8000) return null;
    if (!/\b(?:set|change|adjust|make|increase|decrease|raise|lower)\b/i.test(utterance.text)) return null;
    const spoken = [...new Set(spokenNumbers(utterance.text))];
    if (spoken.length !== 1) return null;
    return Math.abs(spoken[0] - value) > 1e-6 ? spoken[0] : null;
  }

  private isHero(state: EchoState) {
    return state.phase === "observation" || state.phase === "threshold" || state.phase === "breach" ||
      state.phase === "returning" || (state.phase === "approach" && !state.destinationGateId);
  }

  private inGateTransit(state: EchoState) {
    return (state.phase === "approach" || state.phase === "loading") && Boolean(state.destinationGateId);
  }

  authorizeTool(name: string, visitorContext: string | null): true | string {
    if (MANIFEST_TOOL_NAMES.has(name)) {
      const state = this.scene.getEchoState();
      if (state.phase !== "manifest") return "outside_manifest";
      if (!state.manifestReady) return "manifest_loading";
    }
    if (WORLD_READ_TOOLS.has(name)) return true;
    if (visitorContext === null) return "visitor_turn_required";
    if (visitorContext === this.contextKey()) return true;
    const [vRev, vPhase, vGate, , vEpoch] = visitorContext.split(":");
    const [cRev, cPhase, cGate, cDest, cEpoch] = this.contextKey().split(":");
    if (vEpoch !== cEpoch) return "superseded_by_manual_navigation";
    if (vRev !== cRev) return "scene_changed";
    const actionTools = new Set(["select_gate", "enter_manifest", "return_to_nexus", "step_dimension", "request_transmigration", "confirm_transmigration", "cancel_transmigration", "move_camera", "look_camera", "set_parameter", "reveal_equation", "reveal_anomaly", "highlight_object", "predict", "demonstrate", "return_to_hero", "start_guided_tour"]);
    if (actionTools.has(name)) {
      if (vPhase === cPhase && vGate === cGate) return true;
      if (name === "select_gate" && vPhase === "nexus" && (cPhase === "approach" || cPhase === "loading")) return true;
      if (vPhase === "approach" && cPhase === "loading" && vGate === cGate) return true;
      if (vPhase === "interior" && cPhase === "approach" && vGate === cDest) return true;
      if (name === "enter_manifest" && vPhase === "nexus" && cPhase === "nexus") return true;
      if (name === "return_to_nexus" && (cPhase === "approach" || cPhase === "loading" || cPhase === "interior" || cPhase === "manifest")) return true;
    }
    return "scene_changed";
  }

  get hasTransmigrationOffer() {
    return this.pendingTransmigration && this.transmigrationExpiry > Date.now() && this.pendingTransmigrationState === this.contextKey();
  }

  get offeredRoute() {
    return this.currentRoute ? this.routeOffer?.label ?? null : null;
  }

  get offeredRouteId() { return this.currentRoute ? this.routeOffer?.id ?? null : null; }
  get offerDeadline() { return this.routeOffer?.expires ?? (this.pendingTransmigration ? this.transmigrationExpiry : null); }

  private get currentRoute() {
    return this.routeOffer && this.routeOffer.expires > Date.now() && this.routeOffer.state === this.contextKey();
  }

  subscribeNavigation(listener: (receipt: NavigationReceipt) => void) {
    this.onReceipt = listener;
    return () => { if (this.onReceipt === listener) this.onReceipt = null; };
  }

  private publish(receipt: NavigationReceipt) {
    this.navigationReceipt = receipt;
    if (receipt.status === "started") this.tracking = { receipt, start: this.scene.getEchoState().lastNavigation };
    this.onReceipt?.(receipt);
    return receipt;
  }

  syncNavigation() {
    this.pumpPending();
    if (this.routeOffer && !this.currentRoute) {
      const { id, expires, label, destinationId } = this.routeOffer;
      const status = expires <= Date.now() ? "expired" : "cancelled";
      this.routeOffer = null;
      this.publish({ id, destination: label, destinationId, status, success: false, reason: status === "expired" ? "offer_expired" : "scene_changed" });
    }
    if (this.pendingTransmigration && !this.hasTransmigrationOffer) {
      const status = this.transmigrationExpiry <= Date.now() ? "expired" : "cancelled";
      this.finishTransmigration(status, false);
    }
    const navigation = this.scene.getEchoState().lastNavigation;
    const tracked = this.tracking;
    if (!tracked || !navigation || navigation === tracked.start || navigation.status === "started") return;
    if (tracked.receipt.destinationId !== navigation.destinationId) return;
    if (tracked.receipt.gateId && navigation.gateId !== tracked.receipt.gateId) return;
    this.tracking = null;
    this.publish({ ...tracked.receipt, ...navigation, success: navigation.status === "arrived" || navigation.status === "returned" });
  }

  /**
   * Observation→Nexus→destination is one instruction. Once the Nexus is live,
   * the queued destination is executed without a second authorization request.
   */
  private pumpPending() {
    const intent = this.pendingIntent;
    if (!intent) return;
    const state = this.scene.getEchoState();
    if (state.phase !== "nexus") return;
    this.pendingIntent = null;
    if (intent.kind === "gate") this.startGateTravel(intent.gateId);
    else this.startManifest();
  }

  private failTracked(result: RouteResult) {
    const receipt = this.tracking?.receipt;
    this.tracking = null;
    return this.publish({
      id: receipt?.id ?? ++this.sequence,
      destination: receipt?.destination ?? "Route",
      destinationId: receipt?.destinationId,
      ...result,
    });
  }

  private startGateTravel(gateId: GateId) {
    const gate = GATES.find(item => item.id === gateId && item.availability === "playable");
    if (!gate) return this.failTracked({ success: false, status: "rejected", reason: "unknown_or_unplayable_gate", error: "No playable gate matches that ID." });
    const blocked = this.travelBlock(this.scene.getEchoState(), gate.id);
    if (blocked) return this.failTracked(blocked);
    const result = this.travelResult(this.scene.travelToGate(gate.id), gate.id);
    if (!result.success) return this.failTracked(result);
    return result;
  }

  private startManifest() {
    const blocked = this.manifestEntryBlock(this.scene.getEchoState());
    if (blocked) return this.failTracked(blocked);
    const started = this.scene.enterManifest?.();
    if (!started) return this.failTracked({ success: false, status: "rejected", destinationId: "manifest", reason: "navigator_busy", error: "The navigator could not start GENESIS." });
    return { success: true, status: "started", destinationId: "manifest" as const };
  }

  private requestGateTravel(gateId: string) {
    const gate = GATES.find(item => item.id === gateId && item.availability === "playable");
    if (!gate) return this.publish({
      id: ++this.sequence, destination: "Requested gate", success: false, status: "rejected",
      reason: "unknown_or_unplayable_gate", error: "No playable gate matches that ID.",
    });
    const state = this.scene.getEchoState();
    if (this.isHero(state)) {
      if (!this.scene.enterNexus || !this.scene.enterNexus()) return this.publish({
        id: ++this.sequence, destination: gate.name, success: false, status: "rejected",
        reason: "nexus_unavailable", error: "The Nexus passage could not start.", gateId: gate.id,
      });
      const receipt = this.publish({ id: ++this.sequence, destination: gate.name, status: "started", success: true, gateId: gate.id });
      this.pendingIntent = { kind: "gate", gateId: gate.id };
      return receipt;
    }
    this.pendingIntent = null;
    if (this.inGateTransit(state)) {
      if (state.destinationGateId === gate.id) {
        return this.publish({ id: ++this.sequence, destination: gate.name, status: "started", success: true, gateId: gate.id });
      }
      this.scene.returnToNexus();
    } else if (state.phase === "manifest") {
      this.scene.returnToNexus();
    }
    const ready = this.scene.getEchoState();
    if (ready.phase !== "nexus" && ready.phase !== "interior") {
      return this.publish({
        id: ++this.sequence, destination: gate.name, success: false, status: "rejected",
        reason: "navigation_unavailable", error: "Gate travel cannot start from the current environment.", gateId: gate.id,
      });
    }
    const blocked = this.travelBlock(ready, gate.id);
    return this.publish({ id: ++this.sequence, destination: gate.name, ...(blocked ?? this.travelResult(this.scene.travelToGate(gate.id), gate.id)) });
  }

  private requestNexusEntry() {
    const state = this.scene.getEchoState();
    if (this.isHero(state)) {
      if (!this.scene.enterNexus) return this.publish({
        id: ++this.sequence, destination: "Nexus", success: false, status: "rejected",
        reason: "nexus_unavailable", error: "The Nexus passage is unavailable in this installation.",
      });
      const receipt = this.publish({ id: ++this.sequence, destination: "Nexus", status: "started", success: true, destinationId: "nexus" });
      if (!this.scene.enterNexus()) return this.failTracked({ success: false, status: "rejected", reason: "nexus_unavailable", error: "The Nexus passage could not start." });
      return receipt;
    }
    return this.offerRoute("Nexus", () => this.returnToNexus(), undefined, true);
  }

  private offerRoute(label: string, run: () => RouteResult, gateId?: GateId, recovery = false, destinationId?: "manifest") {
    this.syncNavigation();
    const id = ++this.sequence;
    const state = this.scene.getEchoState();
    const blocked = destinationId === "manifest" ? this.manifestEntryBlock(state) : this.travelBlock(state, gateId, recovery);
    if (blocked) return this.publish({ id, destination: label, ...blocked });
    return this.publish({ id, destination: label, ...run() });
  }

  resolveRoute(approved: boolean, expectedId = this.routeOffer?.id) {
    this.syncNavigation();
    const route = this.routeOffer;
    if (!route || route.id !== expectedId) return { success: false, status: "rejected", reason: "no_current_offer", error: "There is no current route offer to confirm." };
    this.routeOffer = null;
    const result = approved ? route.run() : { success: true, status: "declined" };
    return this.publish({ id: route.id, destination: route.label, destinationId: route.destinationId, ...result });
  }

  clearOffers() {
    const route = this.routeOffer;
    this.routeOffer = null;
    if (route) this.publish({ id: route.id, destination: route.label, destinationId: route.destinationId, success: false, status: "cancelled" });
    if (this.pendingTransmigration) this.finishTransmigration("cancelled", false);
  }

  recordVisit(gateId: GateId) { this.visited.add(gateId); }
  recordCompletion() {
    const { gateId, phase } = this.scene.getEchoState();
    if (gateId && phase === "interior") this.completed.add(gateId);
  }

  private manifestEntryBlock(state: EchoState): RouteResult | null {
    const reject = (reason: string, error: string): RouteResult => ({
      success: false, status: "rejected", destinationId: "manifest", reason, error,
    });
    if (!this.scene.enterManifest) return reject("unavailable", "This installation has no MANIFEST entrance.");
    if (state.phase === "manifest") {
      return state.manifestReady
        ? reject("already_here", "You are already inside MANIFEST.")
        : reject("transition_in_progress", "GENESIS is already in progress.");
    }
    if (state.phase === "approach" || state.phase === "loading") {
      return reject("transition_in_progress", "Finish or cancel the current passage first.");
    }
    if (state.phase !== "nexus") return reject("requires_nexus", "The MANIFEST entrance is in the Nexus.");
    if (!state.manifestEntranceAvailable) return reject("entrance_unavailable", "The MANIFEST entrance is currently unavailable.");
    return null;
  }

  private requestManifestTravel() {
    const state = this.scene.getEchoState();
    if (this.isHero(state)) {
      if (!this.scene.enterNexus || !this.scene.enterManifest) return this.publish({
        id: ++this.sequence, destination: "MANIFEST", success: false, status: "rejected", destinationId: "manifest",
        reason: "requires_nexus", error: "The MANIFEST entrance is in the Nexus, and the Nexus passage is unavailable.",
      });
      if (!this.scene.enterNexus()) return this.publish({
        id: ++this.sequence, destination: "MANIFEST", success: false, status: "rejected", destinationId: "manifest",
        reason: "nexus_unavailable", error: "The Nexus passage could not start.",
      });
      const receipt = this.publish({ id: ++this.sequence, destination: "MANIFEST", status: "started", success: true, destinationId: "manifest" });
      this.pendingIntent = { kind: "manifest" };
      return receipt;
    }
    if (this.inGateTransit(state)) this.returnToNexus();
    else if (state.phase === "interior") this.returnToNexus();
    return this.offerRoute("MANIFEST", () => {
      const blocked = this.manifestEntryBlock(this.scene.getEchoState());
      if (blocked) return blocked;
      return this.scene.enterManifest?.()
        ? { success: true, status: "started", destinationId: "manifest" }
        : { success: false, status: "rejected", destinationId: "manifest", reason: "navigator_busy", error: "The navigator could not start GENESIS." };
    }, undefined, false, "manifest");
  }

  private travelBlock(state: EchoState, gateId?: GateId, recovery = false) {
    const reject = (reason: string, error: string) => ({ success: false, status: "rejected", reason, error, gateId });
    if (gateId && state.loadedGateIds && !state.loadedGateIds.includes(gateId)) return reject("no_loader", "The current build has no playable loader for this gate.");
    if (state.phase === "manifest") {
      return recovery ? null : reject("manifest_active", "Return to the Nexus from MANIFEST before requesting gate travel.");
    }
    if (state.phase === "approach" || state.phase === "loading") {
      return recovery ? null : reject("transition_in_progress", "A transition is already in progress.");
    }
    if (state.phase !== "nexus" && state.phase !== "interior") return reject("outside_nexus", "Enter the Nexus before requesting gate travel.");
    if (gateId && state.phase === "interior" && state.gateId === gateId) return reject("already_here", "You are already in that gate.");
    return null;
  }

  private travelResult(result: Selection, gateId?: GateId) {
    if (result === "approach") {
      return { success: true, status: "started", result, gateId: gateId ?? this.scene.getEchoState().destinationGateId ?? null };
    }
    return { success: false, status: "rejected", result, gateId,
      reason: result === "busy" ? "navigator_busy" : "route_rejected",
      error: result === "busy" ? "The navigator is busy." : "The navigator rejected this route." };
  }

  getOperationalContext() {
    const state = this.scene.getEchoState();
    const describeGate = (id: GateId | null | undefined) => {
      const gate = GATES.find(item => item.id === id);
      return gate ? { id: gate.id, name: gate.name } : null;
    };
    const gates = GATES.map(({ id, name, availability }) => ({
      id, name, availability: availability === "playable" && state.loadedGateIds && !state.loadedGateIds.includes(id) ? "unavailable" : availability,
    }));
    const canTravel = state.phase === "nexus" || state.phase === "interior";
    const interior = state.phase === "interior";
    const hero = this.isHero(state);
    const manifestBlock = this.manifestEntryBlock(state);
    return {
      phase: state.phase,
      currentGate: describeGate(state.gateId),
      destinationGate: describeGate(state.destinationGateId),
      lastNavigation: state.lastNavigation ?? null,
      lastEchoNavigation: this.navigationReceipt,
      manifest: this.scene.enterManifest ? {
        location: "Nexus, beyond the Sea of Doors",
        purpose: "Create, inspect and experiment with validated mathematical geometry",
        families: MANIFEST_KINDS,
        transition: "GENESIS",
        state: state.phase === "manifest" ? (state.manifestReady ? "arrived" : "transition_in_progress") :
          this.currentRoute && this.routeOffer?.destinationId === "manifest" ? "proposed" : "outside",
        entryBlockedReason: hero ? null : manifestBlock?.reason ?? null,
        provider: manifestProviderContext(state),
      } : null,
      explorationMode: this.explorationMode,
      tourActive: this.tourEnabled,
      gates,
      actions: {
        selectGate: canTravel || hero ? "direct_with_visitor_request" : "blocked",
        enterManifest: hero || !manifestBlock ? "direct_with_visitor_request" : "blocked",
        manifestCapabilities: state.phase === "manifest" && state.manifestReady ? [...MANIFEST_TOOL_NAMES] : [],
        returnToNexus: state.phase !== "nexus",
        stepPrevious: interior,
        stepNext: interior && state.gateId !== "G11",
        transmigrate: canTravel ? "direct_with_visitor_request" : "blocked",
        setParameter: interior && Boolean(state.experiment?.parameters.length),
        highlightObject: interior && Boolean(state.objects?.length),
        revealEquation: interior && state.gateId !== null,
      },
      pendingTransmigration: this.hasTransmigrationOffer,
      offeredRoute: this.offeredRoute,
    };
  }

  getWorldState() {
    const state = this.scene.getEchoState();
    const instrument = state.experiment?.instrument.getSnapshot();
    const gate = state.gateId ? GATES.find(item => item.id === state.gateId) ?? null : null;
    const operational = this.getOperationalContext();
    return { ...operational, currentGate: gate ? { id: gate.id, name: gate.name, classification: gate.classification, concept: gate.concept, availability: gate.availability, equation: WORLD_IDENTITIES[gate.id].equation } : null,
      previousGateId: state.previous, precedingGateId: state.preceding, observerName: this.observerName, anomalyActive: state.anomaly,
      microphoneConsent: this.observerMicrophoneConsent,
      objects: state.objects ?? [], readouts: instrument?.readouts ?? [],
      visited: [...this.visited], completed: [...this.completed],
      challenge: state.experiment?.activity ? { question: state.experiment.activity.question, choices: state.experiment.activity.choices } : null,
      parameters: state.experiment ? state.experiment.parameters.map((parameter, index) => ({
        id: parameterId(state.experiment!.gate.id, parameter, index), label: parameter.label,
        range: "options" in parameter ? parameter.options : { min: parameter.min, max: parameter.max, step: parameter.step }, value: instrument?.values[index],
      })) : [],
      experiment: state.experiment ? { gate: state.experiment.gate, instrument: state.experiment.instrument, parameters: state.experiment.parameters, activity: state.experiment.activity } : null,
      loadedGates: operational.gates.filter(item => item.availability === "playable") };
  }

  getCodex() {
    const { gates } = this.getOperationalContext();
    return GATES.map((gate, index) => ({ ...gate, availability: gates[index].availability, equation: WORLD_IDENTITIES[gate.id].equation }));
  }
  getScientificContent(gateId: string) {
    const gate = GATES.find(item => item.id === gateId);
    if (!gate) return { success: false, error: "unknown gate" };
    const active = this.scene.getEchoState().experiment;
    const availability = this.getOperationalContext().gates.find(item => item.id === gate.id)?.availability ?? gate.availability;
    return { gate: { ...gate, availability }, equation: WORLD_IDENTITIES[gate.id].equation, contentType: gate.classification === "Mathematics" ? "mathematical-construction" : gate.classification === "Established physics" ? "established-physics" : "theoretical-model",
      approvedCodex: active?.gate.id === gate.id ? active.activity ?? null : null };
  }
  getAllEquations() { return GATES.map(gate => ({ id: gate.id, name: gate.name, equation: WORLD_IDENTITIES[gate.id].equation, classification: gate.classification })); }
  getDestinationHistory() { const s = this.scene.getEchoState(); return { previous: s.previous, preceding: s.preceding }; }

  selectGate(gateId: string) {
    const gate = GATES.find(item => item.id === gateId && item.availability === "playable");
    if (!gate) return { success: false, status: "rejected", reason: "unknown_or_unplayable_gate", error: "No playable gate matches that ID." };
    const blocked = this.travelBlock(this.scene.getEchoState(), gate.id);
    if (blocked) return blocked;
    if (this.pendingTransmigration) this.finishTransmigration("cancelled", false);
    return this.travelResult(this.scene.travelToGate(gate.id), gate.id);
  }
  requestTransmigration() {
    const phase = this.scene.getEchoState().phase;
    if (phase !== "nexus" && phase !== "interior") return { success: false, error: "scene is not ready for travel" };
    if (this.transmigrationExpiry <= Date.now() || this.pendingTransmigrationState !== this.contextKey()) this.cancelTransmigration();
    if (this.offeredRoute || this.hasTransmigrationOffer) return { success: false, error: "transmigration already pending" };
    this.pendingTransmigrationState = this.contextKey();
    this.transmigrationExpiry = Date.now() + 30000;
    this.pendingTransmigration = true;
    this.transmigrationConsent = false;
    this.transmigrationId = ++this.sequence;
    return { ...this.publish({ id: this.transmigrationId, destination: "Transmigration", status: "awaiting_confirmation", success: true }), requiresConfirmation: true };
  }
  grantTransmigrationConsent() { if (!this.pendingTransmigration) return { success: false, error: "no pending transmigration" }; if (this.transmigrationExpiry <= Date.now() || this.pendingTransmigrationState !== this.contextKey()) { this.cancelTransmigration(); return { success: false, error: "stale transmigration request" }; } this.transmigrationConsent = true; return { success: true, consentGranted: true }; }
  confirmTransmigration() {
    if (!this.pendingTransmigration) return { success: false, error: "no pending transmigration" };
    if (!this.transmigrationConsent) return { success: false, error: "visitor confirmation required" };
    if (!this.hasTransmigrationOffer) {
      this.syncNavigation();
      return { success: false, error: "stale transmigration request" };
    }
    this.cancelTransmigration();
    const result = this.travelResult(this.scene.transmigrate());
    return this.publish({ id: this.transmigrationId, destination: "Transmigration", ...result });
  }
  private finishTransmigration(status: string, success: boolean) {
    this.cancelTransmigration();
    return this.publish({ id: this.transmigrationId, destination: "Transmigration", status, success });
  }
  declineTransmigration() {
    if (this.hasTransmigrationOffer) this.finishTransmigration("declined", true);
    else this.syncNavigation();
  }
  cancelTransmigration() { const cancelled = this.pendingTransmigration; this.pendingTransmigration = false; this.pendingTransmigrationState = null; this.transmigrationConsent = false; return { success: true, cancelled }; }
  returnToNexus() {
    const state = this.scene.getEchoState();
    const blocked = this.travelBlock(state, undefined, true);
    if (blocked) return blocked;
    this.clearOffers();
    if (state.phase === "nexus") return { success: true, status: "already_at_nexus" };
    this.scene.returnToNexus();
    const after = this.scene.getEchoState();
    if (state.phase === "manifest" && !state.manifestReady) this.syncNavigation();
    if (after.phase !== "nexus") return { success: false, status: "rejected", reason: "recovery_incomplete", error: "The navigator has not returned to the Nexus." };
    if (state.phase === "manifest") return { success: true, status: "returned" };
    return { success: true, status: after.lastNavigation?.status ?? "returned", gateId: after.lastNavigation?.gateId ?? null, reason: after.lastNavigation?.reason };
  }
  stepDimension(direction: unknown) { if (direction !== -1 && direction !== 1) return { success: false, status: "rejected", error: "direction must be -1 or 1" }; const state = this.scene.getEchoState(); if (state.gateId === "G11" && direction === 1) return { success: false, status: "rejected", reason: "end_of_sequence", error: "G11 is the last gate in sequence. Named gate travel and Nexus recovery are still available." }; return this.travelResult(this.scene.stepDimension(direction)); }
  setObserverContext(name: unknown, microphoneConsent: unknown = false) {
    if (name !== undefined && (typeof name !== "string" || name.length > 80)) return { success: false, error: "observer name is invalid" };
    this.observerName = typeof name === "string" && name.trim() ? name.trim() : null;
    this.observerMicrophoneConsent = microphoneConsent === true;
    return { success: true, observerName: this.observerName, microphoneConsent: this.observerMicrophoneConsent };
  }
  setExplorationMode(mode: unknown) { if (mode !== "guided" && mode !== "independent") return { success: false, error: "unsupported exploration mode" }; this.explorationMode = mode; return { success: true, mode }; }
  moveInterior(command: unknown) { if (typeof command !== "string" || !VIEW_COMMANDS.has(command)) return { success: false, error: "unsupported movement" }; if (this.scene.getEchoState().phase !== "interior") return { success: false, error: "no active interior" }; this.scene.moveInterior(command as Parameters<EchoScene["moveInterior"]>[0]); return { success: true, command }; }
  lookInterior(horizontal: unknown, vertical: unknown) { if (typeof horizontal !== "number" || typeof vertical !== "number" || !Number.isFinite(horizontal) || !Number.isFinite(vertical) || horizontal < -0.54 || horizontal > 0.54 || vertical < -0.29 || vertical > 0.29) return { success: false, error: "look out of range" }; if (this.scene.getEchoState().phase !== "interior") return { success: false, error: "no active interior" }; this.scene.lookInterior(horizontal, vertical); const committed = this.scene.getInteriorOrientation?.(); return { success: true, mode: "relative", horizontal, vertical, ...(committed ? { yawDegrees: committed.yawDegrees, pitchDegrees: committed.pitchDegrees } : {}) }; }
  aimInterior(yawDegrees: unknown, pitchDegrees: unknown) {
    if (this.scene.getEchoState().phase !== "interior") return { success: false, error: "no active interior" };
    if (!this.scene.aimInterior) return { success: false, error: "absolute camera control is unavailable" };
    const yaw = typeof yawDegrees === "number" && Number.isFinite(yawDegrees) ? yawDegrees : null;
    const pitch = typeof pitchDegrees === "number" && Number.isFinite(pitchDegrees) ? pitchDegrees : null;
    if (yaw === null && pitch === null) return { success: false, error: "provide yaw and/or pitch in degrees" };
    const current = this.scene.getInteriorOrientation?.() ?? { yawDegrees: 0, pitchDegrees: 0 };
    const targetYaw = yaw ?? current.yawDegrees;
    const targetPitch = pitch ?? current.pitchDegrees;
    const yawLimit = 0.54 * 180 / Math.PI;
    const pitchLimit = 0.29 * 180 / Math.PI;
    if (Math.abs(targetYaw) > yawLimit + 1e-9) return { success: false, status: "rejected", reason: "yaw_out_of_range", error: `Yaw is limited to ±${yawLimit.toFixed(1)} degrees; ${targetYaw} is outside the camera's physical range.`, yawLimitDegrees: Number(yawLimit.toFixed(1)) };
    if (Math.abs(targetPitch) > pitchLimit + 1e-9) return { success: false, status: "rejected", reason: "pitch_out_of_range", error: `Pitch is limited to ±${pitchLimit.toFixed(1)} degrees; ${targetPitch} is outside the camera's physical range.`, pitchLimitDegrees: Number(pitchLimit.toFixed(1)) };
    this.scene.aimInterior(targetYaw * Math.PI / 180, targetPitch * Math.PI / 180);
    const committed = this.scene.getInteriorOrientation?.();
    return { success: true, mode: "absolute", yawDegrees: committed?.yawDegrees ?? Number(targetYaw.toFixed(2)), pitchDegrees: committed?.pitchDegrees ?? Number(targetPitch.toFixed(2)) };
  }
  revealAnomaly() { if (this.scene.getEchoState().phase !== "interior") return { success: false, error: "no active interior" }; this.scene.revealAnomaly(); return { success: true }; }
  revealEquation() { const state = this.scene.getEchoState(); if (!state.gateId || state.phase !== "interior") return { success: false, error: "no active equation" }; const success = this.scene.revealEquation();
    const prediction = this.prediction?.state === this.contextKey() ? this.prediction.choice : null;
    const completed = success && prediction !== null && this.manipulated === this.contextKey();
    if (completed) this.recordCompletion();
    return { success, equation: WORLD_IDENTITIES[state.gateId].equation, completed,
      predictionMatched: prediction === null ? undefined : prediction === state.experiment?.activity?.answer }; }
  setParameter(param: unknown, value: unknown) {
    const experiment = this.scene.getEchoState().experiment;
    if (!experiment || typeof param !== "string" || !param.trim() || param.length > 80 || typeof value !== "number" || !Number.isFinite(value)) return { success: false, error: "invalid parameter command" };
    const conflict = this.spokenValueConflict(value);
    if (conflict !== null) return {
      success: false, status: "rejected", reason: "value_conflict",
      error: `The visitor said ${conflict}, but the requested value was ${value}. Nothing was changed; ask them to repeat the value.`,
    };
    const resolved = resolveParameter(experiment.gate.id, experiment.parameters, param);
    if (!resolved) return { success: false, error: "parameter is not declared by the active experiment" };
    const error = parameterValueError(resolved.parameter, value);
    if (error) return { success: false, error };
    const result = this.scene.setEchoParameter(resolved.parameter.id ? resolved.id : resolved.parameter.label, value);
    if (result.success && result.status !== "already_set") this.manipulated = this.contextKey();
    return result;
  }

  private async handleManifestSetting(words: string, visitorContext: string) {
    const firstCommand = trimRequestedReadback(words.split(/[.!?]\s/, 1)[0]);
    const match = /^(?:please )?set (?:the )?(.+?) to ([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?: ([^ ]+))?$/.exec(firstCommand);
    if (!match || !this.scene.getEchoState().manifestReady) return;
    const { parameters } = await this.invoke("manifest_list_parameters") as ReturnType<ManifestEchoBridge["listParameters"]>;
    if (visitorContext !== this.contextKey()) return;
    const matching = parameters?.filter(parameter => parameter.id.toLowerCase() === match[1] ||
      parameter.label.normalize("NFKC").toLowerCase() === match[1]);
    if (matching?.length !== 1) return;
    const parameter = matching[0];
    const unit = /^met(?:er|re)s?$/.test(match[3] ?? "") ? "m" : match[3];
    if (unit && unit !== parameter.unit?.normalize("NFKC").toLowerCase()) {
      return { tool: "manifest_set_parameter", result: {
        success: false, error: "The requested unit does not match this parameter.", parameter,
      } };
    }
    const value = Number(match[2]);
    if (!Number.isFinite(value)) return;
    const result = await this.invoke("manifest_set_parameter", { id: parameter.id, value });
    if (visitorContext !== this.contextKey()) return;
    return { tool: "manifest_set_parameter", result: { ...(result as object), parameter } };
  }

  async handleExplicitRequest(text: string, visitorContext: string) {
    if (visitorContext !== this.contextKey()) return;
    const words = trimRequestedReadback(text.trim().normalize("NFKC").toLowerCase().replace(/[.!?]+$/, ""));
    const destination = /^(?:(?:can|could|would|will) you )?(?:please )?(?:take me (?:back )?to|bring me (?:back )?to|go (?:back )?to|get me to|get to|travel (?:back )?to|navigate (?:directly )?to|head (?:back )?to|return to|open|enter|show me) (.+?)(?: please)?$/.exec(words)?.[1];
    if (destination) {
      const query = destination.replace(/^the /, "");
      if (/^manifest(?: lab(?:oratory)?)?$/.test(query)) {
        return { tool: "enter_manifest", result: this.requestManifestTravel() };
      }
      if (/^(?:nexus|hub|central hub)$/.test(query)) {
        return { tool: "return_to_nexus", result: await this.invoke("return_to_nexus") };
      }
      if (/^(?:hero|opening|beginning|home|home ?page|start)$/.test(query)) {
        return { tool: "return_to_hero", result: await this.invoke("return_to_hero") };
      }
      const number = /^(?:g\s*|gate\s+|dimension\s+)?(0?\d{1,2}|one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth|ten|tenth|eleven|eleventh)(?:\s+gate)?$/.exec(query)?.[1];
      const numberValue = number ? (GATE_NUMBER_WORDS[number] ?? Number(number.replace(/^0+/, ""))) : undefined;
      const gate = GATES.find(gate => gate.name.toLowerCase().replace(/^the /, "") === query ||
        (numberValue !== undefined && Number(gate.id.slice(1)) === numberValue));
      if (gate) return { tool: "select_gate", result: await this.invoke("select_gate", { gate_id: gate.id }) };
    }
    if (this.scene.getEchoState().phase === "manifest") return this.handleManifestSetting(words, visitorContext);
    const setting = /^(?:please )?set (?:the )?(.+?) to ([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?: please)?$/.exec(words);
    const experiment = this.scene.getEchoState().experiment;
    const parameter = setting && experiment ? resolveSpokenParameter(experiment.gate.id, experiment.parameters, setting[1]) : undefined;
    if (setting && experiment && parameter) {
      return { tool: "set_parameter", result: this.setParameter(parameter.parameter.label, Number(setting[2])) };
    }
  }

  async invoke(name: string, args: Record<string, unknown> = {}) {
    if (MANIFEST_TOOL_NAMES.has(name)) {
      if (this.scene.getEchoState().phase !== "manifest" || !this.scene.invokeManifest) {
        return { ok: false, error: "Enter MANIFEST from the Nexus to use the laboratory." };
      }
      if (!this.scene.getEchoState().manifestReady) return { ok: false, error: "GENESIS is in progress. Wait for confirmed arrival." };
      if (name === "manifest_set_parameter" && typeof args.value === "number") {
        const conflict = this.spokenValueConflict(args.value);
        if (conflict !== null) return {
          ok: false, status: "rejected", reason: "value_conflict",
          error: `The visitor said ${conflict}, but the requested value was ${args.value}. Nothing was changed; ask them to repeat the value.`,
        };
      }
      return this.scene.invokeManifest(name.slice("manifest_".length), args);
    }
    switch (name) {
      case "get_world_state": return this.getWorldState();
      case "get_codex": return this.getCodex();
      case "get_scientific_content": return this.getScientificContent(String(args.gate_id ?? ""));
      case "get_all_equations": return this.getAllEquations();
      case "select_gate": return this.requestGateTravel(String(args.gate_id ?? ""));
      case "enter_manifest": return this.requestManifestTravel();
      case "return_to_hero":
        if (!this.scene.reset) return { success: false, error: "Hero environment is unavailable." };
        this.scene.reset();
        return { success: true, status: "returned" };
      case "start_guided_tour":
        if (!this.onStartTour) return { success: false, error: "Guided tour is unavailable." };
        this.onStartTour();
        return { success: true, status: "started" };
      case "move_camera": return this.moveInterior(args.command);
      case "look_camera":
        if (typeof args.yaw === "number" || typeof args.pitch === "number") return this.aimInterior(args.yaw, args.pitch);
        return this.lookInterior(args.horizontal, args.vertical);
      case "request_transmigration": {
        const request = this.requestTransmigration();
        if (!request.success) return request;
        const consent = this.grantTransmigrationConsent();
        return consent.success ? this.confirmTransmigration() : consent;
      }
      case "confirm_transmigration": return this.confirmTransmigration();
      case "cancel_transmigration": return this.pendingTransmigration ? this.finishTransmigration("cancelled", true) : this.cancelTransmigration();
      case "return_to_nexus": return this.requestNexusEntry();
      case "step_dimension":
        if (args.direction !== -1 && args.direction !== 1) return { success: false, status: "rejected", reason: "invalid_direction", error: "Choose previous or next." };
        if (this.scene.getEchoState().phase !== "interior") return { success: false, status: "rejected", reason: "no_active_interior", error: "Adjacent travel starts from an active gate." };
        if (this.scene.getEchoState().gateId === "G11" && args.direction === 1) return { success: false, status: "rejected", reason: "end_of_sequence", error: "G11 is the last gate in sequence. Named gate travel and Nexus recovery are still available." };
        return this.offerRoute(args.direction === 1 ? "Next dimension" : "Previous dimension", () => this.stepDimension(args.direction));
      case "highlight_object": return { success: typeof args.object_id === "string" && !!this.scene.focusEchoObject?.(args.object_id) };
      case "predict": {
        const choices = this.scene.getEchoState().experiment?.activity?.choices;
        if (!choices || typeof args.choice !== "number" || !Number.isInteger(args.choice) || args.choice < 0 || args.choice >= choices.length) return { success: false, error: "invalid prediction" };
        this.prediction = { state: this.contextKey(), choice: args.choice };
        return { success: true, prediction: choices[args.choice] };
      }
      case "demonstrate": {
        if (args.gate_id !== this.scene.getEchoState().gateId) return { success: false, error: "stale gate" };
        const result = this.setParameter(args.param, args.value);
        return result.success && args.reveal === true ? { ...result, reveal: this.revealEquation() } : result;
      }
      case "get_destination_history": return this.getDestinationHistory();
      case "reveal_anomaly": return this.revealAnomaly();
      case "reveal_equation": return this.revealEquation();
      case "set_parameter": return this.setParameter(args.param, args.value);
      default: return { success: false, error: "unknown tool" };
    }
  }
}
