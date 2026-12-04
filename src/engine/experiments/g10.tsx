import { WORLD_IDENTITIES } from "../immersion/identity";
import { SphereGeometry } from "three";
import { experiment } from "./model";
import { IVORY, VIOLET, loop, type Point, type Segment } from "./lab";
import { windingContribution } from "../math/experimentMath";
import { number } from "./Panel";

const formulations = [
  "Type I · open and closed unoriented strings, conventional SO(32) gauge-algebra label.",
  "Type IIA · opposite spacetime supersymmetry chiralities.",
  "Type IIB · same spacetime supersymmetry chiralities.",
  "Heterotic SO(32) · hybrid left- and right-moving construction.",
  "Heterotic E₈×E₈ · hybrid construction with E₈×E₈ gauge symmetry.",
];

function stringProfile(radius: number, windings: number, momentum: number, phase: number): Segment[] {
  const point = (i: number): Point => {
    const t = i * Math.PI / 40;
    if (windings === 0) return [radius + .12 * Math.cos(t), .12 * Math.sin(t), .07 * Math.sin(t + phase)];
    const angle = windings * t;
    const amplitude = .058 * Math.cos(t + phase);
    return [(radius + amplitude) * Math.cos(angle), (radius + amplitude) * Math.sin(angle),
      .085 * Math.sin(t + phase) + .045 * Math.sin(momentum * t)];
  };
  return Array.from({ length: 80 }, (_, i) => [point(i), point(i + 1)]);
}

export const load = experiment(stage => {
  const original = stage.rods(stage.first, 48, IVORY, .016);
  const dual = stage.rods(stage.second, 48, VIOLET, .016);
  const waveA = stage.lines(stage.first, 80, IVORY);
  const waveB = stage.lines(stage.second, 80, VIOLET);
  const markA = stage.mesh(stage.first, new SphereGeometry(.055, 12, 8), IVORY);
  const markB = stage.mesh(stage.second, new SphereGeometry(.055, 12, 8), VIOLET);
  stage.first.rotation.x = .38;
  stage.second.rotation.x = .38;
  return {
    activity: {
      question: "After radius inversion and exchanging both modes, does q change?",
      choices: ["Stays the same", "Increases", "Decreases"], answer: 0,
      explanation: "The contributions trade places. Inverting only the radius generally changes the sum: the default modes give 16.25 if they stay fixed.",
      equation: WORLD_IDENTITIES.G10.equation,
      source: "Scientific Codex G10a–f. r = R/ℓₛ and q = α′Q. Q is the momentum–winding contribution to mass squared. Oscillator terms and state constraints are outside this calculation.",
    },
    handles: [{ index: 0, anchor: original.object, label: "Change the circle radius" }],
    parameters: [
      { id: "radius", label: "Radius r = R/ℓₛ", min: .25, max: 4, step: .05, initial: 2 },
      { id: "momentum-mode", label: "Momentum mode n", min: -3, max: 3, step: 1, initial: 2 },
      { id: "winding-mode", label: "Winding mode w", min: -3, max: 3, step: 1, initial: 1 },
      { id: "displacement-phase", label: "String displacement phase", min: 0, max: 360, step: 5, initial: 0 },
    ],
    apply([r, n, w, phase]) {
      const inverse = 1 / r;
      const a = windingContribution(r, n, w);
      const b = windingContribution(inverse, w, n);
      const fixed = windingContribution(inverse, n, w);
      original.set(loop(r * .34));
      dual.set(loop(inverse * .34));
      waveA.set(stringProfile(r * .34, w, n, phase * Math.PI / 180));
      waveB.set(stringProfile(inverse * .34, n, w, phase * Math.PI / 180));
      const t = phase * Math.PI / 180;
      markA.position.set(r * .34 * Math.cos(n * t), r * .34 * Math.sin(n * t), .035);
      markB.position.set(inverse * .34 * Math.cos(w * t), inverse * .34 * Math.sin(w * t), .035);
      return [`Original · r=${number(r)}, n=${n}, w=${w}`,
        `q = ${number(a.momentum)} + ${number(a.winding)} = ${number(a.total)}`,
        `Dual · r′=${number(inverse)}, n′=${w}, w′=${n}`,
        `q′ = ${number(b.momentum)} + ${number(b.winding)} = ${number(b.total)}`,
        `Invert radius alone: q = ${number(fixed.total)}`];
    },
    key: "Ivory: original. Violet: dual. Ring radii share a scale. The displaced string and momentum marker are schematic.",
    inspector: <details><summary>Strings, dimensions and the five formulations</summary>
      <p>Theoretical models describe strings as extended objects with quantized excitations. The one-circle example represents compactification. Critical dimensions follow from consistency conditions within particular formulations.</p>
      <ul>{formulations.map(item => <li key={item}>{item}</li>)}</ul>
      <p>Type IIA and Type IIB are related by circle T-duality in suitable backgrounds. Optical reflection and Calabi–Yau mirror symmetry describe other relationships.</p>
    </details>,
  };
});
