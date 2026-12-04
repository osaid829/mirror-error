import { Group } from "three";
import type { InteriorAttachment } from "../world";

export type VisualCue = "reveal" | "manipulate" | "edge-family";
export type VisualQuality = "full" | "reduced";

export type Effect = {
  group: Group;
  own<T extends { dispose(): void }>(value: T): T;
  dispose(): void;
};

export function createEffect(name: string): Effect {
  const group = new Group();
  group.name = name;
  const resources = new Set<{ dispose(): void }>();
  return {
    group,
    own(value) {
      resources.add(value);
      return value;
    },
    dispose() {
      group.clear();
      for (const resource of resources) resource.dispose();
      resources.clear();
    },
  };
}

export function attachEffect(
  attach: InteriorAttachment,
  effect: Effect,
  update: (elapsed: number, age: number, quality: VisualQuality, cue?: VisualCue, value?: number) => void,
  listens: (cue: VisualCue) => boolean = () => true,
) {
  let elapsed = 0;
  let lastCue = -100;
  let cue: VisualCue | undefined;
  let value: number | undefined;
  const detach = attach(effect.group, effect.dispose, 1, (delta, quality) => {
    elapsed += delta;
    update(elapsed, elapsed - lastCue, quality, cue, value);
  }, (kind, payload) => {
    if (!listens(kind)) return;
    lastCue = elapsed;
    cue = kind;
    value = payload;
  });
  try {
    update(0, Infinity, "full");
  } catch (error) {
    detach();
    throw error;
  }
}
