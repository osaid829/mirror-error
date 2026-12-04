import type { GuidedProgress } from "./guidedState";

/**
 * The guided journey renders inside surfaces that already exist (the Nexus
 * heading and the entry block). Every button maps to an existing scene command.
 */
export function GuidedJourneyLine({ progress }: { progress: GuidedProgress }) {
  return <p className="guided-journey-line" role="status">
    <span aria-hidden="true">GUIDED JOURNEY · {progress.index} / {progress.total}</span>
    <strong>{progress.title}</strong>
  </p>;
}

export function GuidedJourney({ progress, onAction, onDismiss }: {
  progress: GuidedProgress;
  onAction(action: GuidedProgress["action"]): void;
  onDismiss(): void;
}) {
  return <aside className="guided-journey" data-step={progress.index} data-complete={progress.complete} aria-label="Guided journey">
    <p className="guided-journey-kicker">
      <span aria-hidden="true">GUIDED JOURNEY</span>
      <span className="guided-journey-count">STEP {progress.index} OF {progress.total}</span>
    </p>
    <p className="guided-journey-title" role="status">{progress.title}</p>
    <p className="guided-journey-detail">{progress.detail}</p>
    <div className="guided-journey-actions">
      {progress.action && <button type="button" className="guided-journey-primary" onClick={() => onAction(progress.action)}>
        {progress.actionLabel} <span aria-hidden="true">→</span>
      </button>}
      <button type="button" className="guided-journey-skip" onClick={onDismiss} aria-label="Hide the guided journey">
        {progress.complete ? "Close" : "Hide guide"}
      </button>
    </div>
    <ol className="guided-journey-steps" aria-hidden="true">
      {[1, 2, 3, 4].map(step => <li key={step} data-done={step < progress.index} data-current={step === progress.index} />)}
    </ol>
  </aside>;
}
