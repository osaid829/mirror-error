import { useEffect, useId, useRef, useState } from "react";
import type { GateId } from "../nexus/registry";
import type { EchoAdapter, NavigationReceipt } from "./EchoAdapter";
import { EchoVoiceClient } from "./EchoVoiceClient";
import { EchoTranscript, routeConsent, type Caption } from "./Transcript";
import { decidePresence, firstContactInstruction, observationInstruction, type ObservationContext } from "./EchoPresence";
import { shouldBargeIn } from "./bargeIn";
import "./echo.css";

const TOUR: readonly GateId[] = ["G02", "G05", "G10", "G11"];

type DockPosition = { left: number; top: number };

const moveKeys = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] } as const;

function fitPanel(position: DockPosition, panel: HTMLElement): DockPosition {
  const { width, height } = panel.getBoundingClientRect();
  const left = Math.max(8, Math.min(position.left, window.innerWidth - width - 8));
  const top = Math.max(8, Math.min(position.top, window.innerHeight - height - 8));
  return left === position.left && top === position.top ? position : { left, top };
}

function navigationMessage(receipt: NavigationReceipt) {
  switch (receipt.status) {
    case "awaiting_confirmation": return `Confirm travel to ${receipt.destination}.`;
    case "started": return receipt.destinationId === "manifest" ? "GENESIS is in progress." : `Travel to ${receipt.destination} started.`;
    case "arrived": return `Arrived at ${receipt.destination}.`;
    case "returned": return "Returned to the Nexus.";
    case "declined": return "Travel declined.";
    case "expired": return "The travel offer expired.";
    case "cancelled":
    case "interrupted": return receipt.destinationId === "manifest" ? receipt.reason ?? "GENESIS was cancelled." : "Travel cancelled.";
    default: return receipt.error ?? receipt.reason ?? "Travel could not be completed.";
  }
}

export function EchoInterface({ adapter, onSpeechActive, onVoiceState, onVoiceLevel, activeGateId, inNexus, guided, phase, awake, wakeEcho, heroAvailable, microphoneConsent, navigationPhase, openRequest = 0, onExpand }: {
  adapter: EchoAdapter; onSpeechActive(active: boolean): void; onVoiceState(state: string): void; onVoiceLevel(level: number): void;
  activeGateId: GateId | null; inNexus: boolean; guided: boolean; phase: string; awake: boolean; wakeEcho(): void;
  heroAvailable: boolean; microphoneConsent: boolean; navigationPhase: string;
  openRequest?: number; onExpand?(): void;
}) {
  const panel = useRef<HTMLElement>(null);
  const grip = useRef<HTMLButtonElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const bodyId = useId();
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [position, setPosition] = useState<DockPosition>();
  const [minimized, setMinimized] = useState(true);
  const [tour, setTour] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const lastActivity = useRef(performance.now());
  const heroAt = useRef<number | null>(null);
  const firstContactSent = useRef(false);
  const observations = useRef(0);
  const lastObservationAt = useRef(0);
  const autoConnect = useRef(false);
  const tourIndex = useRef(0);
  const client = useRef<EchoVoiceClient | null>(null);
  const [connection, setConnection] = useState<"offline" | "connecting" | "connected" | "error">("offline");
  const [sessionWasStarted, setSessionWasStarted] = useState(false);
  const connectionRef = useRef(connection);
  connectionRef.current = connection;
  const [proactive, setProactive] = useState(guided);
  const [prompt, setPrompt] = useState("");
  const [pendingMic, setPendingMic] = useState(false);
  const [, refreshOffers] = useState(0);
  const [notice, setNotice] = useState<{ text: string; context: string } | null>(null);
  const setNavigationNotice = (text: string) => setNotice({ text, context: adapter.contextKey() });
  const navigationNotice = notice?.context === adapter.contextKey() ? notice.text : "";
  const [toolReceipts, setToolReceipts] = useState<string[]>([]);
  const navigationUpdate = useRef<NavigationReceipt | null>(null);
  const visitorTurn = useRef<string | null>(null);
  const recentTurn = useRef<string | null>(null);
  const orbRef = useRef("idle");
  const speechOffer = useRef<number | null>(null);
  const spokeThisTurn = useRef(false);
  const speechAction = useRef<string | null>(null);
  const visitorEngaged = useRef(false);
  const activeTurn = useRef(false);
  const request = useRef<AbortController | null>(null);
  const microphoneRequest = useRef(0);
const actionToolThisTurn = useRef(false);
// Event-driven observation triggers
const lastGateId = useRef<GateId | null>(null);
const lastParamChange = useRef<{ gateId: GateId; param: string; previous: number; current: number; readouts: readonly string[] } | null>(null);
const pendingObservation = useRef<ObservationContext | null>(null);
// Exploration engagement tracking
const lastExplorationObservation = useRef<number>(0);
const lastExperimentValues = useRef<readonly number[] | null>(null);
const [microphone, setMicrophone] = useState(false);
  const [muted, setMuted] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [orb, setOrb] = useState("idle");
  const [caption, setCaption] = useState("");
  const [errorText, setErrorText] = useState("");
  const [microphoneError, setMicrophoneError] = useState("");
  const [audioBlocked, setAudioBlocked] = useState(false);
  const nextId = useRef(0);
  const transcript = useRef(new EchoTranscript());
  const [history, setHistory] = useState<(Caption & { id: number })[]>([]);
  const remember = (...items: Caption[]) => {
    if (!items.length) return;
    const numbered = items.map(item => ({ ...item, id: nextId.current++ }));
    setHistory(previous => [...previous, ...numbered].slice(-16));
  };
  const lastNarratedGate = useRef<string | null>(null);
  const introduced = useRef(false);
  const [turnBoundary, setTurnBoundary] = useState(0);
  const handledOpen = useRef(0);
  const stateRef = useRef({ muted, microphone, proactive });
  stateRef.current = { muted, microphone, proactive };
  const stopTour = () => {
    adapter.setTourEnabled(false);
    setTour(false);
  };
  const updateOrb = (state: string) => { orbRef.current = state; setOrb(state); onVoiceState(state); };

  const reportHostAction = (action: Awaited<ReturnType<EchoAdapter["handleExplicitRequest"]>>) => {
    if (!action) return;
    const result = action.result as { success: boolean; status?: string; param?: string; value?: number; error?: string; readouts?: readonly string[]; previousValue?: number };
    setToolReceipts(previous => [...previous, `host:${action.tool}:${result.status ?? (result.success ? "completed" : "rejected")}`].slice(-12));
    if (action.tool === "set_parameter") {
      setNavigationNotice(result.success ? `${result.param}: ${result.value}.` : result.error ?? "The parameter could not be changed.");
      // Parameter change observation: trigger when a parameter is successfully changed
      if (result.success && action.tool === "set_parameter" && typeof result.previousValue === "number" && typeof result.value === "number" && result.previousValue !== result.value) {
        const state = adapter.getWorldState();
        if (state.experiment && state.currentGate) {
          pendingObservation.current = {
            type: "parameter_change",
            gateId: state.currentGate.id,
            paramLabel: result.param ?? "a parameter",
            previousValue: result.previousValue,
            currentValue: result.value,
            readouts: result.readouts ?? [],
          };
        }
      }
    }
  };

  useEffect(() => adapter.subscribeNavigation(receipt => {
    setNavigationNotice(navigationMessage(receipt));
    if (!["awaiting_confirmation", "rejected"].includes(receipt.status)) navigationUpdate.current = receipt;
    refreshOffers(value => value + 1);
  }), [adapter]);
  useEffect(() => { adapter.syncNavigation(); }, [adapter, phase, navigationPhase, activeGateId]);
  const deadline = adapter.offerDeadline;
  useEffect(() => {
    if (deadline === null) return;
    const timer = window.setTimeout(() => { adapter.syncNavigation(); refreshOffers(value => value + 1); }, Math.max(0, deadline - Date.now()) + 10);
    return () => window.clearTimeout(timer);
  }, [adapter, deadline]);

  // A provider turn that never completes must not leave ECHO thinking forever.
  useEffect(() => {
    if (orb !== "thinking" || connection !== "connected") return;
    const timer = window.setTimeout(() => {
      if (orbRef.current !== "thinking") return;
      speechOffer.current = null;
      speechAction.current = null;
      spokeThisTurn.current = false;
      actionToolThisTurn.current = false;
      visitorTurn.current = null;
      recentTurn.current = null;
      activeTurn.current = false;
      adapter.clearOffers();
      setNotice({ text: "ECHO did not finish that response. Ask again or continue manually.", context: adapter.contextKey() });
      setTurnBoundary(value => value + 1);
      onSpeechActive(false);
      const next = stateRef.current.microphone ? "listening" : "idle";
      orbRef.current = next;
      setOrb(next);
      onVoiceState(next);
    }, 25000);
    return () => window.clearTimeout(timer);
  }, [orb, connection, adapter, onSpeechActive, onVoiceState]);

  useEffect(() => {
    if (openRequest === handledOpen.current) return;
    handledOpen.current = openRequest;
    if (!openRequest) return;
    wakeEcho();
    setMinimized(false);
    onExpand?.();
    toggle.current?.focus({ preventScroll: true });
  }, [openRequest, wakeEcho, onExpand]);

  useEffect(() => {
    const voice = new EchoVoiceClient("", adapter);
    client.current = voice;
    voice.onOpen = () => { setConnection("connected"); setErrorText(""); };
    // A live visitor turn authorizes actions against the scene it started in.
    // A tool call that trails turnComplete reuses that turn's captured context;
    // it never silently adopts a scene the visitor changed by hand.
    voice.authorizeTool = name => adapter.authorizeTool(name,
      visitorTurn.current ?? (voice.visitorTurnRecent() ? recentTurn.current : null));
    voice.onVisitorInput = () => {
      const context = adapter.contextKey();
      if (!visitorTurn.current) {
        visitorTurn.current = context;
        recentTurn.current = context;
        activeTurn.current = true;
      }
    };
    voice.onToolsSettled = () => refreshOffers(value => value + 1);
    voice.onToolResult = (name, response) => {
      const readTool = [
        "get_world_state", "get_codex", "get_scientific_content", "get_all_equations", "get_destination_history",
        "manifest_get_generation_status", "manifest_get_active_specification", "manifest_list_parameters", "manifest_get_computed_results",
      ].includes(name);
      const result = response.result as { ok?: boolean; success?: boolean; status?: string; reason?: string } | undefined;
      const failed = Boolean(response.error) || result?.success === false || result?.ok === false ||
        result?.status === "rejected" || result?.status === "failed";
      if (!readTool && !failed) {
        speechAction.current = null;
        actionToolThisTurn.current = true;
        // A successful navigation action advances the scene. Keep the rest of
        // this visitor turn scoped to the scene it produced.
        visitorTurn.current = adapter.contextKey();
        recentTurn.current = visitorTurn.current;
      }
      const status = response.reason ?? result?.reason ?? result?.status ??
        (failed ? "rejected" : "completed");
      setToolReceipts(previous => [...previous, `${name}:${status}`].slice(-12));
    };
    voice.onVoiceLevel = onVoiceLevel;
    voice.onClose = event => {
      stopTour();
      remember(...transcript.current.finish(true));
      speechOffer.current = null;
      spokeThisTurn.current = false;
      speechAction.current = null;
      actionToolThisTurn.current = false;
      visitorTurn.current = null;
      recentTurn.current = null;
      activeTurn.current = false;
      adapter.clearOffers();
      navigationUpdate.current = null;
      microphoneRequest.current++;
      setPendingMic(false); setConnection("offline"); setMicrophone(false); updateOrb("idle"); onSpeechActive(false);
      if (event?.reason === "session_limit") setErrorText("ECHO’s ten-minute Live session ended. Reconnect to continue.");
      else if (event?.reason === "provider_closed") setErrorText(`ECHO’s Live connection closed${event.code ? ` (code ${event.code})` : ""}. Reconnect to continue.`);
      else if (event?.reason === "transport_error") setErrorText("ECHO’s Live transport reported an error. Reconnect to continue.");
      else if (event?.reason === "provider_rejected") setErrorText("The Live service rejected this session. Reconnect to try again.");
      else if (event?.reason === "setup_timeout") setErrorText("ECHO’s Live session did not finish setup in time. Reconnect to try again.");
      else setErrorText("");
    };
    voice.onError = reason => {
      if (reason === "No microphone frames") {
        setMicrophoneError("Microphone permission was granted, but no audio is arriving. Try the mic again or use text.");
        updateOrb("idle");
        return;
      }
      const message = reason === "Live setup timed out" ? "ECHO’s Live session did not finish setup in time. Reconnect to try again."
        : reason.startsWith("Live setup closed") ? `${reason}. Reconnect to try again.`
        : reason === "Live service rejected the session" ? "The Live service rejected this session. Reconnect to try again."
        : reason === "Live connection error" ? "ECHO’s Live transport reported an error. Reconnect to continue."
        : "ECHO could not connect. Manual exploration remains available.";
      setConnection("error"); setErrorText(message); updateOrb("idle"); onSpeechActive(false);
    };
    voice.onVoiceState = updateOrb;
    voice.onMicrophoneChange = active => {
      stateRef.current.microphone = active;
      setPendingMic(false);
      setMicrophone(active);
      if (active) updateOrb("listening");
    };
    voice.onMicrophoneLevel = level => {
      setMicLevel(level);
      if (level > .025) lastActivity.current = performance.now();
      // Barge-in: a real visitor voice over ECHO's own playback stops the old
      // response immediately so the newer instruction is not suppressed.
      if (shouldBargeIn(level, orbRef.current)) {
        voice.interruptAudio(false);
        onSpeechActive(false);
        updateOrb("listening");
      }
    };
    const consumeSpeech = (text: string) => {
      if (!text) return;
      adapter.setVisitorUtterance(text);
      remember({ speaker: "visitor", text });
      if (/\b(stop|pause|end) (the )?tour\b/i.test(text)) stopTour();
      const consent = routeConsent(text);
      if (speechOffer.current !== null && consent !== undefined) {
        adapter.resolveRoute(consent, speechOffer.current);
        visitorTurn.current = null;
      } else if (!speechAction.current) {
        // Keep the visitor's own words even if a tool call arrived before the
        // transcription packet established the turn context.
        speechAction.current = text;
      }
    };
    voice.onReceiveResponse = message => {
      if (message.type === "AUDIO") {
        if (!stateRef.current.muted && voice.playAudio(message.data)) {
          if (voice.playbackBlocked()) setAudioBlocked(true);
          updateOrb("speaking");
          onSpeechActive(true);
        }
      } else if (message.type === "INPUT_TRANSCRIPTION") {
        const text = typeof message.data?.text === "string" ? message.data.text : "";
        if (text && stateRef.current.microphone) {
          lastActivity.current = performance.now();
          visitorEngaged.current = true;
          if (!spokeThisTurn.current) {
            speechOffer.current = adapter.offeredRouteId;
            spokeThisTurn.current = true;
          }
          transcript.current.inputPacket(text, message.data.finished === true);
          setCaption(transcript.current.caption);
          if (!visitorTurn.current) {
            const context = adapter.contextKey();
            visitorTurn.current = context;
            recentTurn.current = context;
            activeTurn.current = true;
            if (speechOffer.current === null) updateOrb("thinking");
          }
          if (message.data.finished === true) consumeSpeech(transcript.current.takeInput());
        }
      } else if (message.type === "OUTPUT_TRANSCRIPTION") {
        if (typeof message.data?.text === "string") {
          transcript.current.outputPacket(message.data.text, message.data.finished === true);
          setCaption(transcript.current.caption);
        }
      } else if (message.type === "TEXT" && typeof message.data === "string") {
        transcript.current.textPacket(message.data);
        setCaption(transcript.current.caption);
      } else if (message.type === "TOOL_CALL") {
        updateOrb("thinking");
      } else if (message.type === "INTERRUPTED") {
        voice.interruptAudio(false);
        remember(...transcript.current.finish(true));
        speechOffer.current = null;
        spokeThisTurn.current = false;
        speechAction.current = null;
        actionToolThisTurn.current = false;
        visitorTurn.current = null;
        recentTurn.current = null;
        activeTurn.current = false;
        adapter.clearOffers();
        refreshOffers(value => value + 1);
        onSpeechActive(false);
        updateOrb("listening");
      } else if (message.type === "TURN_COMPLETE") {
        lastActivity.current = performance.now();
        consumeSpeech(transcript.current.takeInput());
        remember(...transcript.current.finish());
        const text = speechAction.current;
        const turnContext = visitorTurn.current ?? recentTurn.current;
        if (text && turnContext && !adapter.offeredRoute && !actionToolThisTurn.current) {
          void adapter.handleExplicitRequest(text, turnContext).then(action => {
            reportHostAction(action);
            if (!action) return;
            const result = action.result as { success?: boolean; error?: string };
            if (action.tool === "enter_manifest") {
              const receipt = action.result as NavigationReceipt;
              if (receipt.status === "awaiting_confirmation" || receipt.status === "rejected") {
                navigationUpdate.current = receipt;
                setTurnBoundary(value => value + 1);
              }
            } else if (action.tool === "set_parameter" || action.tool === "manifest_set_parameter") {
              if (voice.sendText(`Host completed the visitor's requested action: ${JSON.stringify(action)}. Briefly report the authoritative result, including any error.`)) {
                activeTurn.current = true;
              }
            } else if (result.success === false) {
              if (voice.sendText(`Host rejected the visitor's requested action: ${JSON.stringify(action)}. Briefly report the authoritative failure reason.`)) {
                activeTurn.current = true;
              }
            }
          });
        }
        actionToolThisTurn.current = false;
        speechAction.current = null;
        speechOffer.current = null;
        spokeThisTurn.current = false;
        visitorTurn.current = null;
        activeTurn.current = false;
        setTurnBoundary(value => value + 1);
        onSpeechActive(false);
        updateOrb(stateRef.current.microphone ? "listening" : "idle");
      }
    };
    const hide = () => {
      if (document.hidden) { request.current?.abort(); voice.disconnect(true, "page_hidden"); }
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      request.current?.abort();
      microphoneRequest.current++;
      voice.disconnect(false, "component_unmount"); client.current = null; onSpeechActive(false); onVoiceState("idle"); };
  }, [adapter, onSpeechActive, onVoiceState, onVoiceLevel]);

  useEffect(() => {
    const receipt = navigationUpdate.current;
    if (!receipt || connection !== "connected" || activeTurn.current) return;
    if (!client.current?.sendText(`Host navigation receipt (authoritative data): ${JSON.stringify(receipt)}. Briefly acknowledge the actual outcome. Do not execute tools.`)) return;
    navigationUpdate.current = null;
    activeTurn.current = true;
    lastNarratedGate.current = activeGateId ?? (inNexus ? "Nexus" : null);
  }, [navigationNotice, turnBoundary, connection, activeGateId, inNexus]);

  useEffect(() => {
    lastActivity.current = performance.now();
    if (activeGateId) adapter.recordVisit(activeGateId);

    // Gate entry observation: trigger when visitor enters a new gate interior
    if (activeGateId && activeGateId !== lastGateId.current) {
      const state = adapter.getWorldState();
      const gate = state.currentGate;
      if (gate) {
        pendingObservation.current = {
          type: "gate_entry",
          gateId: gate.id,
          gateName: gate.name,
          gateConcept: gate.concept ?? "a mathematical domain",
        };
      }
      lastGateId.current = activeGateId;
      // Reset exploration timer so ECHO doesn't immediately fire a periodic observation
      lastExplorationObservation.current = performance.now();
      // Reset experiment value tracking for new gate
      lastExperimentValues.current = null;
      lastParamChange.current = null;
    }
    // Nexus return observation: trigger when returning to Nexus from a gate or MANIFEST
    else if (!activeGateId && inNexus && lastGateId.current) {
      pendingObservation.current = { type: "nexus_return" };
      lastGateId.current = null;
      lastExplorationObservation.current = performance.now();
    }
    // MANIFEST arrival observation
    else if (phase === "manifest" && inNexus) {
      // Check if this is a fresh arrival (not already handled)
      pendingObservation.current = { type: "manifest_arrival" };
      lastExplorationObservation.current = performance.now();
    }

    // Experiment completion observation: trigger when experiment activity appears
    const state = adapter.getWorldState();
    if (state.experiment?.activity && state.currentGate && !lastParamChange.current) {
      pendingObservation.current = {
        type: "experiment_complete",
        gateId: state.currentGate.id,
        gateName: state.currentGate.name,
      };
      lastParamChange.current = {
        gateId: state.currentGate.id,
        param: "activity",
        previous: 0,
        current: 1,
        readouts: []
      };
    }
  }, [activeGateId, inNexus, adapter, phase]);

  useEffect(() => {
    const location = activeGateId ?? (inNexus ? "Nexus" : null);
    if (!location || (inNexus && !awake) || !proactive || connection !== "connected" || lastNarratedGate.current === location || activeTurn.current) return;
    const firstNexus = location === "Nexus" && !introduced.current;
    if (firstNexus && visitorEngaged.current) {
      introduced.current = true;
      lastNarratedGate.current = location;
      return;
    }
    const context = adapter.contextKey();
    const timer = window.setTimeout(() => {
      if (document.hidden || activeTurn.current || adapter.contextKey() !== context) return;
      const direction = firstNexus
        ? "Introduce yourself briefly and leave the observer an opening to speak."
        : location === "G11"
          ? "Leave room for the convergence. Offer one restrained observation and distinguish the artistic scene from the theoretical model."
          : location === "Nexus"
            ? "Acknowledge the return briefly only if there is a useful next discovery. Skip reintroducing yourself."
            : tour
              ? "Draw attention to one real feature and invite one concrete observation or prediction. Keep it brief."
              : "Point out one real detail worth noticing. Leave the observer room to explore.";
      if (client.current?.sendText(`Read-only arrival at ${location}. Get current world state before replying. ${direction} Do not execute actions.`)) {
        lastNarratedGate.current = location;
        if (firstNexus) introduced.current = true;
        activeTurn.current = true;
      }
    }, location === "G11" ? 2600 : 450);
    return () => window.clearTimeout(timer);
  }, [activeGateId, inNexus, awake, connection, proactive, adapter, tour, turnBoundary]);

  useEffect(() => {
    if (!tour || connection !== "connected" || (!inNexus && !activeGateId)) return;
    const touch = () => { lastActivity.current = performance.now(); };
    const key = (event: KeyboardEvent) => { touch(); if (event.key === "Escape") stopTour(); };
    document.addEventListener("pointerdown", touch);
    document.addEventListener("keydown", key);
    const timer = window.setInterval(() => {
      if (document.hidden || activeTurn.current || performance.now() - lastActivity.current < (inNexus && tourIndex.current === 0 ? 6500 : 22000)) return;
      if (tourIndex.current >= TOUR.length) { stopTour(); return; }
      const gate = TOUR[tourIndex.current];
      lastActivity.current = performance.now();
      if (gate === activeGateId || adapter.selectGate(gate).success) tourIndex.current++;
    }, 450);
    return () => {
      clearInterval(timer);
      document.removeEventListener("pointerdown", touch);
      document.removeEventListener("keydown", key);
    };
  }, [activeGateId, inNexus, tour, connection, adapter]);

  const connect = async () => {
    const voice = client.current;
    if (!voice || request.current || connection === "connecting" || connection === "connected") return;
    setSessionWasStarted(true);
    wakeEcho();
    const abort = new AbortController();
    request.current = abort;
    const timeout = window.setTimeout(() => abort.abort(), 12000);
    setConnection("connecting"); setErrorText("");
    try {
      const playback = voice.initPlayback().catch(() => {});
      const token = fetch("/api/echo/token", { method: "POST", credentials: "same-origin", signal: abort.signal });
      const [response] = await Promise.all([token, playback]);
      if (!response.ok) throw new Error("token endpoint rejected request");
      const body = await response.json();
      if (client.current !== voice || abort.signal.aborted) return;
      if (typeof body.token !== "string" || !body.token) throw new Error("empty token");
      voice.setToken(body.token);
      voice.connect();
    } catch {
      if (client.current === voice && request.current === abort) {
        voice.disconnect();
        if (!document.hidden) {
          setConnection("error");
          setErrorText("ECHO is offline. Manual exploration is available.");
        }
      }
    } finally {
      clearTimeout(timeout);
      if (request.current === abort) request.current = null;
    }
  };

  useEffect(() => {
    if (!heroAvailable) return;
    heroAt.current ??= performance.now();
  }, [heroAvailable]);

  // One automatic session per visit, and only for a guided visitor who has
  // already authorized entry. Reconnects stay explicit.
  useEffect(() => {
    if (!heroAvailable || !guided || autoConnect.current) return;
    const timer = window.setTimeout(() => {
      autoConnect.current = true;
      if (document.hidden || connectionRef.current !== "offline") return;
      void connect();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [heroAvailable, guided]);

  // Leaving the Hero before the greeting lands hands the introduction to the
  // Nexus arrival, so the first contact is never replayed out of context.
  useEffect(() => {
    if (phase !== "observation") firstContactSent.current = true;
  }, [phase]);

  useEffect(() => {
    // Only explicit visitor intent resets the activity timer, not passive pointer moves.
    // This allows idle observations to fire during passive viewing while still
    // respecting explicit interaction.
    const onExplicitIntent = () => { lastActivity.current = performance.now(); };
    document.addEventListener("pointerdown", onExplicitIntent, { passive: true });
    document.addEventListener("keydown", onExplicitIntent);
    document.addEventListener("input", onExplicitIntent);
    // Button clicks and form submits are explicit intent
    document.addEventListener("click", onExplicitIntent, true);
    return () => {
      document.removeEventListener("pointerdown", onExplicitIntent);
      document.removeEventListener("keydown", onExplicitIntent);
      document.removeEventListener("input", onExplicitIntent);
      document.removeEventListener("click", onExplicitIntent, true);
    };
  }, []);

  // Browser autoplay policy can suspend playback created before a gesture.
  useEffect(() => {
    const unlock = () => {
      setAudioBlocked(false);
      void client.current?.resumePlayback();
    };
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    if (connection !== "connected") return;
    const tick = () => {
      const now = performance.now();
      const common = {
        now,
        heroAvailableAt: heroAt.current,
        lastVisitorActivity: lastActivity.current,
        guidance: proactive,
        connection,
        visible: !document.hidden,
        speaking: activeTurn.current,
        phase,
        observationCount: observations.current,
        lastObservationAt: lastObservationAt.current,
      } as const;

      // Process any pending event-driven observation first
      if (pendingObservation.current) {
        const ctx = pendingObservation.current;
        pendingObservation.current = null;
        if (client.current?.sendText(observationInstruction(ctx))) {
          observations.current += 1;
          lastObservationAt.current = now;
          activeTurn.current = true;
          updateOrb("thinking");
        }
        return;
      }

      if (!firstContactSent.current) {
        const decision = decidePresence({ ...common, firstContactDone: false });
        if (decision !== "first-contact") return;
        const state = adapter.getWorldState();
        const name = typeof state.observerName === "string" ? state.observerName : null;
        if (client.current?.sendText(firstContactInstruction(name, microphoneConsent))) {
          firstContactSent.current = true;
          introduced.current = true;
          lastObservationAt.current = now;
          activeTurn.current = true;
          updateOrb("thinking");
        }
        return;
      }

      // Compute location once for the entire tick
      const currentLocation = activeGateId ?? (inNexus ? "Nexus" : "Observation");
      if (!currentLocation || tour) return;

      // 1. Periodic exploration engagement: every ~50s during active guided exploration
      // This ensures ECHO stays present and curious during active exploration,
      // not just after 30s of silence.
      const EXPLORATION_INTERVAL_MS = 50_000;
      if (proactive && !activeTurn.current && currentLocation && inNexus) {
        const timeSinceLastExploration = now - lastExplorationObservation.current;
        if (timeSinceLastExploration >= EXPLORATION_INTERVAL_MS) {
          const state = adapter.getWorldState();
          const ctx = state.experiment
            ? { type: "parameter_change" as const, gateId: state.currentGate?.id ?? currentLocation, paramLabel: "the experiment", previousValue: 0, currentValue: 0, readouts: state.readouts ?? [] }
            : { type: "idle" as const, location: currentLocation };
          if (client.current?.sendText(observationInstruction(ctx))) {
            observations.current += 1;
            lastObservationAt.current = now;
            lastExplorationObservation.current = now;
            activeTurn.current = true;
            updateOrb("thinking");
          }
          return;
        }
      }

      // 2. Detect manual parameter changes by polling experiment instrument values
      // This catches UI slider changes that don't go through host tool calls.
      const state = adapter.getWorldState();
      if (state.experiment?.instrument) {
        const currentValues = state.experiment.instrument.getSnapshot().values;
        const prevValues = lastExperimentValues.current;
        if (prevValues && currentValues.length === prevValues.length) {
          for (let i = 0; i < currentValues.length; i++) {
            if (Math.abs(currentValues[i] - prevValues[i]) > 1e-6) {
              const param = state.experiment.parameters[i];
              if (param) {
                pendingObservation.current = {
                  type: "parameter_change",
                  gateId: state.currentGate?.id ?? currentLocation,
                  paramLabel: param.label,
                  previousValue: prevValues[i],
                  currentValue: currentValues[i],
                  readouts: state.readouts ?? [],
                };
                lastExperimentValues.current = currentValues;
                break; // Process one change per tick
              }
            }
          }
        }
        lastExperimentValues.current = currentValues;
      }

      // 3. Experiment completion detection: when activity appears and wasn't there before
      if (state.experiment?.activity && state.currentGate && !lastParamChange.current) {
        pendingObservation.current = {
          type: "experiment_complete",
          gateId: state.currentGate.id,
          gateName: state.currentGate.name,
        };
        lastParamChange.current = { gateId: state.currentGate.id, param: "activity", previous: 0, current: 1, readouts: [] };
      }

      // Process pending event-driven observation
      if (pendingObservation.current) {
        const ctx = pendingObservation.current;
        pendingObservation.current = null;
        if (client.current?.sendText(observationInstruction(ctx))) {
          observations.current += 1;
          lastObservationAt.current = now;
          activeTurn.current = true;
          updateOrb("thinking");
        }
        return;
      }

      if (!firstContactSent.current) {
        const decision = decidePresence({ ...common, firstContactDone: false });
        if (decision !== "first-contact") return;
        const name = typeof state.observerName === "string" ? state.observerName : null;
        if (client.current?.sendText(firstContactInstruction(name, microphoneConsent))) {
          firstContactSent.current = true;
          introduced.current = true;
          lastObservationAt.current = now;
          activeTurn.current = true;
          updateOrb("thinking");
        }
        return;
      }

      if (!currentLocation || tour) return;
      if (decidePresence({ ...common, firstContactDone: true }) !== "observe") return;
      if (client.current?.sendText(observationInstruction({ type: "idle", location: currentLocation }))) {
        observations.current += 1;
        lastObservationAt.current = now;
        activeTurn.current = true;
        updateOrb("thinking");
      }
    };
    tick();
    const timer = window.setInterval(tick, 750);
    return () => window.clearInterval(timer);
  }, [connection, proactive, phase, adapter, microphoneConsent, activeGateId, inNexus, tour]);

  const toggleMicrophone = async (joining = false) => {
    const voice = client.current;
    if (!voice) return;
    if (microphone || pendingMic) {
      if (pendingMic) {
        microphoneRequest.current++;
        setPendingMic(false);
        setMicrophoneError("");
      }
      voice.stopMicrophone(); updateOrb("idle"); return;
    }
    if (!joining && connection !== "connected") return;
    wakeEcho();
    setPendingMic(true);
    setMicrophoneError("");
    const requestId = ++microphoneRequest.current;
    try {
      await voice.startMicrophone();
    } catch (error) {
      if (requestId !== microphoneRequest.current) return;
      setMicrophoneError(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Microphone access was declined. You can still use text or explore manually."
        : "Could not start the microphone. Check your input device, or use text.");
      updateOrb("idle");
      setPendingMic(false);
    }
  };

  const interrupt = () => {
    remember(...transcript.current.finish(true));
    speechOffer.current = null;
    spokeThisTurn.current = false;
    speechAction.current = null;
    actionToolThisTurn.current = false;
    activeTurn.current = false;
    lastActivity.current = performance.now();
    visitorTurn.current = null;
    adapter.clearOffers();
    refreshOffers(value => value + 1);
    client.current?.interruptAudio();
    onSpeechActive(false);
    updateOrb(microphone ? "listening" : "idle");
  };
  const toggleMute = () => {
    const next = !stateRef.current.muted;
    if (next) {
      client.current?.clearPlayback();
      onSpeechActive(false);
      onVoiceLevel(0);
    }
    stateRef.current.muted = next;
    setMuted(next);
  };
  const stateLabel = orb === "listening" && !microphone ? "idle" : orb;
  const transmigrationPending = adapter.hasTransmigrationOffer;
  const route = adapter.offeredRoute;
  const routeId = adapter.offeredRouteId;
  const confirmTransmigration = () => {
    const granted = adapter.grantTransmigrationConsent();
    if (granted.success) adapter.confirmTransmigration();
    refreshOffers(value => value + 1);
  };

  const startTour = () => {
    tourIndex.current = 0;
    lastActivity.current = performance.now();
    adapter.setTourEnabled(true);
    adapter.setExplorationMode("guided");
    setProactive(true);
    setTour(true);
  };

  useEffect(() => { adapter.onStartTour = startTour; return () => { adapter.onStartTour = null; }; }, [adapter]);

  const movePanel = (left: number, top: number) => {
    if (panel.current) setPosition(fitPanel({ left, top }, panel.current));
  };

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const fit = () => setPosition(current => current && fitPanel(current, element));
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);

  const connected = connection === "connected";
  const disconnect = () => {
    const pending = request.current;
    request.current = null;
    pending?.abort();
    client.current?.disconnect(true, "manual");
    setErrorText("");
    setMicrophoneError("");
    setConnection("offline");
  };
  const offersTravel = Boolean(route || transmigrationPending);
  const exploration = phase === "nexus";
  const compactVoice = microphone || pendingMic || connection !== "offline" || sessionWasStarted;
  const expanded = !minimized && (exploration || compactVoice);
  const statusText = connection === "connecting" ? "Connecting" : tour ? "Tour active" :
    connection === "error" ? "Offline" : !connected ? (sessionWasStarted ? "Disconnected" : "Standby") : stateLabel === "idle" ? "Connected" : stateLabel;

  const resetDock = () => {
    setPosition(undefined);
    grip.current?.focus({ preventScroll: true });
  };

  return <aside ref={panel} className="echo-console" data-positioned={Boolean(position)} data-expanded={expanded} data-connection={connection}
    data-tool-receipts={toolReceipts.join(" ")} hidden={!exploration && !compactVoice} style={position}
    aria-label="ECHO environmental intelligence" data-nexus-ui onWheel={event => event.stopPropagation()}>
    <header className="echo-console-heading">
      {((exploration && awake) || compactVoice) && <button ref={grip} className="echo-grip" type="button" aria-label="Move ECHO panel"
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home"
        title="Drag to move. Arrow keys move the panel. Home resets its position."
        onDoubleClick={resetDock}
        onPointerDown={event => {
          const box = panel.current?.getBoundingClientRect();
          if (!box || !event.isPrimary || event.button !== 0) return;
          drag.current = { id: event.pointerId, x: event.clientX - box.left, y: event.clientY - box.top };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          const anchor = drag.current;
          if (anchor?.id === event.pointerId) movePanel(event.clientX - anchor.x, event.clientY - anchor.y);
        }}
        onLostPointerCapture={event => { if (drag.current?.id === event.pointerId) drag.current = null; }}
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          const box = panel.current?.getBoundingClientRect();
          const offset = moveKeys[event.key as keyof typeof moveKeys];
          if (event.key !== "Home" && (!box || !offset)) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Home") resetDock();
          else if (box && offset) movePanel(box.left + offset[0], box.top + offset[1]);
        }}>
        <span className="echo-grip-mark" aria-hidden="true" />
        <span className="echo-core" aria-hidden="true" data-state={stateLabel}>
          <span className="echo-core-orbit" /><span className="echo-core-glass" /><span className="echo-core-pearl" />
        </span>
        <span className="echo-wordmark">ECHO</span>
      </button>}
      <span className="echo-state" role="status">{statusText}</span>
      {microphone || pendingMic ? <button className="nexus-button echo-voice-control" type="button" onClick={() => void toggleMicrophone()}>
        {microphone ? "Mic live · Stop mic" : "Cancel mic request"}
      </button> : (exploration || compactVoice) && <button className="nexus-button echo-voice-control" type="button"
        aria-label="Speak to ECHO. ECHO can navigate the gates, run experiments, explain the science, and create constructions in MANIFEST."
        title={microphoneConsent
          ? "Speak to ECHO. Microphone use was approved at entry; the browser will still confirm. ECHO never opens the mic on her own."
          : "Speak to ECHO. ECHO can navigate the gates, run experiments, explain the science, and create constructions in MANIFEST. Microphone audio goes to Gemini. Direct requests control the environment."}
        onClick={() => {
          void toggleMicrophone(true);
          if (!connected) void connect();
        }} disabled={connection === "connecting"}>Speak to ECHO</button>}
      {tour && !expanded && <button type="button" className="nexus-button echo-voice-control" onClick={stopTour}>Stop tour</button>}
      {(connected || connection === "connecting") && <button type="button" className="nexus-button echo-voice-control" onClick={disconnect}>Disconnect</button>}
      {connected && <button type="button" className="nexus-button echo-voice-control" aria-pressed={muted} onClick={toggleMute}>{muted ? "Unmute" : "Mute"}</button>}
      {position && <button className="echo-window-button" type="button" aria-label="Reset ECHO position"
        title="Reset ECHO position" onClick={resetDock}><span aria-hidden="true">↺</span></button>}
      {(exploration || compactVoice) && <button ref={toggle} className="echo-window-button echo-toggle" type="button"
        aria-expanded={expanded} aria-controls={bodyId} aria-label={expanded ? "Minimize ECHO" : "Open ECHO"}
        title={expanded ? "Minimize ECHO" : "Open ECHO"}
        onClick={() => {
          wakeEcho();
          if (minimized) {
            setMinimized(false);
            onExpand?.();
          } else setMinimized(true);
        }}><span aria-hidden="true" /></button>}
      {exploration && awake && <span className="echo-capability" aria-hidden="true">Navigate · Experiment · Explain · Create</span>}
    </header>
    {captionsEnabled && <span className="sr-only" aria-live="polite">{caption}</span>}
    {captionsEnabled && caption && !expanded && <p className="echo-caption echo-caption-inline" aria-hidden="true">{caption}</p>}
    {audioBlocked && <p className="echo-notice echo-audio" role="status">Your browser is holding ECHO’s voice. Click anywhere to enable audio; captions stay live.</p>}
    <div id={bodyId} className="echo-body" hidden={!expanded}>
      {navigationPhase === "manifest" && <div className="echo-invitation">
        <p>ECHO operates this laboratory.</p>
        <small>Ask ECHO to construct a wave, surface, or curve, adjust its parameters, or explain what changed.</small>
      </div>}
      {!connected && <button className="nexus-button echo-primary" type="button"
        onClick={() => void connect()} disabled={connection === "connecting"}>
        {connection === "connecting" ? "Connecting…" : "Connect to ECHO"}
      </button>}
      {connected && <form className="echo-compose" onSubmit={async event => {
        event.preventDefault();
        const text = prompt.trim();
        if (!text) return;
        const consent = routeConsent(text);
        if (routeId !== null && consent !== undefined) {
          remember({ speaker: "visitor", text });
          adapter.resolveRoute(consent, routeId);
          setPrompt("");
          return;
        }
        if (activeTurn.current) return;
        if (/^(stop|pause|end) (the )?tour[.!]?$/i.test(text)) { remember({ speaker: "visitor", text }); stopTour(); setPrompt(""); return; }
        lastActivity.current = performance.now();
        const contextKey = adapter.contextKey();
        activeTurn.current = true;
        const action = await adapter.handleExplicitRequest(text, contextKey);
        reportHostAction(action);
        visitorTurn.current = action ? null : contextKey;
        const context = adapter.getWorldState();
        const instruction = action
          ? `The host has already handled this request. State the exact result briefly and do not repeat the action: ${JSON.stringify(action)}`
          : "The visitor explicitly submitted a request. Use the current host state. If the visitor asks for a supported action, call the matching tool and report its actual result.";
        const message = `${instruction}\nHOST STATE: ${JSON.stringify(context)}\nVISITOR REQUEST: ${JSON.stringify(text)}`;
        const sent = action ? client.current?.sendText(message) : client.current?.sendVisitorText(message);
        if (!sent) {
          visitorTurn.current = null;
          activeTurn.current = false;
          if (action) remember({ speaker: "visitor", text });
          return;
        }
        visitorEngaged.current = true;
        transcript.current.typedMessage(text);
        remember({ speaker: "visitor", text });
        updateOrb("thinking");
        setPrompt("");
      }}>
        <input aria-label="Ask ECHO using text" placeholder="Ask ECHO" maxLength={400} value={prompt} onChange={event => setPrompt(event.currentTarget.value)} />
        <button className="nexus-button echo-primary" type="submit" disabled={!prompt.trim()}>Send</button>
      </form>}
      {(connected || tour) && <div className="echo-row">
        {connected && <button className="nexus-button" type="button" onClick={interrupt}>Interrupt</button>}
        {tour ? <button className="nexus-button" type="button" onClick={stopTour}>Stop tour</button> :
          <button className="nexus-button" type="button" onClick={startTour}>Start automatic tour</button>}
      </div>}
      {microphone && <div className="echo-mic"><span>Mic live</span><meter min={0} max={.22} value={Math.min(.22, micLevel)} aria-label="Microphone input level" /></div>}
      {captionsEnabled && caption && <p className="echo-caption" aria-hidden="true">{caption}</p>}
      {captionsEnabled && history.length > 0 && <details className="echo-transcript"><summary>Recent transmission</summary><ol>{history.map(item => <li key={item.id} data-speaker={item.speaker}><b>{item.speaker === "echo" ? "ECHO" : "YOU"}</b> {item.text}{item.interrupted ? " [interrupted]" : ""}</li>)}</ol></details>}
      {connected && <details className="echo-settings">
        <summary>Voice &amp; guidance</summary>
        <div className="echo-row">
          <button className="nexus-button" type="button" aria-pressed={proactive} onClick={() => {
            adapter.setExplorationMode(proactive ? "independent" : "guided");
            if (proactive) stopTour();
            if (proactive && !visitorTurn.current && activeTurn.current) interrupt();
            setProactive(!proactive);
          }}>{proactive ? "Guidance on" : "Guidance off"}</button>
          <button className="nexus-button" type="button" onClick={toggleMute} aria-pressed={muted}>{muted ? "Unmute" : "Mute"}</button>
          <button className="nexus-button" type="button" onClick={() => setCaptionsEnabled(value => !value)} aria-pressed={captionsEnabled}>{captionsEnabled ? "Captions on" : "Captions off"}</button>
        </div>
      </details>}
    </div>
    {(exploration || phase === "genesis") && offersTravel && <div className="echo-offer" role="group" aria-label="Confirm travel">
      <p>{route ? `Travel to ${route}?` : "Accept ECHO’s proposed passage?"}</p>
      <div className="echo-row">
        <button className="nexus-button echo-primary" type="button" onClick={() => {
          if (route) adapter.resolveRoute(true, routeId ?? undefined);
          else confirmTransmigration();
        }}>Go</button>
        <button className="nexus-button" type="button" onClick={() => {
          if (route) adapter.resolveRoute(false, routeId ?? undefined);
          else adapter.declineTransmigration();
        }}>Stay</button>
      </div>
    </div>}
    {(exploration || phase === "genesis") && navigationNotice && !offersTravel && <p className="echo-notice" role="status">{navigationNotice}</p>}
    {(errorText || microphoneError) && <p className="echo-error echo-notice" role="status">{errorText || microphoneError}</p>}
  </aside>;
}
