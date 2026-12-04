import type { GateId } from "../nexus/registry";

interface Placement {
  point: readonly [number, number, number];
  size: number;
  yaw: number;
  roll?: number;
}

interface HybridAssignment {
  model?: string;
  placements?: readonly Placement[];
  studio?: boolean;
  concrete?: boolean;
}

export const HYBRID_ASSIGNMENTS: Partial<Record<GateId, HybridAssignment>> = {
  G03: {
    model: "volume-column.glb", studio: true, concrete: true, placements: [
      { point: [-7.8, -2.48, -8], size: 9.3, yaw: -.18 },
      { point: [8.2, -2.48, -11], size: 10.4, yaw: .27 },
      { point: [-9.2, -2.48, -21], size: 12.3, yaw: .25 },
      { point: [10.9, -2.48, -27], size: 12.5, yaw: -.2 },
    ],
  },
  G05: {
    model: "fold-portal.glb", studio: true, placements: [
      { point: [-13.7, -1.9, -24], size: 8.4, yaw: -.80, roll: -.46 },
    ],
  },
  G08: {
    model: "lattice-support.glb", concrete: true, placements: [
      { point: [8.6, -3.3, -12], size: 5.4, yaw: -.24 },
      { point: [-8.7, -3.3, -13], size: 5.4, yaw: .24 },
      { point: [10.3, -4, -24], size: 7.6, yaw: -.24 },
      { point: [-10.3, -4, -25], size: 7.6, yaw: .24 },
    ],
  },
  G09: { studio: true },
};

export const CLIP_SLOTS = {
  "temporal-abyss": ["G04"],
  "architectural-paradox": ["G03", "G05", "G06"],
  "the-unknown": ["G07", "G09"],
  "vibrating-universe": ["G10", "G11"],
} as const satisfies Record<string, readonly GateId[]>;

export type ClipSlot = keyof typeof CLIP_SLOTS;

export function clipSlotForGate(gate: GateId): ClipSlot | undefined {
  return (Object.keys(CLIP_SLOTS) as ClipSlot[]).find(slot =>
    (CLIP_SLOTS[slot] as readonly GateId[]).includes(gate));
}
