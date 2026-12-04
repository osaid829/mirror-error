/**
 * MANIFEST — Reversible Manifestation Choreography (§7).
 *
 * Keeps presentation sequencing strictly separate from mathematical validation
 * and evaluation. Validation MUST succeed before equation or geometry emergence
 * begins. Supports AbortController interruption and a reduced-motion bypass.
 */

export type ManifestationPhase =
  | "idle"
  | "intention_received"
  | "validating"
  | "equation_emerged"
  | "geometry_emerging"
  | "material_resolving"
  | "interactive"
  | "rejected"
  | "cancelled";

export interface ChoreographyState {
  phase: ManifestationPhase;
  emergeProgress: number;
  materialProgress: number;
  intention: string;
  message: string;
}

export const PHASE_LABELS: Record<ManifestationPhase, string> = {
  idle: "AWAITING INTENTION",
  intention_received: "01 // INTENTION RECEIVED",
  validating: "02 // VALIDATING SPECIFICATION",
  equation_emerged: "03 // EQUATION LOCKED",
  geometry_emerging: "04 // GEOMETRY EMERGING",
  material_resolving: "05 // MATERIAL & LIGHT RESOLVING",
  interactive: "06 // INTERACTIVE MANIFOLD",
  rejected: "REJECTED // VALIDATION GUARD",
  cancelled: "CANCELLED // SEQUENCE ABORTED",
};

export class ManifestationChoreographer {
  private controller: AbortController | null = null;
  private advance: ((ms: number, snap: boolean) => void) | null = null;

  tick(seconds: number, snap: boolean): void {
    this.advance?.(seconds * 1000, snap);
  }

  beginIntention(intention: string, onState: (state: ChoreographyState) => void): AbortSignal {
    this.abort();
    const controller = new AbortController();
    this.controller = controller;
    onState({
      phase: "intention_received",
      emergeProgress: 0,
      materialProgress: 0,
      intention,
      message: "Visitor mathematical intention received.",
    });
    return controller.signal;
  }

  markValidating(intention: string, onState: (state: ChoreographyState) => void): void {
    if (this.controller?.signal.aborted) return;
    onState({
      phase: "validating",
      emergeProgress: 0,
      materialProgress: 0,
      intention,
      message: "Validating JSON schema, AST bounds, and finite domain outputs.",
    });
  }

  async playValidatedEmergence(
    intention: string,
    reducedMotion: boolean,
    signal: AbortSignal,
    onMountGeometry: () => void,
    onState: (state: ChoreographyState) => void,
  ): Promise<boolean> {
    try {
      if (signal.aborted) return false;

      if (reducedMotion) {
        onMountGeometry();
        if (signal.aborted) return false;
        onState({
          phase: "interactive",
          emergeProgress: 1,
          materialProgress: 1,
          intention,
          message: "Reduced motion active — parameters ready immediately.",
        });
        return true;
      }

      onState({
        phase: "equation_emerged",
        emergeProgress: 0.04,
        materialProgress: 0,
        intention,
        message: "Mathematical specification verified. Equation anchored.",
      });
      await this.animateSpan(220, signal, () => {});

      onMountGeometry();
      await this.animateSpan(360, signal, (p) => {
        onState({
          phase: "geometry_emerging",
          emergeProgress: p,
          materialProgress: p * 0.25,
          intention,
          message: "Constructing computed geometric manifold.",
        });
      });

      await this.animateSpan(320, signal, (p) => {
        onState({
          phase: "material_resolving",
          emergeProgress: 1,
          materialProgress: 0.25 + p * 0.75,
          intention,
          message: "Resolving mercury reflections and illumination.",
        });
      });

      if (signal.aborted) return false;
      onState({
        phase: "interactive",
        emergeProgress: 1,
        materialProgress: 1,
        intention,
        message: "Manifold active — parameters unlocked.",
      });
      return true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return false;
      }
      throw error;
    }
  }

  private animateSpan(
    durationMs: number,
    signal: AbortSignal,
    onProgress: (eased: number) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      let elapsed = 0;
      const onAbort = () => {
        this.advance = null;
        reject(new DOMException("Aborted", "AbortError"));
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });

      this.advance = (ms, snap) => {
        elapsed += ms;
        const raw = snap ? 1 : Math.min(1, elapsed / durationMs);
        onProgress(1 - Math.pow(1 - raw, 3));
        if (raw === 1) {
          this.advance = null;
          signal.removeEventListener("abort", onAbort);
          resolve();
        }
      };
    });
  }

  abort(): void {
    if (this.controller) {
      this.controller.abort();
      this.controller = null;
    }
  }
}
