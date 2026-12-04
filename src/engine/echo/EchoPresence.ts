// Bounded, provider-free decisions for ECHO's proactive presence.
// Keeping the timing rules pure here makes duplicate greetings and narration
// budget regressions testable without a browser or a live session.

export const FIRST_CONTACT_DELAY_MS = 5_500;
export const FIRST_CONTACT_DEADLINE_MS = 45_000;
export const VISITOR_QUIET_MS = 2_500;
// Slightly more natural timing: 30s quiet before idle observation, 60s cooldown, max 6 per session
export const IDLE_OBSERVATION_AFTER_MS = 30_000;
export const IDLE_OBSERVATION_COOLDOWN_MS = 60_000;
export const IDLE_OBSERVATION_LIMIT = 6;

export type EchoConnection = "offline" | "connecting" | "connected" | "error";

export interface PresenceSnapshot {
  now: number;
  heroAvailableAt: number | null;
  lastVisitorActivity: number;
  guidance: boolean;
  connection: EchoConnection;
  visible: boolean;
  speaking: boolean;
  phase: string;
  firstContactDone: boolean;
  observationCount: number;
  lastObservationAt: number;
}

export type PresenceDecision = "first-contact" | "observe" | null;

export function decidePresence(snapshot: PresenceSnapshot): PresenceDecision {
  if (!snapshot.guidance || !snapshot.visible) return null;
  if (snapshot.connection !== "connected") return null;
  if (snapshot.speaking) return null;
  if (snapshot.heroAvailableAt === null) return null;

  if (!snapshot.firstContactDone) {
    if (snapshot.phase !== "observation") return null;
    const elapsed = snapshot.now - snapshot.heroAvailableAt;
    if (elapsed < FIRST_CONTACT_DELAY_MS || elapsed > FIRST_CONTACT_DEADLINE_MS) return null;
    if (snapshot.now - snapshot.lastVisitorActivity < VISITOR_QUIET_MS) return null;
    return "first-contact";
  }

  if (snapshot.observationCount >= IDLE_OBSERVATION_LIMIT) return null;
  if (snapshot.now - snapshot.lastVisitorActivity < IDLE_OBSERVATION_AFTER_MS) return null;
  if (snapshot.now - snapshot.lastObservationAt < IDLE_OBSERVATION_COOLDOWN_MS) return null;
  return "observe";
}

// The first-contact turn is the only place ECHO introduces the installation.
// It stays short, names no tools, and never claims the microphone was opened.
// The onboarding screen has already spoken: "What should I call you, traveler?"
// Do not repeat that greeting. Continue naturally from there.
export function firstContactInstruction(observerName: string | null, microphoneConsent: boolean): string {
  const name = observerName && observerName.trim()
    ? `Address the observer as ${JSON.stringify(observerName.trim())} once, naturally.`
    : "The observer is anonymous; address them as \"traveler\" once, naturally.";
  return [
    "First contact in the opening Hero environment. Do not call tools.",
    name,
    "In at most two or three short spoken sentences: acknowledge their name, introduce MIRROR / ERROR as eleven gateways into a living mathematical universe, and explain how to begin — scroll or choose the entrance to cross the Breach.",
    microphoneConsent
      ? "Microphone use was approved at entry, so you may invite one spoken question, but do not open the microphone yourself."
      : "Do not press them to use the microphone. Say that text, voice, or manual exploration all work.",
    "No stock assistant greeting, no list, no narration of the interface. Leave them room to answer.",
  ].join(" ");
}

// Contextual observation types for event-driven engagement
export type ObservationContext =
  | { type: "idle"; location: string }
  | { type: "gate_entry"; gateId: string; gateName: string; gateConcept: string }
  | { type: "parameter_change"; gateId: string; paramLabel: string; previousValue: number; currentValue: number; readouts: readonly string[] }
  | { type: "experiment_complete"; gateId: string; gateName: string }
  | { type: "manifest_arrival" }
  | { type: "nexus_return" };

export function idleObservationInstruction(location: string): string {
  return observationInstruction({ type: "idle", location });
}

export function observationInstruction(context: ObservationContext): string {
  const baseConstraints = [
    "Do not call tools unless the observer explicitly requests an action.",
    "At most two short sentences. Do not greet, do not repeat, do not narrate continuously.",
    "Let the observation feel like a companion thinking aloud — curious, precise, occasionally dry.",
  ];

  switch (context.type) {
    case "idle":
      return [
        `Quiet moment during guided exploration at ${context.location}.`,
        "Offer one brief, contextually relevant observation or a dry aside about what the observer is seeing, then invite one next step or question.",
        ...baseConstraints,
      ].join(" ");

    case "gate_entry":
      return [
        `The observer has just entered ${context.gateName} (${context.gateId}): ${context.gateConcept}.`,
        "Welcome them with one concrete detail worth noticing — the central object, the equation, or something to investigate. Keep it brief and let them explore.",
        ...baseConstraints,
      ].join(" ");

    case "parameter_change":
      return [
        `The observer changed ${context.paramLabel} in ${context.gateId} from ${context.previousValue} to ${context.currentValue}.`,
        `Current readouts: ${context.readouts.join(", ")}.`,
        "Note what changed meaningfully, using the computed readouts. Distinguish the measurement from the mathematics. Be concise.",
        ...baseConstraints,
      ].join(" ");

    case "experiment_complete":
      return [
        `The observer has completed the activity in ${context.gateName} (${context.gateId}).`,
        "Acknowledge what they discovered with one precise observation. Invite the next step naturally.",
        ...baseConstraints,
      ].join(" ");

    case "manifest_arrival":
      return [
        "The observer has arrived in MANIFEST — the mathematical creation laboratory beyond the Sea of Doors.",
        "Introduce the space in one sentence: validated geometry, live parameter manipulation, seven capabilities. Invite their first construction.",
        ...baseConstraints,
      ].join(" ");

    case "nexus_return":
      return [
        "The observer has returned to the Nexus from a gate or MANIFEST.",
        "Briefly acknowledge where they've been and note one gateway worth revisiting or a new direction. Keep it under two sentences.",
        ...baseConstraints,
      ].join(" ");
  }
}
