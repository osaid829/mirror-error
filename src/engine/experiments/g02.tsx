import { WORLD_IDENTITIES } from "../immersion/identity";
import { useSyncExternalStore } from "react";
import { CircleGeometry, PlaneGeometry, SphereGeometry, WireframeGeometry, LineSegments, LineBasicMaterial } from "three";
import { ballSection } from "../math/ballSection";
import type { GateLoader } from "../HeroScene";
import { Investigation, Slider, number } from "./Panel";
import { createInstrument, scienceHandle } from "./instrument";
import { IVORY, MERCURY, VIOLET, lab, loop } from "./lab";

const PREDICTION_HEIGHT = 0.35;
const COMPARISON_HEIGHT = 0.80;
const heightParameter = { id: "plane-height", label: "Plane height h", min: -1.2, max: 1.2, step: 0.01, initial: PREDICTION_HEIGHT };

const flatlandActivity = {
  question: "Which slice has the larger radius?",
  choices: ["h = 0.35", "Both equal", "h = 0.80"], answer: 0,
  explanation: "At h = 0.35 the radius is about 0.93675. At h = 0.80 it is 0.6. As the plane moves farther from the center, the disk shrinks. At h = 1 it touches the ball at a single point.",
  equation: WORLD_IDENTITIES.G02.equation,
  source: "Scientific Codex G02. Substitute z = h into the unit solid-ball inequality. Flatland is a literary analogy.",
};

export const load: GateLoader = async (_gate, signal) => {
  const stage = lab(signal);
  try {
    stage.first.rotation.set(-0.54, 0.43, 0);
    const ball = new SphereGeometry(1, 32, 20);
    stage.mesh(stage.first, ball, MERCURY, 0.12);
    const wire = stage.own(new WireframeGeometry(ball));
    const wireMaterial = stage.own(new LineBasicMaterial({ color: MERCURY, fog: false, transparent: true, opacity: 0.3 }));
    stage.first.add(new LineSegments(wire, wireMaterial));
    const plane = stage.mesh(stage.first, new PlaneGeometry(2.7, 2.7), VIOLET, 0.15);
    const fill = stage.mesh(stage.first, new CircleGeometry(1, 48), VIOLET, 0.63);
    const intersection = stage.lines(stage.first, 48, IVORY);
    const disk = stage.mesh(stage.second, new CircleGeometry(1, 48), VIOLET, 0.61);
    const rim = stage.lines(stage.second, 48, IVORY);
    rim.set(loop(1, 0.01));
    const point = stage.mesh(stage.second, new SphereGeometry(0.036, 12, 8), IVORY);
    const tangent = stage.mesh(stage.first, new SphereGeometry(0.036, 12, 8), IVORY);

    function apply(height: number) {
      const section = ballSection(3, 1, [height]);
      plane.position.z = height;
      tangent.position.z = height;
      point.visible = tangent.visible = section.kind === "point";
      disk.visible = rim.object.visible = fill.visible = section.kind === "section";
      fill.position.z = height + 0.002;
      if (section.kind === "section") {
        disk.scale.setScalar(section.radius);
        fill.scale.setScalar(section.radius);
        rim.object.scale.setScalar(section.radius);
        intersection.set(loop(section.radius, height + 0.004));
      } else intersection.set([]);
      const result = section.kind === "section" ? `Disk radius ${number(section.radius, 5)}` :
        section.kind === "point" ? "Tangent point · radius 0" : "No intersection";
      return [`Live slice · h = ${number(height, 2)}`, result];
    }
    const instrument = createInstrument([heightParameter], ([height]) => apply(height));
    const handles = [scienceHandle(plane, instrument, 0, heightParameter, "Move the slicing plane", "y")];
    signal.throwIfAborted();
    return {
      group: stage.group, layout: stage.layout,
      dispose: stage.dispose, instrument, parameters: [heightParameter], handles,
      activity: flatlandActivity,
      Panel() {
        const { values: [height], readouts, changed } = useSyncExternalStore(instrument.subscribe, instrument.getSnapshot);
        return <Investigation interacted={changed} activity={flatlandActivity}>
          <Slider {...heightParameter} value={height} change={value => instrument.set(0, value)} />
          <p className="slice-result" role="status"><span>{readouts[0]}</span>{readouts[1]}</p>
          <div className="slice-compare">
            <button type="button" className="nexus-button"
              onClick={() => instrument.set(0, PREDICTION_HEIGHT)}>Set h = 0.35</button>
            <button type="button" className="nexus-button"
              onClick={() => instrument.set(0, COMPARISON_HEIGHT)}>Compare at h = 0.80</button>
            <button type="button" className="nexus-button" onClick={() => instrument.set(0, 1)}>Try the tangent</button>
          </div>
          <p className="experiment-key">Left shows the ball and cutting plane. Right shows the section face on.</p>
        </Investigation>;
      },
    };
  } catch (error) {
    stage.dispose();
    throw error;
  }
};
