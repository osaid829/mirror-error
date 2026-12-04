/**
 * Four-dimensional rotations.
 *
 * The Givens update is adapted from Hypercube Playground `rotation.ts`
 * (MIT, commit 031bdf0). The canonical plane order and the matrix
 * composition helpers are adapted from Pardesco `rotation4d.js`
 * (MIT, commit 7a5d340).
 *
 * Rotations are composed from canonical coordinates every frame; the
 * already-projected 3D mesh is never rotated incrementally.
 */

import type { Vec } from "./ncube";

export const PLANES = ["xy", "xz", "xw", "yz", "yw", "zw"] as const;
export type PlaneKey = (typeof PLANES)[number];
export type PlaneAngles = Partial<Record<PlaneKey, number>>;

const PLANE_AXES: Record<PlaneKey, [number, number]> = {
  xy: [0, 1],
  xz: [0, 2],
  xw: [0, 3],
  yz: [1, 2],
  yw: [1, 3],
  zw: [2, 3],
};

/** Ordered composition — the planes do not commute, so order is explicit. */
export function rotatePoint(p: Vec, angles: PlaneAngles): Vec {
  const out = p.slice();
  for (const plane of PLANES) {
    const angle = angles[plane];
    if (!angle) continue;
    const [i, j] = PLANE_AXES[plane];
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const a = out[i];
    const b = out[j];
    out[i] = a * c - b * s;
    out[j] = a * s + b * c;
  }
  return out;
}

export function identity4(): number[][] {
  return [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ];
}

export function planeMatrix(plane: PlaneKey, angle: number): number[][] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const m = identity4();
  const [i, j] = PLANE_AXES[plane];
  m[i][i] = c;
  m[i][j] = -s;
  m[j][i] = s;
  m[j][j] = c;
  return m;
}

export function multiply4(a: number[][], b: number[][]): number[][] {
  const out = identity4();
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[i][k] * b[k][j];
      out[i][j] = sum;
    }
  }
  return out;
}

/**
 * Compose the six plane matrices in canonical order. Used by the numerical
 * tests to prove the Givens path and the matrix path agree, and to verify
 * RᵀR = I and det(R) = +1.
 */
export function composeRotationMatrix(angles: PlaneAngles): number[][] {
  let combined = identity4();
  for (const plane of PLANES) {
    const angle = angles[plane];
    if (!angle) continue;
    combined = multiply4(planeMatrix(plane, angle), combined);
  }
  return combined;
}

export function applyMatrix(m: number[][], v: Vec): Vec {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2] + m[0][3] * v[3],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2] + m[1][3] * v[3],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2] + m[2][3] * v[3],
    m[3][0] * v[0] + m[3][1] * v[1] + m[3][2] * v[2] + m[3][3] * v[3],
  ];
}

export function determinant4(m: number[][]): number {
  const a = m;
  const s0 = a[0][0] * a[1][1] - a[0][1] * a[1][0];
  const s1 = a[0][0] * a[1][2] - a[0][2] * a[1][0];
  const s2 = a[0][0] * a[1][3] - a[0][3] * a[1][0];
  const s3 = a[0][1] * a[1][2] - a[0][2] * a[1][1];
  const s4 = a[0][1] * a[1][3] - a[0][3] * a[1][1];
  const s5 = a[0][2] * a[1][3] - a[0][3] * a[1][2];

  const c5 = a[2][2] * a[3][3] - a[2][3] * a[3][2];
  const c4 = a[2][1] * a[3][3] - a[2][3] * a[3][1];
  const c3 = a[2][1] * a[3][2] - a[2][2] * a[3][1];
  const c2 = a[2][0] * a[3][3] - a[2][3] * a[3][0];
  const c1 = a[2][0] * a[3][2] - a[2][2] * a[3][0];
  const c0 = a[2][0] * a[3][1] - a[2][1] * a[3][0];

  return s0 * c5 - s1 * c4 + s2 * c3 + s3 * c2 - s4 * c1 + s5 * c0;
}
