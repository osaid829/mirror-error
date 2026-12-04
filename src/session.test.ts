import { describe, expect, it } from "vitest";
import { createObserverSession, readObserverSession, saveObserverSession } from "./session";

describe("tab-only initiation", () => {
  it("round-trips valid modes and preserves the anonymous route", () => {
    let value = "";
    const storage = { setItem: (_key: string, item: string) => { value = item; }, getItem: () => value };
    saveObserverSession(storage, createObserverSession("  observer ", "guided"));
    expect(readObserverSession(storage)).toEqual({ name: "observer", mode: "guided", microphoneConsent: false });
    saveObserverSession(storage, createObserverSession("", "independent"));
    expect(readObserverSession(storage)).toEqual({ name: "", mode: "independent", microphoneConsent: false });
  });

  it("keeps microphone consent explicit and defaults legacy sessions to false", () => {
    let value = "";
    const storage = { setItem: (_key: string, item: string) => { value = item; }, getItem: () => value };
    saveObserverSession(storage, createObserverSession("Ada", "guided", true));
    expect(readObserverSession(storage)).toEqual({ name: "Ada", mode: "guided", microphoneConsent: true });
    expect(readObserverSession({ getItem: () => '{"name":"Legacy","mode":"guided"}' }))
      .toEqual({ name: "Legacy", mode: "guided", microphoneConsent: false });
    expect(readObserverSession({ getItem: () => '{"name":"Tampered","mode":"guided","microphoneConsent":"yes"}' }))
      .toEqual({ name: "Tampered", mode: "guided", microphoneConsent: false });
  });

  it("discards malformed contexts and bounds the display name", () => {
    expect(readObserverSession({ getItem: () => '{"name":"A","mode":"invalid"}' })).toBeNull();
    expect(readObserverSession({ getItem: () => "?" })).toBeNull();
    expect(createObserverSession("x".repeat(100) + "\u0000", "guided").name).toHaveLength(32);
  });
});
