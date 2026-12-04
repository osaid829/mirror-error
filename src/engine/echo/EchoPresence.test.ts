import { describe, expect, it } from "vitest";
import {
  decidePresence,
  firstContactInstruction,
  idleObservationInstruction,
  FIRST_CONTACT_DELAY_MS,
  IDLE_OBSERVATION_AFTER_MS,
  IDLE_OBSERVATION_COOLDOWN_MS,
  IDLE_OBSERVATION_LIMIT,
  type PresenceSnapshot,
} from "./EchoPresence";

const HERO_AT = 1_000;

function snapshot(overrides: Partial<PresenceSnapshot> = {}): PresenceSnapshot {
  return {
    now: HERO_AT + FIRST_CONTACT_DELAY_MS,
    heroAvailableAt: HERO_AT,
    lastVisitorActivity: 0,
    guidance: true,
    connection: "connected",
    visible: true,
    speaking: false,
    phase: "observation",
    firstContactDone: false,
    observationCount: 0,
    lastObservationAt: 0,
    ...overrides,
  };
}

describe("ECHO presence decisions", () => {
  it("waits five to six seconds before first contact and speaks only once", () => {
    expect(decidePresence(snapshot({ now: HERO_AT + FIRST_CONTACT_DELAY_MS - 1 }))).toBeNull();
    expect(decidePresence(snapshot())).toBe("first-contact");
    expect(decidePresence(snapshot({ firstContactDone: true, now: HERO_AT + FIRST_CONTACT_DELAY_MS + 1 })))
      .toBeNull();
  });

  it("does not interrupt a visitor who is already interacting", () => {
    expect(decidePresence(snapshot({ lastVisitorActivity: HERO_AT + FIRST_CONTACT_DELAY_MS - 500 }))).toBeNull();
    expect(decidePresence(snapshot({ lastVisitorActivity: HERO_AT + FIRST_CONTACT_DELAY_MS - 2_600 })))
      .toBe("first-contact");
  });

  it("respects opt-out, hidden tabs, offline clients and active speech", () => {
    expect(decidePresence(snapshot({ guidance: false }))).toBeNull();
    expect(decidePresence(snapshot({ visible: false }))).toBeNull();
    expect(decidePresence(snapshot({ connection: "connecting" }))).toBeNull();
    expect(decidePresence(snapshot({ connection: "error" }))).toBeNull();
    expect(decidePresence(snapshot({ speaking: true }))).toBeNull();
    expect(decidePresence(snapshot({ phase: "threshold" }))).toBeNull();
  });

  it("never sends a late greeting after the hero window has closed", () => {
    expect(decidePresence(snapshot({ now: HERO_AT + 46_000 }))).toBeNull();
  });

  it("resumes occasional observations only after quiet, with a cooldown and a hard cap", () => {
    const done = { firstContactDone: true, lastObservationAt: HERO_AT } as const;
    const quietAt = HERO_AT + Math.max(IDLE_OBSERVATION_AFTER_MS, IDLE_OBSERVATION_COOLDOWN_MS) + 1;
    expect(decidePresence(snapshot({
      ...done, now: HERO_AT + IDLE_OBSERVATION_AFTER_MS - 1, lastObservationAt: 0,
      lastVisitorActivity: HERO_AT + IDLE_OBSERVATION_AFTER_MS - 2_000,
    }))).toBeNull();
    expect(decidePresence(snapshot({ ...done, now: quietAt }))).toBe("observe");
    expect(decidePresence(snapshot({ ...done, now: quietAt + 1_000, lastObservationAt: quietAt }))).toBeNull();
    expect(decidePresence(snapshot({ ...done, now: quietAt, observationCount: IDLE_OBSERVATION_LIMIT }))).toBeNull();
  });

  it("writes a short first-contact brief with or without a name and consent", () => {
    const named = firstContactInstruction("Ada", true);
    expect(named).toContain('"Ada"');
    expect(named).toContain("Do not call tools");
    expect(named).toContain("may invite one spoken question");
    expect(named).toContain("acknowledge their name");
    const anonymous = firstContactInstruction("", false);
    expect(anonymous).toContain("anonymous");
    expect(anonymous).toContain("Do not press them to use the microphone");
    expect(anonymous).not.toContain("may invite");
    expect(anonymous).toContain("acknowledge their name");
    expect(idleObservationInstruction("G05")).toContain("G05");
    expect(idleObservationInstruction("G05")).toContain("Do not greet");
  });
});
