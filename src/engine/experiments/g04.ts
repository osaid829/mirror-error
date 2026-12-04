import { WORLD_IDENTITIES } from "../immersion/identity";
import { experiment } from "./model";
import { IVORY, VIOLET } from "./lab";
import { properTime } from "../math/experimentMath";
import { number } from "./Panel";

export const load = experiment(stage => {
  const axes = stage.lines(stage.first, 2, IVORY, .45);
  const cone = stage.lines(stage.first, 4, IVORY, .5);
  const reference = stage.lines(stage.first, 1, IVORY);
  const moving = stage.lines(stage.first, 1, VIOLET);
  const referenceBar = stage.lines(stage.second, 1, IVORY);
  const movingBar = stage.lines(stage.second, 1, VIOLET);
  axes.set([[[-1.4, 0, 0], [1.4, 0, 0]], [[0, -1.4, 0], [0, 1.4, 0]]]);
  cone.set([[[0,0,0],[1.15,1.15,0]], [[0,0,0],[-1.15,1.15,0]], [[0,0,0],[1.15,-1.15,0]], [[0,0,0],[-1.15,-1.15,0]]]);
  reference.set([[[0,0,.02],[0,1.15,.02]]]);
  referenceBar.set([[[-1,.38,0],[1,.38,0]]]);
  return {
    activity: {
      question: "At 0.6c, how much proper time passes during 10 coordinate seconds?",
      choices: ["8 seconds", "10 seconds", "12.5 seconds"], answer: 0,
      explanation: "A moving inertial clock records elapsed proper time along its own worldline. At β = 0.6 its Lorentz factor is 1.25.",
      equation: WORLD_IDENTITIES.G04.equation,
      source: "Scientific Codex G04. Special relativity in flat spacetime. The diagram uses x and ct in light-seconds. The two displayed paths start together and have different endpoints.",
    },
    parameters: [{ id: "relative-speed", label: "Speed β = v/c", min: 0, max: .99, step: .01, initial: .3 }],
    apply([beta]) {
      const elapsed = properTime(10, beta);
      moving.set([[[0,0,.04],[beta * 1.15,1.15,.04]]]);
      movingBar.set([[[-1,-.32,0],[-1 + elapsed * .2,-.32,0]]]);
      return ["Coordinate interval: 10 s", `Moving clock: ${number(elapsed)} s · γ = ${number(10 / elapsed)}`];
    },
    key: "Left: flat-spacetime light cone and inertial worldlines. Right: recorded intervals on a common scale.",
  };
});
