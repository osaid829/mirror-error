import { WORLD_IDENTITIES } from "../immersion/identity";
import { experiment } from "./model";
import { IVORY, VIOLET, loop, type Point, type Segment } from "./lab";
import { extraCircle } from "../math/experimentMath";
import { number } from "./Panel";

export const load = experiment(stage => {
  const outline = stage.lines(stage.first, 84, IVORY);
  const circle = stage.rods(stage.second, 48, VIOLET, .017);
  const axes = stage.lines(stage.second, 2, IVORY, .45);
  axes.set([[[-1.4, 0, 0], [1.4, 0, 0]], [[0, -1.4, 0], [0, 1.4, 0]]]);
  const nodes: Point[] = Array.from({length: 5}, (_, i) => [
    Math.cos(i * Math.PI * 2 / 5), Math.sin(i * Math.PI * 2 / 5), 0,
  ]);
  const edges: Segment[] = [[nodes[0], nodes[1]], [nodes[2], nodes[3]]];
  const endpoint = (p: Point) => loop(.13, .02, 10).map(([a, b]): Segment => [
    [a[0] + p[0], a[1] + p[1], a[2]], [b[0] + p[0], b[1] + p[1], b[2]],
  ]);
  const iibSelf = loop(.18, .04, 20).map(([a, b]): Segment => [
    [a[0] + nodes[1][0], a[1] + nodes[1][1] + .27, a[2]],
    [b[0] + nodes[1][0], b[1] + nodes[1][1] + .27, b[2]],
  ]);
  outline.set([...edges, ...nodes.flatMap(endpoint), ...iibSelf]);
  return {
    activity: {
      question: "In the Type IIA relation, what happens to the circle as coupling increases?",
      choices: ["It grows", "It shrinks", "It stays fixed"], answer: 0,
      explanation: "With string length fixed, the circular radius grows in proportion to coupling. At strong coupling, a perturbative Type IIA description becomes unreliable.",
      equation: WORLD_IDENTITIES.G11.equation,
      source: "Scientific Codex G11a–c, Schwarz lecture 4 and Witten (1995). This is a scaling relation in conventional normalized units. Numerical factors depend on convention.",
    },
    handles: [{ index: 0, anchor: circle.object, label: "Change string coupling" }],
    parameters: [{ id: "string-coupling", label: "String coupling gₛ", min: .1, max: 4, step: .1, initial: 1 }],
    apply([g]) {
      const r = extraCircle(g);
      circle.set(loop(r * .34, .03));
      return [`R₁₁ / ℓₛ = ${number(r)}`, "Type IIA circle · schematic geometry · theoretical scaling"];
    },
    key: "Left: five theories counterclockwise from the right: IIA, IIB, I, heterotic SO(32), heterotic E₈×E₈. Right: the Type IIA circle.",
    inspector: <details><summary>Conditional relationships</summary>
      <ul>
        <li>Type IIA ↔ Type IIB by circle T-duality.</li>
        <li>Type I ↔ heterotic SO(32) by strong/weak coupling duality.</li>
        <li>Type IIB has a self-duality that acts on its coupling and axion.</li>
        <li>Type IIA ↔ M-theory on a circle. The E₈×E₈ heterotic relation uses an interval.</li>
      </ul>
      <p>Here 11D means ten spatial coordinates and one time coordinate. Eleven-dimensional supergravity is a low-energy limit. The drawing is an artistic analogy for theoretical relations.</p>
    </details>,
  };
});
