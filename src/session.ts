export type ExplorationMode = "guided" | "independent";

export interface ObserverSession {
  name: string;
  mode: ExplorationMode;
  microphoneConsent: boolean;
}

const SESSION_KEY = "mirror-error:observer:v1";

export function createObserverSession(name: string, mode: ExplorationMode, microphoneConsent = false): ObserverSession {
  return {
    name: Array.from(name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim()).slice(0, 32).join(""),
    mode,
    microphoneConsent: microphoneConsent === true,
  };
}

export function readObserverSession(storage: Pick<Storage, "getItem">): ObserverSession | null {
  try {
    const raw = storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || !("name" in value) || !("mode" in value)) return null;
    if (typeof value.name !== "string" || (value.mode !== "guided" && value.mode !== "independent")) return null;
    // Sessions saved before optional microphone consent existed default to false.
    const microphoneConsent = "microphoneConsent" in value && value.microphoneConsent === true;
    return createObserverSession(value.name, value.mode, microphoneConsent);
  } catch {
    return null;
  }
}

export function saveObserverSession(storage: Pick<Storage, "setItem">, session: ObserverSession): void {
  try { storage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* The active visit remains in memory. */ }
}
