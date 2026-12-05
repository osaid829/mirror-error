import type { ProviderHealth, ProviderMode } from "./engine/manifest/translator/providerClient";
import { ManifestScrollIntent } from "./engine/nexus/manifestIntent";
import type { ManifestApp } from "./engine/manifest/ui/ManifestApp";
import { Initiation } from "./Initiation";
import { readObserverSession, saveObserverSession, type ObserverSession } from "./session";
import { guidedProgress, readGuidedDismissed, saveGuidedDismissed, type GuidedAction } from "./guidedState";
import { GuidedJourneyLine } from "./GuidedJourney";
import { resolveManifestEntryMode, isPresentedManifestVisit } from "./manifestEntryPolicy";
import { installCinematicInterior } from "./engine/immersion/cinematic";
import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent, type MouseEvent, type PointerEvent } from "react";
import { HeroScene, type HeroMetrics, type ExperimentStatus } from "./engine/HeroScene";
import { HeroTitle } from "./HeroTitle";
import { Analytics } from "@vercel/analytics/react";

import { smooth, type JourneyFrame, type JourneyPhase } from "./engine/BreachJourney";
import { BreachAudio, type SoundScene } from "./engine/BreachAudio";
import { NexusOverlay, positionGatewayMarks } from "./NexusOverlay";
import { GATES, type GateId } from "./engine/nexus/registry";
import "./nexus.css";
import { ExperimentOverlay } from "./ExperimentOverlay";
import { experimentLoaders } from "./engine/experiments/loaders";
import { HYBRID_ASSIGNMENTS, clipSlotForGate } from "./engine/immersion/mediaAuthority";
import type { ViewCommand } from "./engine/immersion/camera";
import { EchoAdapter } from "./engine/echo/EchoAdapter";
import { EchoInterface } from "./engine/echo/EchoInterface";

const loadManifest = () => import("./engine/manifest/ui/ManifestApp");

const MANIFEST_RETURN_DISTANCE = 320;
const MANIFEST_WHEEL_QUIET_MS = 250;
const MANIFEST_RETURN_CONTROL = "[data-manifest-return]";

const MOTION_KEY = "mirror-error:motion";
const VIEW_KEYS: Readonly<Partial<Record<string, ViewCommand>>> = {
  w: "forward", s: "back", a: "left", d: "right", q: "down", e: "up", home: "home",
  arrowleft: "look-left", arrowright: "look-right", arrowup: "look-up", arrowdown: "look-down",
};

function initialMotion(): boolean {
  if (typeof window === "undefined") return true;
  const stored = window.localStorage.getItem(MOTION_KEY);
  if (stored === "off") return false;
  if (stored === "on") return true;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function App() {
  const [session, setSession] = useState<ObserverSession | null>(() => {
    try { return readObserverSession(window.sessionStorage); } catch { return null; }
  });
  if (!session) return <Initiation onEnter={(value) => {
    try { saveObserverSession(window.sessionStorage, value); } catch { /* Use in-memory state. */ }
    setSession(value);
  }} />;
  return <Experience session={session} />;
}

function Experience({ session }: { session: ObserverSession }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<HeroScene | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const entryRef = useRef<HTMLButtonElement>(null);
  const thresholdRef = useRef<HTMLButtonElement>(null);
  const returnRef = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean; science?: (dx: number, dy: number) => void } | null>(null);
  const ignoreTapUntil = useRef(0);
  const gatewayMarks = useRef<HTMLDivElement>(null);
  const manifestEntrance = useRef<HTMLButtonElement>(null);
  const genesisCancel = useRef<HTMLButtonElement>(null);
  const forwardIntent = useRef(new ManifestScrollIntent());
  const reverseScroll = useRef({ distance: 0, last: -Infinity });
  const manifestWheelTail = useRef(-Infinity);
  const clearReverse = useCallback(() => {
    reverseScroll.current = { distance: 0, last: -Infinity };
  }, []);
  const nexusEnteredAt = useRef(0);
  const [manifestArmed, setManifestArmed] = useState(false);
  const equationPlaque = useRef<HTMLDivElement>(null);
  const transitVeil = useRef<HTMLDivElement>(null);
  const lastAnomaly = useRef(false);
  const restoreIndexFocus = useRef(false);
  const [hovered, setHovered] = useState<GateId | null>(null);
  const [keyboardGate, setKeyboardGate] = useState<GateId | null>(null);
  const [selectedGate, setSelectedGate] = useState<GateId | null>(null);
  const [catalog, setCatalog] = useState(false);
  const [experiment, setExperiment] = useState<ExperimentStatus>({ kind: "idle" });
  const [manifest, setManifest] = useState<{ visit: AbortSignal; presented: boolean; View?: typeof ManifestApp } | null>(null);
  const [providerMode, setProviderMode] = useState<ProviderMode>("offline-deterministic");
  const [serverHealth, setServerHealth] = useState<ProviderHealth | null>(null);
  const providerContext = useRef({ providerMode, serverHealth });
  providerContext.current = { providerMode, serverHealth };
  const providerModeExplicitlySet = useRef(false);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const restoreManifestFocus = useRef(false);
  const [lost, setLost] = useState(false);
  const [anomaly, setAnomaly] = useState(false);
  const inside = experiment.kind === "approach" || experiment.kind === "loading" || experiment.kind === "active";
  const audio = useRef<BreachAudio | null>(null);
  const soundscape = useRef<SoundScene>("invitation");
  const mix = (next: SoundScene) => {
    soundscape.current = next;
    audio.current?.setScene(next);
  };
  const sound = useRef(false);
  const soundRequested = useRef(true);
  const soundStarting = useRef(false);
  const focusPassage = useRef(false);
  const lastCue = useRef(0);
  const lastPhase = useRef<JourneyPhase>("observation");
  const lastFrame = useRef({ approach: 0, veil: 0, progress: -1, direction: 0 });
  const [phase, setPhase] = useState<JourneyPhase>("observation");
  const [soundLabel, setSoundLabel] = useState<"on at entry" | "off" | "on" | "unavailable">("on at entry");
  const [motion, setMotion] = useState(initialMotion);
  const [ready, setReady] = useState(false);
  const [activeScene, setActiveScene] = useState<HeroScene | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<HeroMetrics | null>(null);
  const [echoReveal, setEchoReveal] = useState<GateId | null>(null);
  const [echoAwake, setEchoAwake] = useState(false);
  const [echoOpenRequest, setEchoOpenRequest] = useState(0);
  const [guidedVisited, setGuidedVisited] = useState(false);
  const [guidedEcho, setGuidedEcho] = useState(false);
  const [guidedManifest, setGuidedManifest] = useState(false);
  const [guidedDismissed, setGuidedDismissed] = useState(() => {
    try { return readGuidedDismissed(window.sessionStorage); } catch { return false; }
  });
  const echoAdapter = useMemo(() => {
    if (!ready || !activeScene) return null;
    const adapter = new EchoAdapter(activeScene, session.mode);
    adapter.setObserverContext(session.name, session.microphoneConsent);
    return adapter;
  }, [ready, activeScene, session.mode, session.name, session.microphoneConsent]);
  const setSpeechActive = useCallback((active: boolean) => audio.current?.setSpeechActive(active), []);
  const recordInvestigation = useCallback(() => echoAdapter?.recordCompletion(), [echoAdapter]);
  const setEchoLevel = useCallback((level: number) => sceneRef.current?.setEchoVoiceLevel(level), []);
  const setEchoVoiceState = useCallback((state: "idle" | "listening" | "thinking" | "speaking") => sceneRef.current?.setEchoVoiceState(state), []);
  const wakeEcho = useCallback(() => sceneRef.current?.wakeEcho(), []);

  const enableSound = useCallback(async () => {
    if (sound.current || soundStarting.current) return;
    soundStarting.current = true;
    audio.current ??= new BreachAudio();
    const player = audio.current;
    player.setScene(soundscape.current);
    // Enable (create/resume context + crossfade) FIRST, then set visible.
    // This ensures the audio context is fully unlocked before crossfade runs.
    const enabled = await player.enable();
    soundStarting.current = false;
    if (!soundRequested.current) {
      player.stop();
      return;
    }
    player.setVisible(!document.hidden);
    sound.current = enabled;
    setSoundLabel(enabled ? "on" : "unavailable");
  }, []);

  const presentManifest = useCallback((visit: AbortSignal) => {
    const scene = sceneRef.current;
    clearReverse();
    // Auto-switch to live AI mode when server confirms AI is configured,
    // unless the user has explicitly chosen a different mode.
    const health = providerContext.current.serverHealth;
    const explicit = providerModeExplicitlySet.current;
    setProviderMode(current => resolveManifestEntryMode(current, explicit, health));
    if (soundRequested.current) void enableSound();
    if (sound.current && soundRequested.current) void audio.current?.effect("crossing");
    setManifestError(null);
    setCatalog(false);
    setSelectedGate(null);
    setHovered(null);
    setKeyboardGate(null);
    forwardIntent.current.reset();
    setManifestArmed(false);
    restoreManifestFocus.current = true;
    visit.addEventListener("abort", () => {
      nexusEnteredAt.current = performance.now();
      clearReverse();
      audio.current?.cancelTransient();
      setManifest(null);
    }, { once: true });
    setManifest({ visit, presented: false });
    void loadManifest().then(({ ManifestApp: View }) => {
      if (!visit.aborted) setManifest({ visit, View, presented: false });
    }).catch(() => {
      if (!visit.aborted) {
        const message = "MANIFEST could not load. You are back in the Nexus.";
        scene?.failManifest(visit, message);
        setManifestError(message);
      }
    });
  }, [enableSound, clearReverse]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let scene: HeroScene | null = null;
    try {
      scene = new HeroScene({
        canvas,
        reducedMotion: !motion,
        experimentLoaders,
        enhanceInterior: (gate, attach, signal) => {
          installCinematicInterior(gate, attach, signal);
          if (HYBRID_ASSIGNMENTS[gate.id]) {
            void import("./engine/immersion/hybrid").then(({ attachHybridEnvironment }) =>
              attachHybridEnvironment(gate, attach, signal)).catch(() => {});
          }
          if (clipSlotForGate(gate.id)) {
            void import("./engine/immersion/atmosphericVideo").then(({ attachAtmosphericVideo }) =>
              attachAtmosphericVideo(gate.id, attach, signal)).catch(() => {});
          }
        },
        onEchoReveal: setEchoReveal,
        onEchoAwake: () => setEchoAwake(true),
        onScienceCue: kind => {
          if (kind === "manipulate") void audio.current?.effect("probe");
          if (kind === "reveal") void audio.current?.effect("reveal");
        },
        onExperiment: status => {
          clearReverse();
          setEchoReveal(null);
          if (status.kind === "approach") {
            mix("crossing");
            void audio.current?.effect("crossing");
          } else if (status.kind === "active") mix(status.gate.id);
          else if ((status.kind === "idle" || status.kind === "error") && lastPhase.current === "nexus") mix("nexus");
          setLost(false);
          setAnomaly(false);
          lastAnomaly.current = false;
          drag.current = null;
          if (canvas) canvas.style.cursor = "";
          if (status.kind === "idle" && transitVeil.current) transitVeil.current.style.opacity = "0";
          if (status.kind === "approach") {
            restoreIndexFocus.current = true;
            setCatalog(false);
            setSelectedGate(null);
            setHovered(null);
            setKeyboardGate(null);
          }
          setExperiment(status);
        },
        onInteriorFrame: frame => {
          const plaque = equationPlaque.current;
          if (plaque) {
            plaque.style.opacity = frame.visible ? String(1 - frame.veil) : "0";
            plaque.style.transform = `translate3d(${frame.x * window.innerWidth}px, ${frame.y * window.innerHeight}px, 0)`;
          }
          const handles = stageRef.current?.querySelectorAll<HTMLElement>("[data-science-handle]");
          handles?.forEach((node, index) => {
            const handle = frame.handles[index];
            node.hidden = !handle?.visible || frame.veil > .14;
            if (!node.hidden && handle) node.style.transform = `translate3d(${Math.round(handle.x * window.innerWidth)}px,${Math.round(handle.y * window.innerHeight)}px,0)`;
          });
          if (transitVeil.current) transitVeil.current.style.opacity = String(frame.veil);
          if (lastAnomaly.current !== frame.anomaly) {
            if (frame.anomaly) void audio.current?.effect("anomaly");
            lastAnomaly.current = frame.anomaly;
            setAnomaly(frame.anomaly);
          }
        },
        onReady: () => {
          setError(null);
          setReady(true);
        },
        onError: (message) => {
          audio.current?.stop();
          sound.current = false;
          setSoundLabel("off");
          setError(message);
        },
        onMetrics: (next) => setMetrics(next),
        onGatewayProjection: (marks) => {
          if (gatewayMarks.current) positionGatewayMarks(gatewayMarks.current, marks);
        },
        onManifestStarted: presentManifest,
        getManifestProvider: () => providerContext.current,
        onManifestProjection: point => {
          const entrance = manifestEntrance.current;
          entrance?.style.setProperty("--manifest-x", `${(point.x * 100).toFixed(2)}%`);
          entrance?.style.setProperty("--manifest-y", `${(point.y * 100).toFixed(2)}%`);
        },
        onGenesisFrame: (veil, seconds) => {
          const stage = stageRef.current;
          stage?.style.setProperty("--genesis-veil", veil.toFixed(3));
          if (stage) stage.dataset.genesisTime = seconds.toFixed(2);
        },
        onManifestPresented: visit => {
          setManifest(current => current?.visit === visit ? { ...current, presented: true } : current);
        },
        onJourney: (frame: Readonly<JourneyFrame>) => {
          const stage = stageRef.current;
          if (stage) {
            const previous = lastFrame.current;
            if (frame.veil !== previous.veil) stage.style.setProperty("--journey-veil", String(frame.veil));
            if (frame.approach !== previous.approach) {
              stage.style.setProperty("--hero-ui", String(1 - smooth(0.05, 0.74, frame.approach)));
            }
            if (frame.progress !== previous.progress) {
              stage.dataset.progress = frame.progress.toFixed(3);
            }
            if (stage.dataset.direction !== String(frame.direction)) stage.dataset.direction = String(frame.direction);
            previous.veil = frame.veil;
            previous.approach = frame.approach;
            previous.progress = frame.progress;
          }
          if (frame.direction < 0 && lastFrame.current.direction !== frame.direction) audio.current?.cancelTransient();
          lastFrame.current.direction = frame.direction;
          if (frame.phase !== lastPhase.current) {
            const next = frame.phase === "nexus" ? "nexus" : frame.phase === "threshold" ? "threshold" :
              frame.phase === "breach" || frame.phase === "returning" ? "crossing" : "invitation";
            mix(next);
          }
          if (frame.cue !== lastCue.current) {
            lastCue.current = frame.cue;
            if (sound.current && !document.hidden) audio.current?.play(frame.reduced);
          }
          if (frame.phase !== lastPhase.current) {
            lastPhase.current = frame.phase;
            if (frame.phase === "nexus") nexusEnteredAt.current = performance.now();
            forwardIntent.current.reset();
            clearReverse();
            setManifestArmed(false);
            if (frame.phase !== "nexus") {
              setCatalog(false);
              setHovered(null);
              setKeyboardGate(null);
              setSelectedGate(null);
              sceneRef.current?.focusGate(null);
            }
            setPhase(frame.phase);
          }
        },
      });
      sceneRef.current = scene;
      setActiveScene(scene);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "WebGL could not be initialised.";
      setError(message);
      setReady(true);
    }

    return () => {
      scene?.dispose();
      audio.current?.dispose();
      sceneRef.current = null;
    };
    // The scene is created once. Motion and mode are forwarded imperatively.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sceneRef.current?.setMotion(motion);
    window.localStorage.setItem(MOTION_KEY, motion ? "on" : "off");
  }, [motion]);

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setRevealed(true), motion ? 280 : 0);
    return () => window.clearTimeout(timer);
  }, [ready, motion]);

  const activate = useCallback(() => {
    if (soundRequested.current) void enableSound();
    echoAdapter?.noteManualNavigation();
    focusPassage.current = true;
    sceneRef.current?.activate();
  }, [enableSound, echoAdapter]);

  const enterManifest = useCallback(() => {
    echoAdapter?.noteManualNavigation();
    sceneRef.current?.enterManifest();
  }, [echoAdapter]);

  const manifestVisit = manifest?.visit;
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    setServerHealth(null);
    void import("./engine/manifest/translator/providerClient").then(async ({ checkServerProviderHealth }) => {
      if (controller.signal.aborted) return;
      const health = await checkServerProviderHealth(undefined, controller.signal);
      if (!controller.signal.aborted) setServerHealth(health);
    }).catch(() => {});
    return () => controller.abort();
  }, [ready, manifestVisit, providerMode]);

  useEffect(() => {
    if (phase === "nexus") void loadManifest().catch(() => {});
  }, [phase]);

  useEffect(() => {
    if (experiment.kind === "active") setGuidedVisited(true);
  }, [experiment.kind]);

  useEffect(() => {
    if (isPresentedManifestVisit(manifest)) setGuidedManifest(true);
  }, [manifest]);

  useEffect(() => {
    if (!manifestArmed) return;
    const timer = window.setTimeout(() => {
      forwardIntent.current.reset();
      setManifestArmed(false);
    }, 4300);
    return () => window.clearTimeout(timer);
  }, [manifestArmed]);

  useEffect(() => {
    if (manifest && !manifest.presented) genesisCancel.current?.focus({ preventScroll: true });
  }, [Boolean(manifest)]);

  useEffect(() => {
    if (manifest || !restoreManifestFocus.current || phase !== "nexus") return;
    stageRef.current?.querySelector<HTMLButtonElement>("[data-manifest-entrance]")?.focus({ preventScroll: true });
    restoreManifestFocus.current = false;
  }, [manifest, phase]);

  const dismiss = useCallback(() => {
    setSelectedGate(null);
    clearReverse();
    echoAdapter?.noteManualNavigation();
    sceneRef.current?.returnToNexus();
    if (manifest?.presented && motion) transitVeil.current?.animate(
      [{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: "ease-out" },
    );
  }, [clearReverse, manifest, motion, echoAdapter]);

  useEffect(() => {
    if (!restoreIndexFocus.current || phase !== "nexus" || experiment.kind !== "idle") return;
    stageRef.current?.querySelector<HTMLButtonElement>('button[aria-controls="gate-directory"]')?.focus({ preventScroll: true });
    restoreIndexFocus.current = false;
  }, [phase, experiment.kind]);

  const visualFocus = selectedGate ?? keyboardGate ?? hovered;
  useEffect(() => { sceneRef.current?.focusGate(visualFocus); }, [visualFocus]);

  const selectGate = useCallback((id: GateId) => {
    if (lastPhase.current !== "nexus") return;
    echoAdapter?.noteManualNavigation();
    const result = sceneRef.current?.selectGate(id);
    if (result === "preview" || result === "unavailable") setSelectedGate(id);
  }, [echoAdapter]);

  const guided = useMemo(() => guidedProgress({
    dismissed: guidedDismissed,
    phase,
    insideGateway: experiment.kind === "approach" || experiment.kind === "loading" || experiment.kind === "active",
    activeGateName: experiment.kind === "idle" ? null : experiment.gate.name,
    visitedGateway: guidedVisited,
    echoOpened: guidedEcho,
    manifestVisited: guidedManifest,
  }), [guidedDismissed, phase, experiment, guidedVisited, guidedEcho, guidedManifest]);

  const dismissGuided = useCallback(() => {
    setGuidedDismissed(true);
    try { saveGuidedDismissed(window.sessionStorage); } catch { /* The guide stays available this visit. */ }
  }, []);

  const markEchoOpened = useCallback(() => setGuidedEcho(true), []);

  const handleGuidedAction = useCallback((action: GuidedAction) => {
    if (action === "enter") activate();
    else if (action === "gateway") selectGate("G02");
    else if (action === "nexus") dismiss();
    else if (action === "echo") setEchoOpenRequest(value => value + 1);
    else if (action === "manifest") enterManifest();
  }, [activate, selectGate, dismiss, enterManifest]);

  const reset = useCallback(() => {
    clearReverse();
    echoAdapter?.noteManualNavigation();
    focusPassage.current = true;
    audio.current?.cancelTransient();
    mix("invitation");
    sceneRef.current?.reset();
  }, [clearReverse, echoAdapter]);

  const scrollJourney = useCallback((distance: number, gesture: "wheel" | "touch" | "key", eligible = true) => {
    if (manifest) {
      if (!manifest.presented || !eligible || distance >= 0) { clearReverse(); return; }
      const now = performance.now();
      const progress = reverseScroll.current;
      if (now - progress.last > 500) progress.distance = 0;
      progress.last = now;
      progress.distance -= distance;
      if (progress.distance >= MANIFEST_RETURN_DISTANCE) {
        if (gesture === "wheel") manifestWheelTail.current = now;
        touch.current = null;
        dismiss();
      }
      return;
    }
    if (lastPhase.current === "nexus") {
      const now = performance.now();
      if (!eligible || catalog || selectedGate || keyboardGate || inside || now - nexusEnteredAt.current < 850) {
        forwardIntent.current.reset();
        setManifestArmed(false);
      } else {
        const intent = forwardIntent.current.push(distance, now, gesture);
        if (intent === "armed") setManifestArmed(true);
        if (intent === "enter") enterManifest();
        if (distance < 0) setManifestArmed(false);
      }
    }
    sceneRef.current?.scroll(distance);
  }, [catalog, selectedGate, keyboardGate, inside, manifest, enterManifest, dismiss, clearReverse]);

  useEffect(() => {
    if (phase === "threshold" && focusPassage.current) thresholdRef.current?.focus({ preventScroll: true });
    if (phase === "breach" && focusPassage.current) returnRef.current?.focus({ preventScroll: true });
    if (phase === "observation" && focusPassage.current) {
      entryRef.current?.focus({ preventScroll: true });
      focusPassage.current = false;
    }
  }, [phase]);

  useEffect(() => {
    if (!ready || error) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || (event.target instanceof Element && event.target.closest(".gate-directory, .gateway-detail"))) {
        clearReverse();
        return;
      }
      const multiplier = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 18 :
        event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? window.innerHeight : 1;
      const target = event.target;
      if (manifest) {
        const surface = target === canvasRef.current ||
          (target instanceof Element && target.closest(MANIFEST_RETURN_CONTROL));
        if (manifest.presented && surface && !event.buttons && event.deltaY < -Math.abs(event.deltaX)) {
          // Capture the travel gesture before OrbitControls uses it to zoom in.
          event.preventDefault();
          event.stopPropagation();
          scrollJourney(event.deltaY * multiplier, "wheel");
        } else clearReverse();
        return;
      }
      const now = performance.now();
      if (event.deltaY < 0 && now - manifestWheelTail.current < MANIFEST_WHEEL_QUIET_MS) {
        manifestWheelTail.current = now;
        return;
      }
      manifestWheelTail.current = -Infinity;
      const eligible = !(target instanceof Element) || !target.closest("[data-nexus-ui]") ||
        Boolean(target.closest("[data-manifest-entrance]"));
      const vertical = Math.abs(event.deltaY) > Math.abs(event.deltaX);
      if (vertical || lastPhase.current !== "nexus") scrollJourney(event.deltaY * multiplier, "wheel", eligible);
      else clearReverse();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && lastPhase.current !== "observation") {
        event.preventDefault();
        if (manifest || inside || experiment.kind === "error") dismiss();
        else if (catalog) { setCatalog(false); setKeyboardGate(null); }
        else if (selectedGate) dismiss();
        else reset();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      if (manifest) {
        if (manifest.presented && event.key === "PageUp" && !event.repeat &&
            event.target instanceof Element && event.target.closest(MANIFEST_RETURN_CONTROL)) {
          event.preventDefault();
          scrollJourney(-460, "key");
        }
        return;
      }
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input,textarea,select"))) return;
      if (inside) {
        const command = VIEW_KEYS[event.key.toLowerCase()];
        if (command && experiment.kind === "active" && !lost &&
            !(event.target instanceof Element && event.target.closest("button, a, summary, [role=group]"))) {
          event.preventDefault();
          sceneRef.current?.moveInterior(command);
        }
        return;
      }
      if (event.key === " " && event.target instanceof HTMLElement && event.target.closest("button,a")) return;
      if (lastPhase.current === "nexus" && /^Arrow/.test(event.key)) {
        event.preventDefault();
        clearReverse();
        sceneRef.current?.explore(event.key === "ArrowLeft" ? -0.29 : event.key === "ArrowRight" ? 0.29 : 0,
          event.key === "ArrowUp" ? 0.28 : event.key === "ArrowDown" ? -0.28 : 0, 0);
        return;
      }
      switch (event.key) {
        case "ArrowDown":
        case "PageDown":
        case " ":
        case "ArrowUp":
        case "PageUp": {
          event.preventDefault();
          const down = event.key === "ArrowDown" || event.key === "PageDown" || event.key === " ";
          if (down && lastPhase.current === "threshold" && soundRequested.current) void enableSound();
          if (lastPhase.current === "nexus" && event.repeat) break;
          scrollJourney((down ? 1 : -1) * (event.key.startsWith("Arrow") ? 150 : 460), "key", event.key !== " ");
          break;
        }
      }
    };
    const stopAudio = () => audio.current?.setVisible(!document.hidden);
    window.addEventListener("wheel", onWheel, { capture: Boolean(manifest), passive: !manifest });
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", stopAudio);
    return () => {
      window.removeEventListener("wheel", onWheel, Boolean(manifest));
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", stopAudio);
    };
  }, [ready, error, reset, catalog, selectedGate, dismiss, inside, experiment.kind, lost, enableSound, manifest, scrollJourney, clearReverse]);

  const startSwipe = (event: TouchEvent<HTMLDivElement>) => {
    const target = event.target;
    const point = event.touches[0];
    const eligible = manifest ? manifest.presented && target instanceof Element && Boolean(target.closest(MANIFEST_RETURN_CONTROL)) :
      !(target instanceof Element && target.closest("button,[data-nexus-ui],input,select,textarea,[contenteditable]"));
    if (!eligible || event.touches.length !== 1) clearReverse();
    touch.current = ready && !error && !inside && eligible && event.touches.length === 1
      ? { x: point.clientX, y: point.clientY, moved: false } : null;
  };
  const moveSwipe = (event: TouchEvent<HTMLDivElement>) => {
    const track = touch.current;
    if (!track || event.touches.length !== 1) { touch.current = null; clearReverse(); return; }
    const point = event.touches[0];
    const dx = point.clientX - track.x;
    const dy = track.y - point.clientY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) return;
    track.x = point.clientX;
    track.y = point.clientY;
    track.moved = true;
    if (lastPhase.current === "nexus" && Math.abs(dx) > Math.abs(dy)) {
      clearReverse();
      if (!manifest) sceneRef.current?.explore(dx * -0.012, 0, 0);
    } else scrollJourney(dy * 1.75, "touch");
  };
  const stopSwipe = () => {
    if (touch.current?.moved) ignoreTapUntil.current = performance.now() + 400;
    touch.current = null;
  };
  const hoverGate = (event: PointerEvent<HTMLDivElement>) => {
    if (lastPhase.current !== "nexus" || event.pointerType === "touch") return;
    const id = event.target === canvasRef.current ? sceneRef.current?.getGateAt(event.clientX, event.clientY) ?? null : null;
    setHovered(id);
  };
  const openLost = (open: boolean) => {
    if (open) sceneRef.current?.revealAnomaly();
    setLost(open);
  };
  const startDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    if (experiment.kind !== "active" || lost || !event.isPrimary || event.button !== 0) return;
    const science = sceneRef.current?.startScienceDrag(event.clientX, event.clientY);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, science };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    const track = drag.current;
    if (!track || track.id !== event.pointerId) {
      if (experiment.kind === "active" && !lost && event.pointerType !== "touch") {
        const handle = sceneRef.current?.scienceHandleAt(event.clientX, event.clientY);
        event.currentTarget.style.cursor = handle ? (handle.axis === "y" ? "ns-resize" : "ew-resize") : "";
      }
      return;
    }
    const dx = event.clientX - track.x, dy = event.clientY - track.y;
    if (!track.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    track.moved = true;
    if (track.science) { track.science(dx, dy); return; }
    track.x = event.clientX;
    track.y = event.clientY;
    sceneRef.current?.lookInterior(dx * .0037, dy * .0037);
  };
  const stopDrag = (event: PointerEvent<HTMLCanvasElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    if (drag.current.moved) ignoreTapUntil.current = performance.now() + 400;
    drag.current = null;
  };
  const clickGate = (event: MouseEvent<HTMLCanvasElement>) => {
    if (performance.now() < ignoreTapUntil.current) return;
    if (inside) {
      if (sceneRef.current?.pickAnomaly(event.clientX, event.clientY)) openLost(true);
      return;
    }
    const id = sceneRef.current?.getGateAt(event.clientX, event.clientY);
    if (id) selectGate(id);
    else if (selectedGate) dismiss();
  };

  const toggleSound = () => {
    if (soundRequested.current && soundLabel !== "unavailable") {
      soundRequested.current = false;
      sound.current = false;
      audio.current?.stop();
      setSoundLabel("off");
      return;
    }
    soundRequested.current = true;
    setSoundLabel("on at entry");
    void enableSound();
  };

  const observation = phase === "observation" || phase === "approach";
  const mayReturn = phase === "breach" || phase === "nexus";
  const stageClass = ["stage", revealed && "is-revealed", !motion && "motion-reduced", error && "has-error"].filter(Boolean).join(" ");

  return (
    <div ref={stageRef} data-phase={phase} className={stageClass} data-gate-hover={Boolean(hovered)} data-manifest={Boolean(manifest?.presented)} data-genesis={Boolean(manifest && !manifest.presented)}
      onTouchStart={startSwipe} onTouchMove={moveSwipe} onTouchEnd={stopSwipe} onTouchCancel={() => { stopSwipe(); clearReverse(); }}
      onPointerMove={hoverGate} onPointerLeave={() => setHovered(null)}>
      <div className="stage-glow" aria-hidden="true" />
      <canvas
        ref={canvasRef}
        className="webgl"
        onClick={clickGate}
        onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={stopDrag}
        onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}
        aria-hidden="true"
        role="presentation"
      />

      <div className="grain" aria-hidden="true" />
      <div className="vignette" aria-hidden="true" />
      <div className="frame-corners" aria-hidden="true">
        <span className="corner tl" />
        <span className="corner tr" />
        <span className="corner bl" />
        <span className="corner br" />
      </div>

      <header className="hud">
        <div className="brand">
          <div className="brand-name">MIRROR / ERROR</div>
          <div className="brand-rule" aria-hidden="true" />
          <div className="brand-meta">v0.1.0 — PHASE 01</div>
        </div>
        <div className="hud-right">
          <div className="hud-line">x′ = P R x</div>
          <div className="hud-line dim">16 VERTICES · 32 EDGES</div>
          <div className="hud-line dim">4D → 3D / d = 5.20</div>
        </div>
      </header>

      <div className="rail" aria-hidden="true">
        <span className="rail-star" />
        <span className="rail-dot" />
        <span className="rail-dot" />
        <span className="rail-dot" />
        <span className="rail-dot active" />
        <span className="rail-dot" />
        <span className="rail-label">OBSERVER / 01</span>
      </div>

      <main className="hero">
        <div className="title-block">
          <p className="eyebrow">INVITATION / 01 — THE OBSERVER</p>
          <HeroTitle ready={revealed} motion={motion} />
          <p className="hero-purpose"><strong>MIRROR</strong> — Explore dimensions and science.<br />
            <strong>ECHO</strong> — Speak, navigate, experiment, question.<br />
            <strong>MANIFEST</strong> — Turn imagination into interactive mathematics.</p>
          <p className="tagline">Reality is not what the observer sees.</p>
        </div>
      </main>

      <div className="journey-veil" aria-hidden="true" />
      <div ref={transitVeil} className="dimension-transit" aria-hidden="true" />

      <div className="entry" hidden={!observation}>
        {session.mode === "guided" && guided.visible && guided.index === 1 && <GuidedJourneyLine progress={guided} />}
        <button ref={entryRef} type="button" className="enter-button" disabled={!ready || !!error} onClick={activate}>
          <span className="button-diamond" aria-hidden="true" />
          <span>ARE YOU READY TO ENTER THE WORLD BEYOND?</span>
          <span className="button-arrow" aria-hidden="true">→</span>
        </button>
        <p className="entry-note"><span aria-hidden="true">↓</span> CLICK ABOVE OR SCROLL TO ENTER · HEADPHONES RECOMMENDED</p>
      </div>

      {phase === "threshold" && !error && (
        <section className="threshold" aria-labelledby="threshold-title">
          <div className="threshold-orbit" aria-hidden="true" />
          <div className="threshold-content">
            <h2 id="threshold-title"><span>ARE YOU READY TO ENTER</span>{" "}<span>THE WORLD BEYOND?</span></h2>
            <button ref={thresholdRef} type="button" className="threshold-enter" onClick={activate}>
              Enter the Breach <span aria-hidden="true">→</span>
            </button>
            <p className="threshold-hint">Enter for sound · Use Sound to enter silently · Headphones recommended</p>
          </div>
        </section>
      )}

      {phase === "nexus" && !inside && !manifest && !error && <NexusOverlay
        session={session} markRoot={gatewayMarks} entrance={manifestEntrance} manifestArmed={manifestArmed} catalog={catalog} motion={motion}
        focused={GATES.find(gate => gate.id === (keyboardGate ?? hovered))}
        selected={GATES.find(gate => gate.id === selectedGate)}
        guided={session.mode === "guided" ? guided : null}
        onGuidedAction={handleGuidedAction} onGuidedDismiss={dismissGuided}
        onCatalog={open => {
          forwardIntent.current.reset();
          clearReverse();
          setManifestArmed(false);
          setCatalog(open);
          if (!open) setKeyboardGate(null);
        }}
        onFocus={setKeyboardGate} onSelect={selectGate} onDismiss={dismiss}
        onDepth={z => {
          forwardIntent.current.reset();
          clearReverse();
          setManifestArmed(false);
          sceneRef.current?.explore(0, 0, z);
        }}
        onRandom={() => { echoAdapter?.noteManualNavigation(); sceneRef.current?.transmigrate(); }} onManifest={enterManifest}
      />}
      {manifest && !error && <>
        {!manifest.presented && <div className="genesis-overlay">
          <div className="genesis-veil" aria-hidden="true" />
          <p role="status">GENESIS</p>
          <button ref={genesisCancel} type="button" className="nexus-button" onClick={dismiss}>Cancel passage <kbd>Esc</kbd></button>
        </div>}
        {manifest.View && sceneRef.current && <div hidden={!manifest.presented}>
          <manifest.View host={sceneRef.current} visit={manifest.visit} reducedMotion={!motion} presented={manifest.presented} onExit={dismiss}
            providerMode={providerMode} setProviderMode={(updater) => { providerModeExplicitlySet.current = true; setProviderMode(updater); }} serverHealth={serverHealth}
            onMountError={message => {
              sceneRef.current?.failManifest(manifest.visit, message);
              setManifestError(message);
            }} />
        </div>}
      </>}
      {manifestError && !manifest && phase === "nexus" && !inside && !error &&
        <aside className="experiment-error" role="alert">{manifestError}{" "}
          <button type="button" className="nexus-button" onClick={() => setManifestError(null)}>Dismiss</button>
        </aside>}
      {inside && !error && <ExperimentOverlay onComplete={recordInvestigation} echoReveal={experiment.kind === "active" && echoReveal === experiment.gate.id} guided={session.mode === "guided"} guidedHint={session.mode === "guided" && guided.visible && guided.index === 3 && guided.action === "nexus"
        ? { title: guided.title, actionLabel: guided.actionLabel, onAction: () => handleGuidedAction("nexus") } : null}
        status={experiment} back={dismiss} lost={lost} anomaly={anomaly}
        plaque={equationPlaque} cue={(kind, value) => sceneRef.current?.cueInterior(kind, value)} onLost={openLost} step={direction => sceneRef.current?.stepDimension(direction)}
        migrate={() => sceneRef.current?.transmigrate()} move={command => sceneRef.current?.moveInterior(command)} />}
      {experiment.kind === "error" && !error && <aside className="experiment-error" data-nexus-ui="" role="alert">
        <p>{experiment.gate.name} could not load. You are back in the Nexus.</p>
        <button type="button" className="nexus-button" onClick={() => selectGate(experiment.gate.id)}>Retry</button>{" "}
        <button type="button" className="nexus-button" onClick={dismiss}>Dismiss</button>{" "}
        <button type="button" className="nexus-button" onClick={() => window.location.reload()}>Reload app</button>
      </aside>}

      <p className="sr-only" role="status">
        {manifest ? (manifest.presented ? "MANIFEST. Mathematical creation laboratory." : "") : phase === "threshold" ? "The Threshold. Continue scrolling or choose Enter the Breach." :
          phase === "nexus" ? "Nexus. Eleven suspended gateways. Scroll up to revisit the Breach, or use Return to Observation." : ""}
      </p>

      {mayReturn && !inside && !manifest && !error && (
        <button ref={returnRef} type="button" className="journey-return" onClick={reset}>
          <span aria-hidden="true">←</span> Return to Observation <kbd>Esc</kbd>
        </button>
      )}

      <div className="controls">
        <button
          type="button"
          className="motion-toggle"
          aria-pressed={motion}
          onClick={() => setMotion((value) => !value)}
        >
          <span className={`motion-dot ${motion ? "is-on" : ""}`} aria-hidden="true" />
          MOTION {motion ? "ON" : "REDUCED"}
        </button>
        <span className="controls-divider" aria-hidden="true" />
        <span className="controls-meta">{error ? "WEBGL UNAVAILABLE" : "WEBGL / LIVE"}</span>
        {metrics && !error && (
          <span className="controls-meta metrics" aria-hidden="true">
            {Math.round(metrics.fps)} FPS · {metrics.quality.toUpperCase()}
          </span>
        )}
      </div>

      {ready && !error && echoAdapter && <EchoInterface adapter={echoAdapter} onSpeechActive={setSpeechActive}
        onVoiceState={setEchoVoiceState} onVoiceLevel={setEchoLevel} phase={manifest && !manifest.presented ? "genesis" : phase} wakeEcho={wakeEcho} awake={echoAwake}
        heroAvailable={ready && revealed && !error} microphoneConsent={session.microphoneConsent} navigationPhase={manifest ? (manifest.presented ? "manifest" : "genesis") : experiment.kind} inNexus={phase === "nexus" && !inside && !manifest}
        activeGateId={experiment.kind === "active" ? experiment.gate.id : null} guided={session.mode === "guided"}
        openRequest={echoOpenRequest} onExpand={markEchoOpened} />}

      <button type="button" className="journey-sound" aria-pressed={soundLabel === "on" || soundLabel === "on at entry"} onClick={toggleSound}>
        SOUND {soundLabel.toUpperCase()}
      </button>

      <div className="bottom-mark" aria-hidden="true">
        <span>n → ∞</span>
        <span className="bottom-mark-rule" />
      </div>

      <div className={`loader ${ready ? "is-hidden" : ""}`} aria-hidden={ready}>
        <div className="loader-inner">
          <div className="loader-brand">MIRROR / ERROR</div>
          <div className="loader-line">
            <span />
          </div>
          <div className="loader-text">INITIALISING PROJECTION</div>
        </div>
      </div>

      {error && (
        <div className="error-panel" role="alert">
          <p className="error-kicker">RENDER PATH UNAVAILABLE</p>
          <p className="error-message">{error}</p>
          <p className="error-note">
            The entrance requires WebGL 2. The mathematics and the written experience remain
            readable; reload to try the environment again.
          </p>
          <button type="button" className="error-button" onClick={() => window.location.reload()}>
            RELOAD ENVIRONMENT
          </button>
        </div>
      )}

      <div className="sr-only">
        <p>
          A continuously rotating four-dimensional hypercube is projected into three dimensions
          inside a monumental obsidian hall. Its eight cubic cells expand and contract, while
          chrome fragments and mirror panels drift independently. The scene responds gently to pointer movement. Scroll or swipe to approach the sculpture,
          or choose the entrance button. The Breach is an artistic passage through the
          projection into eleven suspended gateways. Motion can be reduced with the Motion
          control. Escape returns to observation.
        </p>
      </div>
      <Analytics />
    </div>
  );
}
