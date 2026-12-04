/**
 * Deterministic, independent PRNG streams.
 *
 * Cosmetic geometry and destination routing never share a stream, so a
 * cosmetic draw cannot shift a later route decision. Phase 01 uses only the
 * cosmetic stream; the interface is already split for later gates.
 */

export function hashSeed(seed: string | number): number {
  const text = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 — small, fast, deterministic. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SeedStreams {
  cosmetic: () => number;
  route: () => number;
  audio: () => number;
}

export function createStreams(seed: string | number): SeedStreams {
  const base = hashSeed(seed);
  return {
    cosmetic: createRng(base ^ 0x9e3779b9),
    route: createRng(base ^ 0x85ebca6b),
    audio: createRng(base ^ 0xc2b2ae35),
  };
}

export function resolveSeed(): string {
  if (typeof window === "undefined") return "mirror-error-phase-01";
  const params = new URLSearchParams(window.location.search);
  return params.get("seed") ?? "mirror-error-phase-01";
}
