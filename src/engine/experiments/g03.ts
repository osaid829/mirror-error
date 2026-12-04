import { WORLD_IDENTITIES } from "../immersion/identity";
import { SphereGeometry } from "three";
import { buildNCube } from "../math/ncube";
import { cubeEdges, experiment } from "./model";
import { IVORY, MERCURY, VIOLET, type Point } from "./lab";
import { number } from "./Panel";

export const load = experiment(stage => {
  const cube = buildNCube(3, .8);
  const projectedBox = buildNCube(3, 1.5);
  const outline = stage.lines(stage.first, 12, MERCURY);
  outline.set(cubeEdges(cube.vertices.map(([x,y,z]): Point => [x,y,z]), cube.edges));
  const depth = stage.lines(stage.first, 1, VIOLET);
  depth.set([[[.45, .65, -.8], [.45, .65, .8]]]);
  stage.mesh(stage.first, new SphereGeometry(.088, 12, 8), IVORY).position.set(.45, .65, -.8);
  stage.mesh(stage.first, new SphereGeometry(.088, 12, 8), VIOLET).position.set(.45, .65, .8);
  const plane = stage.lines(stage.second, 12, MERCURY, .61);
  const a = stage.mesh(stage.second, new SphereGeometry(.085, 12, 8), IVORY, .72);
  const b = stage.mesh(stage.second, new SphereGeometry(.051, 12, 8), VIOLET);
  stage.first.rotation.x = .30;
  return {
    activity: {
      question: "Can two separate 3D points produce the same shadow point?",
      choices: ["Yes", "No"], answer: 0,
      explanation: "With the whole z direction dropped, points that share x and y overlap. Perspective generally weights them differently by depth.",
      equation: WORLD_IDENTITIES.G03.equation,
      source: "Scientific Codex G03. The example points are (1, 2, 0) and (1, 2, 3). Their separation is 3 normalized units. Both views use an explicitly defined projection.",
    },
    parameters: [
      { id: "projection", label: "Projection", options: ["Orthographic", "Perspective"], initial: 0 },
      { id: "view-angle", label: "View angle", min: -50, max: 50, step: 1, initial: 0 },
    ],
    apply([mode, angle]) {
      const theta = angle * Math.PI / 180;
      const projection = (x: number, y: number, z: number, centerZ: number): Point => {
        const relative = z - centerZ;
        const viewX = x * Math.cos(theta) + relative * Math.sin(theta);
        const viewZ = -x * Math.sin(theta) + relative * Math.cos(theta) + centerZ;
        const scale = mode ? 6 / (6 - viewZ) : 1;
        return [viewX * scale, y * scale, 0];
      };
      const visual = (p: Point): Point => [p[0] * .55 - .12, p[1] * .55 - .42, p[2]];
      const p1 = projection(1, 2, 0, 1.5), p2 = projection(1, 2, 3, 1.5);
      const place1 = visual(p1), place2 = visual(p2);
      a.position.set(...place1);
      b.position.set(place2[0], place2[1], .04);
      stage.first.rotation.y = -.31 + theta;
      plane.set(cubeEdges(projectedBox.vertices.map(([x,y,z]) => visual(projection(x, y + 1, z + 1.5, 1.5))), projectedBox.edges));
      return [`True separation: 3 units`, `Shadow A (${number(p1[0])}, ${number(p1[1])}) · B (${number(p2[0])}, ${number(p2[1])})`];
    },
    key: "Left: spatial diagram with depth markers. Right: the projected coordinates, at a common display scale.",
  };
});
