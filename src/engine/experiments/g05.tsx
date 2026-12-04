import { WORLD_IDENTITIES } from "../immersion/identity";
import { SphereGeometry, WireframeGeometry, LineSegments, LineBasicMaterial } from "three";
import { ballSection } from "../math/ballSection";
import { buildNCube, buildCubicCells } from "../math/ncube";
import { rotatePoint, PLANES } from "../math/rotation4d";
import { projectOrthographic } from "../math/projection";
import { cubeEdges, experiment } from "./model";
import { IVORY, VIOLET, type Point } from "./lab";
import { number } from "./Panel";

export const load = experiment(stage => {
  const cube = buildNCube(4);
  const cells = buildCubicCells(4);
  const left = stage.rods(stage.first, 32, IVORY, .012);
  const right = stage.rods(stage.second, 32, VIOLET, .012);
  const sphere = new SphereGeometry(1, 24, 16);
  const wire = stage.own(new WireframeGeometry(sphere));
  sphere.dispose();
  const ball = new LineSegments(wire, stage.own(new LineBasicMaterial({ color: VIOLET, fog: false, toneMapped: false })));
  stage.second.add(ball);
  const point = stage.mesh(stage.second, new SphereGeometry(.035, 10, 8), VIOLET);
  stage.first.rotation.set(0.25, -0.36, 0);
  stage.second.rotation.set(0.20, 0.32, 0);
  return {
    activity: {
      question: "Does XW rotation change true tesseract edge lengths?",
      choices: ["No", "Yes"], answer: 0,
      explanation: "The four-dimensional rotation preserves distance. Projection can shorten or collapse a visible edge.",
      equation: WORLD_IDENTITIES.G05.equation,
      source: "Scientific Codex G05. Points rotate in the original coordinates before projection. The alternate exact section uses a unit four-ball.",
    },
    handles: [{ index: 1, anchor: left.object, label: "Rotate the tesseract" }],
    parameters: [
      { id: "rotation-plane", label: "Rotation plane", options: PLANES.map(plane => plane.toUpperCase()), initial: 2 },
      { id: "rotation-degrees", label: "Rotation in degrees", min: 0, max: 360, step: 1, initial: 24 },
      { id: "right-view", label: "Right view", options: ["WYZ shadow", "Four-ball section"], initial: 0 },
      { id: "four-ball-cut", label: "Four-ball cut w", min: -1.2, max: 1.2, step: .01, initial: .35 },
    ],
    apply([plane, angle, mode, offset]) {
      const points = cube.vertices.map(vertex => rotatePoint(vertex, { [PLANES[plane]]: angle * Math.PI / 180 }));
      const xyz = points.map(projectOrthographic);
      const wyz: Point[] = points.map(vertex => [vertex[3], vertex[1], vertex[2]]);
      left.set(cubeEdges(xyz, cube.edges));
      right.set(cubeEdges(wyz, cube.edges));
      right.object.visible = mode === 0;
      const section = ballSection(4, 1, [offset]);
      ball.visible = mode === 1 && section.kind === "section";
      point.visible = mode === 1 && section.kind === "point";
      if (section.kind === "section") ball.scale.setScalar(section.radius);
      const [a, b] = cube.edges[0];
      const trueLength = Math.hypot(...points[a].map((value, i) => value - points[b][i]));
      const shadow = Math.hypot(...xyz[a].map((value, i) => value - xyz[b][i]));
      return [`16 vertices · 32 edges · ${cells.length} cubic cells`,
        `Edge 0–1 · 4D length ${number(trueLength)} · XYZ shadow ${number(shadow)}`,
        mode ? section.kind === "empty" ? "No four-ball intersection" : `Four-ball section radius ${number(section.radius ?? 0)}` : "Right view drops X and retains W."];
    },
    key: "Left: XYZ shadow. Right: a second shadow or the exact section of a separate four-ball.",
  };
});
