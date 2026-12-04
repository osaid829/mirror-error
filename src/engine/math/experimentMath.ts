export function distance1D(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new RangeError("Use finite coordinates.");
  return Math.abs(b - a);
}

export function properTime(seconds: number, beta: number): number {
  if (!Number.isFinite(seconds) || seconds < 0 || !Number.isFinite(beta) || Math.abs(beta) >= 1) {
    throw new RangeError("Proper time needs a nonnegative interval and a timelike speed.");
  }
  return seconds * Math.sqrt((1 - beta) * (1 + beta));
}

export function windingContribution(radius: number, momentum: number, winding: number) {
  if (!Number.isFinite(radius) || radius <= 0 || !Number.isInteger(momentum) || !Number.isInteger(winding)) {
    throw new RangeError("Use a positive radius and integer mode numbers.");
  }
  const m = (momentum / radius) ** 2;
  const w = (winding * radius) ** 2;
  if (!Number.isFinite(m + w)) throw new RangeError("The contribution exceeds the numerical range.");
  return { momentum: m, winding: w, total: m + w };
}

export function extraCircle(coupling: number, stringLength = 1): number {
  const radius = coupling * stringLength;
  if (coupling <= 0 || stringLength <= 0 || !Number.isFinite(radius) || radius <= 0) {
    throw new RangeError("Use positive finite coupling and string length.");
  }
  return radius;
}

export function e8Roots(): number[][] {
  const roots: number[][] = [];
  for (let i = 0; i < 8; i++) {
    for (let j = i + 1; j < 8; j++) {
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        const root = Array<number>(8).fill(0);
        root[i] = a;
        root[j] = b;
        roots.push(root);
      }
    }
  }
  for (let mask = 0; mask < 256; mask++) {
    const root = Array.from({ length: 8 }, (_, i) => mask & (1 << i) ? -0.5 : 0.5);
    if (root.filter(value => value < 0).length % 2 === 0) roots.push(root);
  }
  return roots;
}
