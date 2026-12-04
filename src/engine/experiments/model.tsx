import { useContext, useSyncExternalStore, type ReactNode } from "react";
import type { GateLoader } from "../HeroScene";
import { ExperimentVisualCue, Investigation, Slider, type Activity } from "./Panel";
import type { Object3D } from "three";
import { createInstrument, scienceHandle, type Parameter, type ScienceHandle } from "./instrument";
import type { VisualCue } from "../immersion/cinematic/effect";
import { lab, type Point, type Segment } from "./lab";

interface Model {
  activity: Activity;
  parameters: readonly Parameter[];
  apply(values: readonly number[]): readonly string[];
  key: string;
  inspector?: ReactNode;
  handles?: readonly { index: number; anchor: Object3D; label: string; axis?: ScienceHandle["axis"] }[];
  sceneryCue?(values: readonly number[]): [kind: VisualCue, value: number];
}

export function experiment(create: (stage: ReturnType<typeof lab>) => Model): GateLoader {
  return async (gate, signal) => {
    const stage = lab(signal);
    try {
      const model = create(stage);
      stage.group.name = gate.name;
      const instrument = createInstrument(model.parameters, model.apply);
      const primary = model.parameters.findIndex(parameter => !("options" in parameter));
      const handleSpecs = model.handles ?? [{ index: primary, anchor: stage.first, label: model.parameters[primary]?.label ?? "" }];
      const handles = handleSpecs.flatMap(({ index, anchor, label, axis }) => {
        const parameter = model.parameters[index];
        return parameter && !("options" in parameter) ? [scienceHandle(anchor, instrument, index, parameter, label, axis)] : [];
      });
      const sceneryCue = () => model.sceneryCue?.(instrument.getSnapshot().values);
      signal.throwIfAborted();
      return {
        group: stage.group, layout: stage.layout, dispose: stage.dispose, instrument, parameters: model.parameters, activity: model.activity, handles, sceneryCue,
        Panel() {
          const cue = useContext(ExperimentVisualCue);
          const view = useSyncExternalStore(instrument.subscribe, instrument.getSnapshot);
          const change = (index: number, value: number) => {
            if (!instrument.set(index, value)) return;
            const scenery = sceneryCue();
            if (scenery) cue(...scenery);
          };
          return <Investigation activity={model.activity} interacted={view.changed}>
            {model.parameters.map((parameter, index) => "options" in parameter
              ? <label className="experiment-select" key={parameter.label}>{parameter.label}
                <select value={view.values[index]} onChange={event => change(index, Number(event.currentTarget.value))}>
                  {parameter.options.map((option, optionIndex) => <option key={option} value={optionIndex}>{option}</option>)}
                </select>
              </label>
              : <Slider key={parameter.label} {...parameter} value={view.values[index]} change={value => change(index, value)} />)}
            <div className="experiment-readout" aria-live="polite">{view.readouts.map((line, index) => <p key={index}>{line}</p>)}</div>
            <p className="experiment-key">{model.key}</p>
            {model.inspector}
          </Investigation>;
        },
      };
    } catch (error) {
      stage.dispose();
      throw error;
    }
  };
}

export function cubeEdges(points: readonly Point[], edges: ReadonlyArray<readonly [number, number]>): Segment[] {
  return edges.map(([a, b]) => [points[a], points[b]]);
}
