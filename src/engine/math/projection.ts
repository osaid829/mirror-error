/**
 * Projection from n dimensions into three.
 *
 * The recursive perspective form follows the production specification §7.2.
 * It is deliberately separate from presentation scale and camera transform.
 */

import type { Vec } from "./ncube";

export type ProjectionResult =
  | { ok: true; point: [number, number, number] }
  | { ok: false; reason: "clipped" | "invalid" };

const DISPLAY_CAP = 1e4;

export function projectOrthographic(p: Vec): [number, number, number] {
  return [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0];
}

/**
 * Perspective projection through the hyperplane at the last coordinate.
 * d is the viewing distance in the same units as the coordinates.
 * A point at or beyond d is reported as clipped, never silently clamped.
 */
export function projectPerspective(p: Vec, d: number, epsilon = 1e-6): ProjectionResult {
  if (!Number.isFinite(d) || d <= 0) return { ok: false, reason: "invalid" };
  if (!Number.isFinite(epsilon) || epsilon <= 0) return { ok: false, reason: "invalid" };

  let out = p.slice();
  while (out.length > 3) {
    const w = out[out.length - 1];
    if (!Number.isFinite(w)) return { ok: false, reason: "invalid" };
    const denom = d - w;
    if (denom <= epsilon) return { ok: false, reason: "clipped" };
    const k = d / denom;
    out = out.slice(0, -1).map((v) => v * k);
    for (const v of out) {
      if (!Number.isFinite(v) || Math.abs(v) > DISPLAY_CAP) {
        return { ok: false, reason: "invalid" };
      }
    }
  }

  while (out.length < 3) out.push(0);
  return { ok: true, point: [out[0], out[1], out[2]] };
}
