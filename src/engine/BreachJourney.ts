export type JourneyPhase = "observation" | "approach" | "threshold" | "breach" | "nexus" | "returning";

export interface JourneyFrame {
  phase: JourneyPhase;
  position: number;
  approach: number;
  progress: number;
  veil: number;
  reduced: boolean;
  direction: -1 | 0 | 1;
  cue: number;
}

export function smooth(from: number, to: number, value: number): number {
  const x = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

const THRESHOLD = 0.29;
const APPROACH_LENGTH = 920;
const PASSAGE_LENGTH = 1320;
const THRESHOLD_DWELL = 0.42;
const RETURN_LENGTH = 0.76;
const clamp = (n: number, low = 0, high = 1) => Math.max(low, Math.min(high, n));

/** The position is the only cinematic playhead. Approach and passage are local coordinates. */
export class BreachJourney {
  private target = 0;
  private thresholdTime = 0;
  private thresholdScroll = 0;
  private automatic = false;
  private returnTime: number | null = null;
  private reduceMotion = false;
  private cueArmed = true;
  readonly frame: JourneyFrame = { phase: "observation", position: 0, approach: 0, progress: 0, veil: 0, reduced: false, direction: 0, cue: 0 };

  setReduced(reduced: boolean): void {
    this.reduceMotion = reduced;
    if (reduced && !this.frame.reduced && this.frame.phase === "breach") {
      this.reset(true);
      return;
    }
    if (this.returnTime === null) this.frame.reduced = reduced;
  }

  scroll(distance: number): void {
    if (!Number.isFinite(distance) || !distance || this.returnTime !== null) return;
    const { position, phase, reduced } = this.frame;
    if (phase === "threshold" && distance > 0) {
      if (this.thresholdTime >= THRESHOLD_DWELL) {
        this.thresholdScroll += distance;
        if (this.thresholdScroll >= 62) this.activate();
      }
      return;
    }
    if (this.automatic) {
      if (distance > 0) return;
      this.target = position;
      this.automatic = false;
    }
    if (position > THRESHOLD || this.target > THRESHOLD) {
      if (reduced && distance < 0) {
        this.target = THRESHOLD;
        this.automatic = true;
      } else {
        const origin = distance < 0 ? Math.min(position, this.target) : Math.max(position, this.target);
        this.target = clamp(origin + distance * (1 - THRESHOLD) / PASSAGE_LENGTH, THRESHOLD, 1);
      }
      return;
    }
    this.thresholdScroll = 0;
    this.target = clamp(this.target + distance / APPROACH_LENGTH * THRESHOLD, 0, THRESHOLD);
  }

  activate(): void {
    const { position, phase } = this.frame;
    if (this.returnTime !== null || position === 1) return;
    if (phase === "threshold" || position > THRESHOLD) {
      this.target = 1;
      this.automatic = true;
    } else {
      this.target = THRESHOLD;
    }
  }

  /** Drive the whole cinematic passage to the Nexus without visitor scrolling. */
  enterNexus(): void {
    if (this.frame.phase === "nexus") return;
    this.returnTime = null;
    this.automatic = true;
    this.target = 1;
    this.thresholdTime = this.thresholdScroll = 0;
  }

  reset(fade = false): void {
    if (this.returnTime !== null) return;
    if (this.frame.position === 0 && this.target === 0) return;
    this.automatic = false;
    this.thresholdTime = this.thresholdScroll = 0;
    this.target = 0;
    if (fade || this.frame.position > THRESHOLD) this.returnTime = 0;
  }

  advance(delta: number): void {
    const frame = this.frame;
    const previous = frame.position;
    if (this.returnTime !== null) {
      this.returnTime += delta;
      if (this.returnTime >= RETURN_LENGTH / 2) {
        frame.position = 0;
        frame.reduced = this.reduceMotion;
        this.cueArmed = true;
      }
      if (this.returnTime >= RETURN_LENGTH) this.returnTime = null;
    } else if (this.automatic) {
      const rate = (1 - THRESHOLD) / (frame.reduced ? 0.72 : 3.45);
      const distance = this.target - previous;
      const step = rate * delta;
      frame.position = Math.abs(distance) <= step ? this.target : previous + Math.sign(distance) * step;
      if (frame.position === this.target) this.automatic = false;
    } else if (previous !== this.target) {
      const rate = previous > THRESHOLD ? 5.5 : 7.6;
      const change = (this.target - previous) * (1 - Math.exp(-delta * rate));
      const bounded = previous > THRESHOLD ? clamp(change, -0.55 * delta, 0.55 * delta) : change;
      frame.position = Math.abs(this.target - previous) < 0.0019 ? this.target : previous + bounded;
    }

    const p = frame.position;
    frame.direction = p === previous ? 0 : p > previous ? 1 : -1;
    frame.approach = Math.min(1, p / THRESHOLD);
    frame.progress = clamp((p - THRESHOLD) / (1 - THRESHOLD));
    if (p <= THRESHOLD) this.cueArmed = true;
    if (p > THRESHOLD && this.cueArmed && frame.direction === 1) {
      frame.cue++;
      this.cueArmed = false;
    }
    frame.phase = this.returnTime !== null ? "returning" : p === 0 ? "observation" :
      p === THRESHOLD ? "threshold" : p < THRESHOLD ? "approach" : p === 1 ? "nexus" : "breach";
    this.thresholdTime = frame.phase === "threshold" && frame.direction === 0 ? this.thresholdTime + delta : 0;
    if (frame.phase !== "threshold") this.thresholdScroll = 0;

    const veil = p > THRESHOLD
      ? (frame.reduced ? 1 : 0.965) * (1 - smooth(frame.reduced ? 0.56 : 0, frame.reduced ? 1 : 0.18, frame.progress))
      : smooth(0.65, 1, frame.approach) * (frame.reduced ? 1 : 0.965);
    if (this.returnTime === null) {
      frame.veil = veil;
    } else {
      const shutter = smooth(0, 0.32, this.returnTime) * (1 - smooth(0.42, RETURN_LENGTH, this.returnTime));
      frame.veil = Math.max(shutter, veil);
    }
  }
}
