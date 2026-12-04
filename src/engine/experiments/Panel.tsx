import { createContext, useEffect, useContext, useId, useState, type ReactNode } from "react";

import type { VisualCue } from "../immersion/cinematic/effect";

export const ExperimentVisualCue = createContext<(cue: VisualCue, value?: number) => void>(() => {});

export const InvestigationCompletion = createContext<() => void>(() => {});

export const number = (value: number, digits = 4) => Number(value.toFixed(digits)).toString();

export interface Activity {
  question: string;
  choices: readonly string[];
  answer: number;
  explanation: string;
  equation: string;
  source: string;
}

export function Investigation({ activity, children, interacted = false }: { activity: Activity; children: ReactNode; interacted?: boolean }) {
  const [prediction, setPrediction] = useState<number | null>(null);
  const [manipulated, setManipulated] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const group = useId();
  const cue = useContext(ExperimentVisualCue);
  const onComplete = useContext(InvestigationCompletion);
  const complete = revealed && prediction !== null && (manipulated || interacted);
  useEffect(() => { if (complete) onComplete(); }, [complete, onComplete]);
  return <>
    <fieldset className="experiment-predict" disabled={revealed}>
      <legend>{activity.question}</legend>
      {activity.choices.map((choice, index) => (
        <label key={choice}><input name={group} type="radio" checked={prediction === index}
          onChange={() => setPrediction(index)} /> {choice}</label>
      ))}
    </fieldset>
    <div className="experiment-controls" onChange={() => { setManipulated(true); cue("manipulate"); }}>{children}</div>
    <button className="nexus-button" type="button" aria-expanded={revealed} onClick={() => {
      if (!revealed) cue("reveal");
      setRevealed(!revealed);
    }}>
      {revealed ? "Hide explanation" : "Reveal explanation"}
    </button>
    {revealed && <div className="experiment-reveal" role="status">
      {prediction !== null && <strong>{prediction === activity.answer ? "Prediction matched." :
        `Expected: ${activity.choices[activity.answer]}.`}</strong>}
      <p>{activity.explanation}</p>
      <code>{activity.equation}</code>
      {prediction !== null && (manipulated || interacted) && <p className="experiment-complete">Investigation complete</p>}
    </div>}
    <details><summary>Model and source</summary><p>{activity.source}</p></details>
  </>;
}

export function Slider({ label, value, min, max, step, change }: {
  label: string; value: number; min: number; max: number; step: number; change: (value: number) => void;
}) {
  const id = useId();
  return <div className="experiment-slider">
    <label htmlFor={id}>{label}</label><output htmlFor={id}>{number(value)}</output>
    <input id={id} type="range" value={value} min={min} max={max} step={step}
      onChange={event => change(event.currentTarget.valueAsNumber)} />
  </div>;
}
