import { WORLD_IDENTITIES } from "../immersion/identity";
import { SphereGeometry } from "three";
import { experiment } from "./model";
import { IVORY, VIOLET, type Segment } from "./lab";
import { distance1D } from "../math/experimentMath";
import { number } from "./Panel";

export const load = experiment(stage => {
  const thread = stage.lines(stage.first, 12, IVORY);
  const ticks: Segment[] = Array.from({ length: 11 }, (_, i) => {
    const x = (i - 5) * .24;
    return [[x, -.09, 0], [x, .09, 0]];
  });
  thread.set([[[-1.28, 0, 0], [1.28, 0, 0]], ...ticks]);
  const a = stage.mesh(stage.first, new SphereGeometry(.07, 12, 8), IVORY);
  const b = stage.mesh(stage.first, new SphereGeometry(.07, 12, 8), VIOLET);
  const bracket = stage.lines(stage.first, 5, VIOLET);
  return {
    activity: {
      question: "What is the separation between −0.6 and 0.3?",
      choices: ["0.9", "0.3", "−0.9"], answer: 0,
      explanation: "Distance is the magnitude of the difference between the coordinates.",
      equation: WORLD_IDENTITIES.G01.equation,
      source: "Scientific Codex G01. Coordinates and distances are in normalized units. Placing the line in a 3D scene leaves its intrinsic dimension at one.",
    },
    handles: [{ index: 0, anchor: a, label: "Move x₁" }, { index: 1, anchor: b, label: "Move x₂" }],
    parameters: [
      { id: "x1", label: "Coordinate x₁", min: -1, max: 1, step: .05, initial: -.6 },
      { id: "x2", label: "Coordinate x₂", min: -1, max: 1, step: .05, initial: 0 },
    ],
    apply([x, y]) {
      a.position.x = x * 1.2;
      b.position.x = y * 1.2;
      const left = Math.min(x, y) * 1.2, right = Math.max(x, y) * 1.2;
      bracket.set([[[left, -.28, 0], [right, -.28, 0]], [[left, -.34, 0], [left, -.22, 0]],
        [[right, -.34, 0], [right, -.22, 0]], [[left, -.09, 0], [left, -.19, 0]], [[right, -.09, 0], [right, -.19, 0]]]);
      return [`Separation ${number(distance1D(x, y))} units`, `Distance from x₂ to origin ${number(distance1D(0, y))} units`];
    },
    key: "Ivory point: x₁. Violet point: x₂. The bracket measures their separation.",
  };
});
