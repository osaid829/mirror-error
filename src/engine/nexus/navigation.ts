import type { Gate, GateId } from "./registry";

export type Selection = "preview" | "unavailable" | "approach" | "busy";

export function randomPlayable(gates: readonly Gate[], random: () => number, previous: GateId | null, preceding: GateId | null = null): Gate | undefined {
  const eligible = gates.filter(gate => gate.availability === "playable");
  const alternatives = eligible.length > 1 ? eligible.filter(gate => gate.id !== previous) : eligible;
  const fresh = alternatives.filter(gate => gate.id !== preceding);
  const choices = fresh.length ? fresh : alternatives;
  if (!choices.length) return undefined;
  return choices[Math.min(choices.length - 1, Math.floor(Math.max(0, random()) * choices.length))];
}

export function adjacentPlayable(gates: readonly Gate[], current: GateId, direction: -1 | 1): Gate | undefined {
  const index = gates.findIndex(gate => gate.id === current);
  if (index < 0) return undefined;
  for (let offset = 1; offset < gates.length; offset++) {
    const candidate = gates[(index + offset * direction + gates.length) % gates.length];
    if (candidate.availability === "playable") return candidate;
  }
}

export class NexusNavigation {
  selection: Gate | null = null;
  phase: "nexus" | "approach" | "loading" | "interior" | "manifest" = "nexus";
  progress = 0;
  previous: GateId | null = null;
  preceding: GateId | null = null;
  private signal: AbortController | null = null;

  get ownsInput(): boolean { return this.phase !== "nexus"; }

  enterManifest(): AbortSignal | null {
    if (this.ownsInput) return null;
    this.selection = null;
    this.signal = new AbortController();
    this.phase = "manifest";
    return this.signal.signal;
  }

  ownsManifest(signal: AbortSignal): boolean {
    return this.phase === "manifest" && this.signal?.signal === signal && !signal.aborted;
  }

  select(gate: Gate, hasLoader = false): Selection {
    if (this.ownsInput) return "busy";
    this.selection = gate;
    if (gate.availability !== "playable") return gate.availability;
    if (!hasLoader) return "unavailable";
    return this.begin(gate);
  }

  transfer(gate: Gate, hasLoader: boolean): Selection {
    if (this.phase !== "interior") return "busy";
    if (!hasLoader || gate.availability !== "playable" || gate.id === this.selection?.id) return "unavailable";
    this.signal?.abort();
    return this.begin(gate);
  }

  private begin(gate: Gate): Selection {
    this.selection = gate;
    this.signal = new AbortController();
    this.progress = 0;
    this.phase = "approach";
    return "approach";
  }

  advance(seconds: number, reduced: boolean): AbortSignal | null {
    if (this.phase !== "approach" || !this.selection || !this.signal) return null;
    this.progress = Math.min(1, this.progress + seconds / (reduced ? 0.64 : this.selection.approach.duration));
    if (this.progress < 1) return null;
    this.phase = "loading";
    return this.signal.signal;
  }

  mount(signal: AbortSignal): boolean {
    if (signal.aborted || this.phase !== "loading" || this.signal?.signal !== signal || !this.selection) return false;
    this.phase = "interior";
    if (this.selection.id !== this.previous) {
      this.preceding = this.previous;
      this.previous = this.selection.id;
    }
    return true;
  }

  returnToNexus(): void {
    this.signal?.abort();
    this.signal = null;
    this.selection = null;
    this.progress = 0;
    this.phase = "nexus";
  }
}
