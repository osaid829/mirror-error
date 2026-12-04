import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ExperimentStatus } from "./engine/HeroScene";
import type { ViewCommand } from "./engine/immersion/camera";
import { WORLD_IDENTITIES } from "./engine/immersion/identity";
import { ExperimentVisualCue, InvestigationCompletion } from "./engine/experiments/Panel";
import type { ExperimentInstrument } from "./engine/experiments/instrument";
import type { VisualCue } from "./engine/immersion/cinematic/effect";
import "./experiment.css";

const observationPrompts: Readonly<Partial<Record<string, string>>> = {
  G02: "Which slice is wider, at h = 0.35 or h = 0.80?",
  G04: "Change relative speed. The black-hole scenery is an artistic interpretation.",
  G06: "Compare two shadows that retain different coordinates.",
  G07: "Change a hidden coordinate and watch the three-ball section.",
  G09: "Left shows the projected roots. Right shows the selected root’s neighbors.",
  G10: "Change the radius and compare the original and dual contributions.",
  G11: "Change coupling to measure the Type IIA circle.",
};

export function ExperimentOverlay({ status, back, lost, anomaly, plaque, onLost, step, migrate, move, cue, guided, guidedHint, onComplete, echoReveal }: {
  status: Exclude<ExperimentStatus, { kind: "idle" | "error" }>;
  back: () => void;
  guided: boolean;
  guidedHint?: { title: string; actionLabel: string; onAction(): void } | null;
  onComplete: () => void;
  echoReveal: boolean;
  lost: boolean;
  anomaly: boolean;
  plaque: React.RefObject<HTMLDivElement | null>;
  onLost: (open: boolean) => void;
  step: (direction: -1 | 1) => void;
  migrate: () => void;
  move: (command: ViewCommand) => void;
  cue: (kind: VisualCue, value?: number) => void;
}) {
  const [controlsOpen, setControlsOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const prompt = useRef<HTMLParagraphElement>(null);
  const lostButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setControlsOpen(false);
    heading.current?.focus({ preventScroll: true });
  }, [status.kind, status.gate.id]);
  useEffect(() => { if (lost) prompt.current?.focus({ preventScroll: true }); }, [lost]);
  const { gate } = status;
  const active = status.kind === "active";
  const investigationPrompt = observationPrompts[gate.id] ?? (guided ? "Drag a marked object to investigate." : undefined);
  const Panel = active ? status.experiment.Panel : undefined;
  const direct = !active && status.direct;
  const instrument = active ? status.experiment.instrument : undefined;
  const handles = active ? status.experiment.handles : undefined;
  return <section className="experiment" data-experiment={gate.id} data-experiment-state={status.kind}
    aria-labelledby="experiment-heading" data-nexus-ui="">
    <div ref={plaque} className="dimension-equation" aria-hidden="true" hidden={!active}>
      <span className="dimension-formula">{WORLD_IDENTITIES[gate.id].equation}</span>
      {instrument && !controlsOpen && <LiveObservation instrument={instrument} gateId={gate.id} />}
    </div>
    {handles?.map(handle => <div key={handle.id} className="science-handle" data-science-handle={handle.id} hidden aria-hidden="true">
      <i/><span>{handle.label} <b>{handle.axis === "y" ? "↕" : "↔"}</b></span>
    </div>)}
    {instrument && !controlsOpen && <LiveObservation instrument={instrument} gateId={gate.id} accessible />}
    <div className="experiment-sheet" data-open={controlsOpen}>
      <header>
        <p>{gate.id} · {gate.classification}</p>
        <h2 id="experiment-heading" tabIndex={-1} ref={heading}>{gate.name}</h2>
        {guidedHint && <p className="experiment-guided-route" role="status">
          <span aria-hidden="true">GUIDED JOURNEY · 3 / 4</span> {guidedHint.title}
          <button type="button" className="nexus-button" onClick={guidedHint.onAction}>{guidedHint.actionLabel}</button>
        </p>}
      </header>
      {echoReveal && active && status.experiment.activity && <details className="experiment-reveal" open>
        <summary>ECHO revealed the equation</summary>
        <code>{status.experiment.activity.equation}</code>
        <p>{status.experiment.activity.explanation}</p>
      </details>}
      {active && !controlsOpen && investigationPrompt && <p className="experiment-guide">{investigationPrompt}</p>}
      {Panel && <div className="experiment-body" id="experiment-controls-body" hidden={!controlsOpen}>
        {gate.id === "G11" && <p className="experiment-key">Reveal the equation to see an artistic convergence. The computed circle holds its current radius.</p>}
        <InvestigationCompletion.Provider value={onComplete}><ExperimentVisualCue.Provider value={cue}><Panel /></ExperimentVisualCue.Provider></InvestigationCompletion.Provider>
      </div>}
      {!active && <p role="status">{direct ? "Crossing between dimensions…" :
        status.kind === "approach" ? "Approaching gateway…" : "Loading experiment…"}</p>}
      <div className="experiment-actions">
        {Panel && <button type="button" className="nexus-button experiment-manual" aria-expanded={controlsOpen}
          aria-controls="experiment-controls-body" onClick={() => setControlsOpen(value => !value)}>
          {controlsOpen ? "Close controls" : gate.id === "G02" ? "Investigate the slice" : "Controls & notes"}
        </button>}
        <button className="nexus-button experiment-exit" type="button" onClick={back}>
          {active ? "Return to Nexus" : "Cancel entry"}
        </button>
      </div>
    </div>
    {active && <>
      <details className="dimension-view">
        <summary className="nexus-button">Explore view</summary>
        <div className="dimension-view-controls">
          <p>Drag to look. Use arrows to look and W A S D to move.</p>
          <div role="group" aria-label="Move viewpoint">
            <button type="button" onClick={() => move("left")} aria-label="Move left">←</button>
            <button type="button" onClick={() => move("forward")} aria-label="Move forward">↑</button>
            <button type="button" onClick={() => move("back")} aria-label="Move back">↓</button>
            <button type="button" onClick={() => move("right")} aria-label="Move right">→</button>
          </div>
          <div role="group" aria-label="Look and reset">
            <button type="button" onClick={() => move("look-left")} aria-label="Look left">↶</button>
            <button type="button" onClick={() => move("home")}>Reset view</button>
            <button type="button" onClick={() => move("look-right")} aria-label="Look right">↷</button>
          </div>
        </div>
      </details>
      <nav className="dimension-route" aria-label="Dimensional navigation">
        <button type="button" className="nexus-button" onClick={() => step(-1)} aria-label="Previous dimension">← Previous</button>
        <button type="button" ref={lostButton} className="nexus-button dimension-lost-trigger"
          onClick={() => onLost(true)} aria-expanded={lost} aria-controls="dimension-lost"
          data-anomaly={anomaly}>{gate.id === "G11" ? "Transmigrate" : anomaly ? "Anomalous doorway" : "Lost?"}</button>
        {gate.id !== "G11" && <button type="button" className="nexus-button" onClick={() => step(1)} aria-label="Next dimension">Next →</button>}
      </nav>
      {lost && <div className="dimension-lost" id="dimension-lost">
        <p tabIndex={-1} ref={prompt}>Are you lost? I can return you to the Nexus, or we can go further.</p>
        <div>
          <button type="button" className="nexus-button" onClick={back}>Nexus</button>
          <button type="button" className="nexus-button dimension-confirm" onClick={migrate}>Go further</button>
          <button type="button" className="nexus-button" onClick={() => {
            onLost(false);
            lostButton.current?.focus({ preventScroll: true });
          }}>Stay</button>
        </div>
      </div>}
    </>}
  </section>;
}

function LiveObservation({ instrument, gateId, accessible = false }: { instrument: ExperimentInstrument; gateId: string; accessible?: boolean }) {
  const { readouts } = useSyncExternalStore(instrument.subscribe, instrument.getSnapshot);
  if (accessible) return <p className="sr-only" role="status">{readouts.join(". ")}</p>;
  const visible = gateId === "G10" ? readouts.filter((_, index) => index === 1 || index === 3) : readouts.slice(0, 2);
  return <div className="dimension-readout">{visible.map((line, index) => <span key={index}>{line}</span>)}</div>;
}
