import { WORLD_IDENTITIES } from "../immersion/identity";
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, PointsMaterial, SphereGeometry } from "three";
import { experiment } from "./model";
import { IVORY, VIOLET, type Point, type Segment } from "./lab";
import { e8Roots } from "../math/experimentMath";
import { number } from "./Panel";

export const load = experiment(stage => {
  const roots = e8Roots();
  const positions = new BufferAttribute(new Float32Array(roots.length * 3), 3).setUsage(DynamicDrawUsage);
  const geometry = stage.own(new BufferGeometry().setAttribute("position", positions));
  const cloud = new Points(geometry, stage.own(new PointsMaterial({
    color: IVORY, size: 2.6, sizeAttenuation: false, fog: false, toneMapped: false,
  })));
  cloud.frustumCulled = false;
  stage.first.add(cloud);
  const links = stage.lines(stage.second, 240, VIOLET, .77);
  const point = stage.mesh(stage.first, new SphereGeometry(.062, 12, 8), VIOLET);
  const reference = stage.mesh(stage.second, new SphereGeometry(.054, 12, 8), IVORY);
  const zero: Point = [0, 0, 0];
  return {
    activity: {
      question: "Do all 240 E₈ roots have the same length in eight dimensions?",
      choices: ["Yes", "No"], answer: 0,
      explanation: "Every root has squared length two. An orthogonal rotation in eight dimensions preserves that length. Its three-coordinate shadow can change.",
      equation: WORLD_IDENTITIES.G09.equation,
      source: "Scientific Codex G09. The display rotates coordinate planes (1,4), (2,5), (3,7) and retains coordinates 1–3. Neighbor lines identify roots whose original inner product with the selected root is one.",
    },
    parameters: [
      { id: "projection-angle", label: "Projection angle", min: 0, max: 180, step: 1, initial: 32 },
      { id: "selected-root", label: "Selected root", min: 0, max: 239, step: 1, initial: 0 },
    ],
    apply([angle, selected]) {
      const theta = angle * Math.PI / 180;
      const c = Math.cos(theta), s = Math.sin(theta);
      const visible: Point[] = roots.map(v => [v[0] * c - v[3] * s, v[1] * c - v[4] * s, v[2] * c - v[6] * s]);
      const anchor = visible[selected];
      const root = roots[selected];
      visible.forEach(([x, y, z], index) => positions.setXYZ(index, x, y, z));
      positions.needsUpdate = true;
      point.position.set(...anchor);
      reference.position.set(...anchor);
      const related: Segment[] = [];
      roots.forEach((other, index) => {
        if (root.reduce((sum, value, axis) => sum + value * other[axis], 0) === 1) related.push([anchor, visible[index]]);
      });
      links.set([[zero, anchor], ...related]);
      return [`${roots.length} roots · ${related.length} neighbors at inner product 1`,
        `True length: ${number(Math.hypot(...root), 5)} · shadow length: ${number(Math.hypot(...anchor), 5)}`];
    },
    key: "Left: all projected roots. Right: neighbors of the selected root. Overlapping shadows can hide distinct roots.",
  };
});
