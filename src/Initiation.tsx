import { useCallback, useEffect, useRef, useState } from "react";
import { speakEchoGreeting, stopEchoGreeting } from "./engine/echo/EchoGreeting";
import { createObserverSession, type ExplorationMode, type ObserverSession } from "./session";
import "./initiation.css";

const JOURNEY_STEPS = [
  ["Cross the Breach", "Enter the Mirror and follow the passage into the Sea of Doors."],
  ["Open a gateway", "Flatland is a good first experiment. Change the slice and watch the readout."],
  ["Meet ECHO", "Return to the Nexus and open ECHO. Ask her to explain the equation or navigate."],
  ["Enter MANIFEST", "Describe a construction, then change its parameters and see it respond."],
] as const;

export function Initiation({ onEnter }: { onEnter: (session: ObserverSession) => void }) {
  const [name, setName] = useState("");
  const [mode, setMode] = useState<ExplorationMode>("guided");
  const [microphoneConsent, setMicrophoneConsent] = useState(false);
  const [voice, setVoice] = useState<"idle" | "playing" | "autoplay-blocked" | "unavailable">("idle");
  const [showGuidedEncounter, setShowGuidedEncounter] = useState(false);
  const [nameError, setNameError] = useState(false);
  const fallback = useRef(0);
  const encounterTrigger = useRef<HTMLButtonElement>(null);
  const encounterBegin = useRef<HTMLButtonElement>(null);

  const enter = (displayName: string, nextMode: ExplorationMode = mode) =>
    onEnter(createObserverSession(displayName, nextMode, microphoneConsent));

  const validateName = useCallback((value: string) => {
    const trimmed = value.trim();
    if (!trimmed) {
      setNameError(true);
      return false;
    }
    setNameError(false);
    return true;
  }, []);

  const playGreeting = useCallback(async () => {
    const result = await speakEchoGreeting(() => setVoice(current => current === "playing" ? "idle" : current));
    setVoice(result === "played" ? "playing" : result);
    window.clearTimeout(fallback.current);
    if (result === "played") fallback.current = window.setTimeout(
      () => setVoice(current => current === "playing" ? "idle" : current), 5000);
  }, []);

  useEffect(() => {
    playGreeting();
    return () => { window.clearTimeout(fallback.current); stopEchoGreeting(); };
  }, [playGreeting]);

  useEffect(() => {
    if (!showGuidedEncounter) return;
    encounterBegin.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setShowGuidedEncounter(false);
        encounterTrigger.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showGuidedEncounter]);

  const closeEncounter = () => {
    setShowGuidedEncounter(false);
    encounterTrigger.current?.focus({ preventScroll: true });
  };

  return <main className="initiation" aria-labelledby="initiation-heading">
    <div className="initiation-scene" aria-hidden="true">
      <div className="initiation-eclipse" />
      <div className="initiation-floor" />
      <div className="initiation-fragments"><i /><i /><i /><i /><i /><i /><i /><i /></div>
    </div>
    <form className="initiation-form" onSubmit={event => { event.preventDefault(); if (validateName(name)) enter(name); }}>
      <p className="initiation-mark">MIRROR <span>/</span> ERROR</p>
      <div className="initiation-echo" data-speaking={voice === "playing"}>
        <span className="initiation-echo-pearl" aria-hidden="true" />
        <span className="initiation-echo-mark">ECHO</span>
        {voice === "unavailable"
          ? <span className="initiation-echo-state">voice asset unavailable</span>
          : <button type="button" className="initiation-echo-play" onClick={playGreeting}>
            {voice === "playing" ? "Playing…" : voice === "autoplay-blocked" ? "Hear her greeting" : "Hear her greeting"}
          </button>}
      </div>
      <h1 id="initiation-heading">What should I call you, <em>traveler?</em></h1>
      <label className="initiation-name">
        <span className="sr-only">Name (optional)</span>
        <input value={name} onChange={event => { setName(event.currentTarget.value); if (nameError) validateName(event.currentTarget.value); }}
          maxLength={64} autoComplete="off" placeholder="Enter your name" aria-describedby="observer-note" aria-invalid={nameError} />
      </label>
      {nameError && <p className="initiation-name-error" role="alert">Please enter your name to continue.</p>}
      <p id="observer-note" className="sr-only">Your choices stay in this tab for this session.</p>
      <div className="initiation-actions">
        <button className="initiation-enter" type="submit"><span>ENTER THE MIRROR <span aria-hidden="true">→</span></span></button>
        <button className="initiation-anonymous" type="button" onClick={() => enter("")}>Continue anonymously</button>
      </div>
      <details className="initiation-settings">
        <summary>Entry settings</summary>
        <fieldset>
          <legend>Exploration mode</legend>
          <label><input type="radio" name="exploration" checked={mode === "guided"} onChange={() => setMode("guided")} /> Guided</label>
          <label><input type="radio" name="exploration" checked={mode === "independent"} onChange={() => setMode("independent")} /> Independent</label>
        </fieldset>
        <label className="initiation-consent">
          <input type="checkbox" checked={microphoneConsent}
            onChange={event => setMicrophoneConsent(event.currentTarget.checked)} aria-describedby="voice-note" />
          {" "}Allow microphone for voice with ECHO
        </label>
        <p id="voice-note">Optional and revocable. ECHO never opens the microphone on her own. Voice input goes to Gemini;
          text and manual exploration always work. Browser permission is still required.</p>
      </details>
      <button ref={encounterTrigger} type="button" className="initiation-guided-encounter"
        aria-haspopup="dialog" aria-expanded={showGuidedEncounter}
        onClick={() => setShowGuidedEncounter(true)}>
        <span aria-hidden="true">⋮</span> Preview the guided journey — MIRROR, ECHO, and MANIFEST
      </button>
      {showGuidedEncounter && (
        <div className="initiation-guided-overlay" role="dialog" aria-modal="true" aria-labelledby="guided-title">
          <div className="guided-encounter-panel">
            <h2 className="guided-title" id="guided-title">Guided journey</h2>
            <p className="guided-desc">An optional four-step route. Leave it whenever you like; the controls stay yours.</p>
            <ol className="guided-steps">
              {JOURNEY_STEPS.map(([title, detail], index) => (
                <li className="guided-step" key={title}>
                  <span className="step-num" aria-hidden="true">{index + 1}</span>
                  <span><strong>{title}</strong> — {detail}</span>
                </li>
              ))}
            </ol>
            <div className="guided-actions">
              <button ref={encounterBegin} type="button" className="guided-dismiss"
                onClick={() => { if (validateName(name)) { setMode("guided"); enter(name, "guided"); } }}>
                Begin guided journey
              </button>
              <button type="button" className="guided-alternate"
                onClick={() => { if (validateName(name)) { setMode("independent"); enter(name, "independent"); } }}>
                Explore independently
              </button>
            </div>
            <button type="button" className="guided-close" onClick={closeEncounter} aria-label="Close the guided journey preview">Close</button>
          </div>
        </div>
      )}
    </form>
  </main>;
}
