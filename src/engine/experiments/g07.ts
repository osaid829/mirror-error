import { WORLD_IDENTITIES } from "../immersion/identity";
import { SphereGeometry, WireframeGeometry, LineBasicMaterial, LineSegments } from "three";
import { ballSection } from "../math/ballSection";
import { experiment } from "./model";
import { IVORY, VIOLET } from "./lab";
import { number } from "./Panel";

export const load = experiment(stage => {
  const spokes = stage.lines(stage.first, 3, IVORY, .46);
  const displacement = stage.lines(stage.first, 3, VIOLET);
  const unit = new SphereGeometry(1, 24, 16);
  const wire = stage.own(new WireframeGeometry(unit));
  unit.dispose();
  const section = new LineSegments(wire, stage.own(new LineBasicMaterial({color: VIOLET, fog: false, toneMapped: false})));
  const boundary = stage.mesh(stage.second, new SphereGeometry(1, 24, 16), VIOLET, .18);
  const point = stage.mesh(stage.second, new SphereGeometry(.037, 10, 8), VIOLET);
  stage.second.add(section);
  stage.second.rotation.set(.25, .44, 0);
  spokes.set([[[-1.3,.75,0],[1.3,.75,0]], [[-1.3,0,0],[1.3,0,0]], [[-1.3,-.75,0],[1.3,-.75,0]]]);
  return {
    activity: {
      question: "As the hidden-coordinate offset grows, how does the section change?",
      choices: ["It shrinks", "It grows", "It stays fixed"], answer: 0,
      explanation: "The fixed coordinates spend part of the squared radius. When their norm reaches one, the section is a point.",
      equation: WORLD_IDENTITIES.G07.equation,
      source: "Scientific Codex G07. Fix three coordinates of a unit six-ball. Remaining coordinates define a three-ball, a point, or an empty set. The left coordinate diagram is schematic.",
    },
    parameters: [
      { id: "h4", label: "Fixed coordinate h₄", min: -1.2, max: 1.2, step: .05, initial: .3 },
      { id: "h5", label: "Fixed coordinate h₅", min: -1.2, max: 1.2, step: .05, initial: .4 },
      { id: "h6", label: "Fixed coordinate h₆", min: -1.2, max: 1.2, step: .05, initial: .5 },
    ],
    apply(values) {
      const result = ballSection(6, 1, values);
      section.visible = boundary.visible = result.kind === "section";
      point.visible = result.kind === "point";
      if (result.kind === "section") {
        section.scale.setScalar(result.radius);
        boundary.scale.copy(section.scale);
      }
      displacement.set(values.map((h, i) => [[0,.75 - i * .75,.02], [h,.75 - i * .75,.02]]));
      return [`Offset norm: ${number(Math.hypot(...values), 5)}`,
        result.kind === "section" ? `Three-ball section radius ${number(result.radius, 5)}` : result.kind === "point" ? "Tangent point" : "No intersection"];
    },
    key: "Left: three fixed-coordinate rulers. Right: the exact section, shown by its boundary.",
  };
});
