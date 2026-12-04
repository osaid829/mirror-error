import { WORLD_IDENTITIES } from "../immersion/identity";
import { buildNCube } from "../math/ncube";
import { cubeEdges, experiment } from "./model";
import { IVORY, VIOLET, type Point } from "./lab";

export const load = experiment(stage => {
  const base = stage.lines(stage.first, 1024, IVORY, .56);
  const highlighted = stage.rods(stage.second, 128, VIOLET, .007);
  const cubes = [5, 6, 7, 8].map(dimension => buildNCube(dimension));
  const pointSets = cubes.map(cube => cube.vertices.map((p): Point => {
    const axis = (index: number) => p.reduce((sum, v, i) =>
      i % 3 === index ? sum + v * (.48 ** Math.floor(i / 3)) : sum, 0) * .63;
    return [axis(0), axis(1), axis(2)];
  }));
  stage.first.rotation.set(.35, -.44, 0);
  stage.second.rotation.copy(stage.first.rotation);
  return {
    activity: {
      question: "How many vertices does a seven-cube have?",
      choices: ["128", "64", "448"], answer: 0,
      explanation: "Each added coordinate doubles the vertices. Each vertex joins n others, and every edge is counted twice from its endpoints.",
      equation: WORLD_IDENTITIES.G08.equation,
      source: "Scientific Codex G08. Vertices differ by one coordinate bit along each edge. The display is a fixed weighted projection into three axes.",
    },
    parameters: [
      { id: "cube-dimension", label: "Cube dimension", options: ["5", "6", "7", "8"], initial: 1 },
      { id: "edge-coordinate", label: "Edge coordinate to isolate", min: 1, max: 8, step: 1, initial: 1 },
    ],
    apply([dimension, coordinate]) {
      const cube = cubes[dimension], points = pointSets[dimension];
      const bit = 1 << (coordinate - 1);
      const subset = cube.edges.filter(([a, b]) => (a ^ b) === bit);
      base.set(cubeEdges(points, cube.edges));
      highlighted.set(cubeEdges(points, subset));
      return [`${cube.dimension}-cube · ${cube.vertices.length} vertices · ${cube.edges.length} edges`,
        subset.length ? `Coordinate ${coordinate}: ${subset.length} edges` : `Coordinate ${coordinate} is outside this cube.`,
        `${cube.dimension * (cube.dimension - 1) / 2} coordinate planes`];
    },
    sceneryCue: ([dimension, coordinate]) => ["edge-family", coordinate <= cubes[dimension].dimension ? coordinate : 0],
    key: "Left: all adjacency edges. Right: one coordinate-bit family at the same projection.",
  };
});
