import { createRng, hashSeed } from "../math/seeded";

export const GATE_COUNT = 11;
export type GateAnchor = readonly [x: number, y: number, z: number, w: number, h: number, yaw: number, roll: number];

export interface GatePlacement {
  anchor: GateAnchor;
  phase: number;
  speed: number;
  translation: number;
  rotation: number;
  screen: readonly [x: number, y: number, width: number, height: number];
}

const WIDE = [
  [-0.70, -0.12, 0.43, 23], [-0.65, 0.47, 0.33, 44], [-0.36, 0.16, 0.43, 28],
  [-0.35, -0.51, 0.38, 38], [-0.02, -0.07, 0.60, 17], [0.02, 0.53, 0.35, 46],
  [0.27, -0.48, 0.39, 31], [0.32, 0.20, 0.44, 25], [0.67, -0.14, 0.49, 21],
  [0.64, 0.50, 0.33, 48], [-0.02, -0.64, 0.31, 43],
] as const;

const PORTRAIT = [
  [-0.64, 0.50, 0.28], [0.51, 0.63, 0.27], [-0.08, 0.36, 0.33],
  [0.55, 0.22, 0.33], [-0.04, -0.10, 0.45], [-0.63, -0.02, 0.36],
  [0.57, -0.22, 0.34], [-0.58, -0.48, 0.33], [0, -0.56, 0.31],
  [0.58, -0.65, 0.29], [-0.17, 0.70, 0.21],
] as const;

export function createGatePlacement(seed: string) {
  const random = createRng(hashSeed(seed + "/nexus-layout"));
  const parameters = WIDE.map(() => ({
    yaw: (random() - 0.5) * 0.53,
    roll: (random() - 0.5) * 0.13,
    distance: (random() - 0.5) * 4,
    phase: random() * Math.PI * 2,
    speed: 0.14 + random() * 0.17,
    translation: 0.10 + random() * 0.17,
    rotation: 0.014 + random() * 0.025,
    shifts: Array.from({ length: 6 }, () => [(random() - 0.5) * 0.043, (random() - 0.5) * 0.043]),
  }));

  return (aspect: number): GatePlacement[] => {
    const portrait = aspect < 0.82;
    const fov = portrait ? 67 : 54;
    const tangent = Math.tan(fov * Math.PI / 360);
    const slots: GatePlacement[] = [];
    for (let i = 0; i < WIDE.length; i++) {
      const [cx, cy, height] = portrait ? PORTRAIT[i] : WIDE[i];
      const m = parameters[i];
      const width = height * (portrait ? 0.38 : 0.47) / aspect;
      const depth = WIDE[i][3] + m.distance;
      const clear = (x: number, y: number) => slots.every(({ screen: [sx, sy, sw, sh] }) =>
        Math.abs(sx - x) > (width + sw) * 0.5 + 0.05 || Math.abs(sy - y) > (height + sh) * 0.5 + 0.045);
      const shift = m.shifts.find(([dx, dy]) => clear(cx + dx, cy + dy));
      const x = cx + (shift?.[0] ?? 0);
      const y = cy + (shift?.[1] ?? 0);
      const worldHeight = height * depth * tangent;
      slots.push({
        anchor: [x * depth * tangent * aspect, 5.5 - depth * 0.0048 + y * depth * tangent,
          -94 - depth, worldHeight * (portrait ? 0.38 : 0.47), worldHeight, m.yaw, m.roll],
        screen: [x, y, width, height],
        phase: m.phase, speed: m.speed, translation: m.translation, rotation: m.rotation,
      });
    }
    return slots;
  };
}
