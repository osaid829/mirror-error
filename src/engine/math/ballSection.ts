export function ballSection(dimensions: number, radius: number, coordinates: readonly number[]) {
  if (!Number.isInteger(dimensions) || dimensions < 2 || coordinates.length < 1 || coordinates.length >= dimensions ||
    !Number.isFinite(radius) || radius <= 0 || coordinates.some(value => !Number.isFinite(value))) {
    throw new RangeError("A ball section needs a positive radius and finite fixed coordinates.");
  }
  const offset = Math.hypot(...coordinates);
  if (offset > radius) return { kind: "empty", radius: null } as const;
  if (offset === radius) return { kind: "point", radius: 0 } as const;
  return { kind: "section", radius: radius * Math.sqrt((1 - offset / radius) * (1 + offset / radius)) } as const;
}
