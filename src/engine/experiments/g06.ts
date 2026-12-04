import { WORLD_IDENTITIES } from "../immersion/identity";
import { SphereGeometry } from "three";
import { buildNCube } from "../math/ncube";
import { cubeEdges, experiment } from "./model";
import { IVORY, VIOLET, type Point } from "./lab";

export const load = experiment(stage => {
  const cube = buildNCube(5);
  const a = stage.lines(stage.first, 80, IVORY, .69);
  const b = stage.lines(stage.second, 80, VIOLET, .69);
  const aMarker = stage.mesh(stage.first, new SphereGeometry(.074, 12, 8), IVORY);
  const bMarker = stage.mesh(stage.second, new SphereGeometry(.074, 12, 8), VIOLET);
  const select = (columns: number[]): Point[] => cube.vertices.map(p => [p[columns[0]], p[columns[1]], p[columns[2]]]);
  const viewA = select([0, 1, 2]);
  const views = [select([0, 3, 4]), select([1, 2, 4])];
  a.set(cubeEdges(viewA, cube.edges));
  stage.first.rotation.set(.29, .45, 0);
  stage.second.rotation.set(.29, -.45, 0);
  return {
    activity: {
      question: "Can a hidden coordinate leave one of two shadows unchanged?",
      choices: ["Yes", "No"], answer: 0,
      explanation: "Each projection keeps specific original coordinates. The two default projections together contain all five coordinates when vertex correspondence is known.",
      equation: WORLD_IDENTITIES.G06.equation,
      source: "Scientific Codex G06. Both views are exact coordinate selections of the same five-cube. A matching ID denotes the same original vertex.",
    },
    parameters: [
      { id: "vertex-id", label: "Vertex ID", min: 0, max: 31, step: 1, initial: 21 },
      { id: "right-projection", label: "Right projection", options: ["X₁ X₄ X₅", "X₂ X₃ X₅"], initial: 0 },
    ],
    apply([id, mode]) {
      const viewB = views[mode];
      b.set(cubeEdges(viewB, cube.edges));
      aMarker.position.set(...viewA[id]);
      bMarker.position.set(...viewB[id]);
      return [`${cube.vertices.length} vertices · ${cube.edges.length} edges`, `Vertex ${id}: (${cube.vertices[id].join(", ")})`,
        `A (${viewA[id].join(", ")}) · B (${viewB[id].join(", ")})`];
    },
    key: "Left: projection A. Right: projection B. Bright markers identify corresponding vertices.",
  };
});
