import { measurementChanges } from "../../echo/measurementChanges";
import type { HeroScene } from "../../HeroScene";
import "../styles/manifest.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ManifestSpec, MaterialPreset } from "../spec/manifestSpec";
import type { GeometryStats, ComputedReadout } from "../math/geometryBuilder";
import { FLAGSHIP_PRESETS } from "../math/presets";
import {
  validateManifestSpec,
  validateParameterValues,
  type CompiledManifest,
  type ValidationIssue,
} from "../math/validator";
import {
  generateManifestFromPrompt,
  type ProviderHealth,
  type ProviderMode,
} from "../translator/providerClient";
import {
  ManifestationChoreographer,
  PHASE_LABELS,
  type ChoreographyState,
} from "../choreography/manifestation";
import { ManifestScene, type SceneMetrics } from "../render/ManifestScene";
import {
  MANIFEST_ECHO_CAPABILITIES,
  ManifestEchoBridge,
  parameterRangeError,
  quantizeParam,
} from "../bridge/echoBridge";

type SheetTab = "controls" | "inquiry" | "experiment" | "echo";

const QUICK_INTENTIONS = [
  "Interference between two circular waves",
  "Saddle surface y = 0.25*(x^2 - z^2) + 0.3*cos(4*r)",
  "Parametric 3, 5 torus knot",
  "Triple-twisted Möbius strip",
  "3D Lissajous curve 3, 4, 5",
  "Enneper minimal surface",
];

export function ManifestApp({ host, visit, reducedMotion, presented, providerMode, setProviderMode, serverHealth, onExit, onMountError }: {
  host: HeroScene;
  visit: AbortSignal;
  reducedMotion: boolean;
  presented: boolean;
  providerMode: ProviderMode;
  setProviderMode: (change: (mode: ProviderMode) => ProviderMode) => void;
  serverHealth: ProviderHealth | null;
  onExit: () => void;
  onMountError: (message: string) => void;
}) {
  const sceneRef = useRef<ManifestScene | null>(null);
  const choreographerRef = useRef<ManifestationChoreographer>(new ManifestationChoreographer());

  const [sheetOpen, setSheetOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<SheetTab>("controls");
  const [animating, setAnimating] = useState(!reducedMotion);
  const [wireframe, setWireframe] = useState(true);
  const [promptInput, setPromptInput] = useState(FLAGSHIP_PRESETS[0].prompt);

  const [activeSpec, setActiveSpec] = useState<ManifestSpec>(FLAGSHIP_PRESETS[0]);
  const [paramValues, setParamValues] = useState<number[]>(() =>
    FLAGSHIP_PRESETS[0].parameters.map((p) => p.initial),
  );

  const activeSpecRef = useRef<ManifestSpec | null>(FLAGSHIP_PRESETS[0]);
  const paramValuesRef = useRef<number[]>(FLAGSHIP_PRESETS[0].parameters.map((p) => p.initial));
  const compiledRef = useRef<CompiledManifest | null>(null);
  const [materialPreset, setMaterialPreset] = useState<MaterialPreset>(FLAGSHIP_PRESETS[0].materialPreset);
  const [stats, setStats] = useState<GeometryStats | null>(null);
  const [metrics, setMetrics] = useState<SceneMetrics>({
    fps: 60,
    p50: 16.7,
    p95: 16.7,
    dpr: 1,
    drawCalls: 0,
    triangles: 0,
    vertexCount: 0,
    quality: "full",
  });

  const [choreography, publishChoreography] = useState<ChoreographyState>({
    phase: "idle",
    emergeProgress: 1,
    materialProgress: 1,
    intention: FLAGSHIP_PRESETS[0].prompt,
    message: "",
  });
  const [statusMessage, setStatusMessage] = useState<{ text: string; isError: boolean } | null>(null);

  // Experiment workflow state
  const [experimentBaseline, setExperimentBaseline] = useState<{
    specId: string;
    paramValues: number[];
    readouts: ComputedReadout[];
    timestamp: number;
  } | null>(null);
  const [experimentComparison, setExperimentComparison] = useState<{
    changed: Array<{ id: string; label: string; baseline: string; current: string; unit?: string; diff?: string }>;
    unchanged: Array<{ id: string; label: string; value: string; unit?: string }>;
  } | null>(null);

  // Educational encounter state (§8)
  const [predictionChoice, setPredictionChoice] = useState<number | null>(null);
  const [hasManipulated, setHasManipulated] = useState(false);
  const [explanationRevealed, setExplanationRevealed] = useState(false);

  // ECHO capability output log
  const [echoOutput, setEchoOutput] = useState<string>("");

  const generation = useRef(choreography);
  const setChoreography = useCallback((next: ChoreographyState | ((state: ChoreographyState) => ChoreographyState)) => {
    generation.current = typeof next === "function" ? next(generation.current) : next;
    publishChoreography(generation.current);
  }, []);
  const lastError = useRef<string | null>(null);
  const showStatus = useCallback((status: { text: string; isError: boolean } | null) => {
    lastError.current = status?.isError ? status.text : null;
    setStatusMessage(status);
  }, []);

  const resetEncounterState = useCallback(() => {
    setPredictionChoice(null);
    setHasManipulated(false);
    setExplanationRevealed(false);
  }, []);

  const runValidatedSpec = useCallback(
    async (specCandidate: ManifestSpec, note: string, instant = false) => {
      if (visit.aborted || !sceneRef.current) return { ok: false, error: "The MANIFEST visit ended." };
      const choreographer = choreographerRef.current;
      const signal = choreographer.beginIntention(specCandidate.prompt, (s) => setChoreography(s));
      showStatus(null);

      choreographer.markValidating(specCandidate.prompt, (s) => setChoreography(s));
      await Promise.resolve();
      if (signal.aborted) return { ok: false, error: "Cancelled before validation completed." };

      const validation = validateManifestSpec(specCandidate);
      if (!validation.ok) {
        const msg = validation.issues.map((i) => `${i.path || "spec"}: ${i.message}`).join("; ");
        setChoreography({
          phase: "rejected",
          emergeProgress: 0,
          materialProgress: 0,
          intention: specCandidate.prompt,
          message: msg,
        });
        showStatus({ text: msg, isError: true });
        return { ok: false, error: msg };
      }

      const nextSpec = validation.spec;
      const nextParams = nextSpec.parameters.map((p) => p.initial);
      let mountError: string | null = null;

      const ok = await choreographer.playValidatedEmergence(
        nextSpec.prompt,
        instant || reducedMotion,
        signal,
        () => {
          try {
            const scene = sceneRef.current;
            if (scene) {
              const initialStats = scene.loadManifest(nextSpec, validation.compiled, nextParams);
              setStats(initialStats);
            }
            activeSpecRef.current = nextSpec;
            paramValuesRef.current = nextParams;
            compiledRef.current = validation.compiled;
            setActiveSpec(nextSpec);
            setParamValues(nextParams);
            setMaterialPreset(nextSpec.materialPreset);
            resetEncounterState();
            // Invalidate experiment baseline when construction changes
            setExperimentBaseline(null);
            setExperimentComparison(null);
          } catch (error) {
            mountError = error instanceof Error ? error.message : "Mathematical construction failed.";
            choreographer.abort();
            setChoreography({
              phase: "rejected",
              emergeProgress: 0,
              materialProgress: 0,
              intention: nextSpec.prompt,
              message: mountError,
            });
            showStatus({ text: mountError, isError: true });
          }
        },
        (s) => {
          setChoreography(s);
          sceneRef.current?.setChoreographyProgress(s.emergeProgress, s.materialProgress);
        },
      );

      if (mountError) return { ok: false, error: mountError };
      if (!ok) return { ok: false, error: "Manifestation interrupted." };
      showStatus({ text: note, isError: false });
      return { ok: true, specId: nextSpec.id };
    },
    [reducedMotion, resetEncounterState, setChoreography, showStatus, visit],
  );

  const handlePromptSubmit = useCallback(
    async (rawPrompt: string) => {
      const trimmed = rawPrompt.trim();
      if (visit.aborted || !sceneRef.current) return { ok: false, error: "The MANIFEST visit ended." };
      const choreographer = choreographerRef.current;
      const signal = choreographer.beginIntention(trimmed, (s) => setChoreography(s));
      showStatus(null);

      choreographer.markValidating(trimmed, (s) => setChoreography(s));
      const translation = await generateManifestFromPrompt(trimmed, providerMode, signal);
      if (signal.aborted) return { ok: false, error: "Request cancelled." };
      if (!translation.ok && translation.code === "cancelled") {
        setChoreography((prev) => ({
          ...prev,
          phase: "cancelled",
          emergeProgress: 0,
          materialProgress: 0,
          message: "Request cancelled before a specification was returned.",
        }));
        showStatus({ text: "Request cancelled.", isError: false });
        return { ok: false, error: "Request cancelled." };
      }
      if (!translation.ok) {
        const details = translation.issues?.slice(0, 3)
          .map(issue => `${issue.path}: ${issue.message}`.slice(0, 180)).join("; ");
        const message = details ? `${translation.error} ${details}` : translation.error;
        setChoreography({
          phase: "rejected",
          emergeProgress: 0,
          materialProgress: 0,
          intention: trimmed,
          message,
        });
        showStatus({ text: message, isError: true });
        return { ok: false, error: translation.error };
      }
      return runValidatedSpec(translation.spec, translation.note, false);
    },
    [providerMode, runValidatedSpec, setChoreography, showStatus, visit],
  );

  const handleSetParam = useCallback(
    (index: number, raw: number) => {
      const spec = activeSpecRef.current;
      if (visit.aborted || !spec || !sceneRef.current?.getSnapshotStats()) return { success: false, error: "No active construction." };
      const param = spec.parameters[index];
      if (!param || !Number.isFinite(raw)) return { success: false, error: "Invalid parameter." };
      const rangeError = parameterRangeError(raw, param);
      if (rangeError) {
        showStatus({ text: `Parameter rejected — last valid construction preserved. ${rangeError}`, isError: true });
        return { success: false, error: rangeError };
      }

      const previousValue = paramValuesRef.current[index];
      const nextVal = quantizeParam(raw, param);
      const next = paramValuesRef.current.slice();
      next[index] = nextVal;

      let compiled = compiledRef.current;
      if (!compiled) {
        const revalidated = validateManifestSpec(spec);
        if (!revalidated.ok) {
          return {
            success: false,
            error: "Active specification is no longer valid.",
            issues: revalidated.issues,
          };
        }
        compiled = revalidated.compiled;
        compiledRef.current = compiled;
      }
      const issues: ValidationIssue[] = validateParameterValues(spec, compiled, next);
      if (issues.length > 0) {
        const message = issues.map((i) => `${i.path || "parameters"}: ${i.message}`).join("; ");
        showStatus({ text: `Parameter rejected — last valid construction preserved. ${message}`, isError: true });
        return { success: false, error: message, issues };
      }

      const previousReadouts = sceneRef.current?.getSnapshotStats()?.readouts.map(reading => ({ ...reading })) ?? [];
      let updatedStats: GeometryStats | null = null;
      try {
        updatedStats = sceneRef.current?.updateParameters(next) ?? null;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Mathematical evaluation failed.";
        showStatus({ text: `Parameter rejected — last valid construction preserved. ${message}`, isError: true });
        return { success: false, error: message };
      }

      paramValuesRef.current = next;
      setParamValues(next);
      setHasManipulated(true);
      if (updatedStats) setStats(updatedStats);
      showStatus({ text: `Parameter ${param.id} = ${nextVal} verified.`, isError: false });
      const readouts = updatedStats?.readouts ?? [];
      return {
        success: true,
        id: param.id,
        value: nextVal,
        previousValue,
        currentValue: nextVal,
        readouts,
        ...measurementChanges(previousReadouts, readouts, reading => reading.id),
        supportedRelationships: readouts.some(reading => reading.id === "wavelength")
          ? ["The wavelength readout is λ = 2π/k. Holding wavenumber k fixed leaves wavelength unchanged."]
          : [],
      };
    },
    [showStatus, visit],
  );

  const handleCancelOrClear = useCallback((mode: "cancel" | "clear") => {
    choreographerRef.current.abort();
    if (mode === "clear") {
      sceneRef.current?.clearConstruction();
      setStats(null);
      setExperimentBaseline(null);
      setExperimentComparison(null);
      setChoreography({
        phase: "idle",
        emergeProgress: 0,
        materialProgress: 0,
        intention: "",
        message: "Construction cleared.",
      });
      showStatus({ text: "Active construction cleared.", isError: false });
      return { ok: true, phase: "idle" as const };
    }
    sceneRef.current?.setChoreographyProgress(1, 1);
    setChoreography((prev) => ({
      ...prev,
      phase: "cancelled",
      emergeProgress: 1,
      materialProgress: 1,
      message: "Manifestation sequence aborted.",
    }));
    showStatus({ text: "Manifestation interrupted safely.", isError: false });
    return { ok: true, phase: "cancelled" as const };
  }, [setChoreography, showStatus]);

  const captureExperimentBaseline = useCallback(() => {
    const spec = activeSpecRef.current;
    const scene = sceneRef.current;
    if (!spec || !scene) {
      showStatus({ text: "No active construction to baseline.", isError: true });
      return;
    }
    const currentStats = scene.getSnapshotStats();
    if (!currentStats) {
      showStatus({ text: "No computed measurements available.", isError: true });
      return;
    }
    const baseline = {
      specId: spec.id,
      paramValues: [...paramValuesRef.current],
      readouts: currentStats.readouts.map(r => ({ ...r })),
      timestamp: Date.now(),
    };
    setExperimentBaseline(baseline);
    setExperimentComparison(null);
    showStatus({ text: `Baseline captured for ${spec.title}.`, isError: false });
  }, [showStatus]);

  const computeExperimentComparison = useCallback(() => {
    const baseline = experimentBaseline;
    const scene = sceneRef.current;
    if (!baseline || !scene) return;
    const currentStats = scene.getSnapshotStats();
    if (!currentStats) return;

    const { changedMeasurements, unchangedMeasurements } = measurementChanges(
      baseline.readouts,
      currentStats.readouts,
      (reading) => reading.id,
    );

    const changed = changedMeasurements.map(({ previous, current }) => {
      const label = current?.label ?? previous?.label ?? "Unknown";
      const unit = current?.unit ?? previous?.unit;
      const baselineVal = previous?.value ?? "—";
      const currentVal = current?.value ?? "—";
      let diff: string | undefined;
      if (previous && current) {
        const prevNum = parseFloat(previous.value);
        const currNum = parseFloat(current.value);
        if (Number.isFinite(prevNum) && Number.isFinite(currNum)) {
          const delta = currNum - prevNum;
          diff = `${delta >= 0 ? "+" : ""}${delta.toFixed(4)}`;
        }
      }
      return { id: current?.id ?? previous?.id ?? "unknown", label, baseline: baselineVal, current: currentVal, unit, diff };
    });

    const unchanged = unchangedMeasurements.map(r => ({
      id: r.id,
      label: r.label,
      value: r.value,
      unit: r.unit,
    }));

    setExperimentComparison({ changed, unchanged });
  }, [experimentBaseline]);

  const resetToBaseline = useCallback(async () => {
    const baseline = experimentBaseline;
    const spec = activeSpecRef.current;
    const scene = sceneRef.current;
    if (!baseline || !spec || !scene) {
      showStatus({ text: "No baseline to restore.", isError: true });
      return;
    }
    if (spec.id !== baseline.specId) {
      showStatus({ text: "Construction changed — baseline invalidated.", isError: true });
      return;
    }
    for (let i = 0; i < baseline.paramValues.length; i++) {
      const result = handleSetParam(i, baseline.paramValues[i]);
      if (!result.success) {
        showStatus({ text: `Failed to restore parameter ${i}: ${result.error}`, isError: true });
        return;
      }
    }
    setExperimentComparison(null);
    showStatus({ text: `Restored baseline parameters for ${spec.title}.`, isError: false });
  }, [experimentBaseline, handleSetParam, showStatus]);

  const clearExperimentBaseline = useCallback(() => {
    setExperimentBaseline(null);
    setExperimentComparison(null);
    showStatus({ text: "Experiment baseline cleared.", isError: false });
  }, [showStatus]);

  const bridge = useMemo(
    () =>
      new ManifestEchoBridge({
        requestManifestation: (prompt) => handlePromptSubmit(prompt),
        getGenerationStatus: () => ({
          phase: generation.current.phase,
          emergeProgress: generation.current.emergeProgress,
          materialProgress: generation.current.materialProgress,
          activeId: activeSpecRef.current?.id ?? null,
          error: lastError.current,
          provenance: activeSpecRef.current?.provenance ?? null,
        }),
        getActiveSpecification: () => activeSpecRef.current,
        getParameterValues: () => paramValuesRef.current,
        setParameterValue: (id, value) => {
          const spec = activeSpecRef.current;
          if (!spec) return { success: false, error: "No active specification." };
          const idx = spec.parameters.findIndex((p) => p.id === id);
          if (idx < 0) return { success: false, error: `Unknown parameter "${id}".` };
          return handleSetParam(idx, value);
        },
        getComputedStats: () => sceneRef.current?.getSnapshotStats() ?? null,
        cancelOrClear: (mode) => handleCancelOrClear(mode),
        setMaterialPreset: (preset) => {
          setMaterialPreset(preset);
          sceneRef.current?.setMaterialPreset(preset);
        },
        resetCamera: () => sceneRef.current?.resetCamera(),
      }),
    [handleCancelOrClear, handlePromptSubmit, handleSetParam],
  );

  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;

  useEffect(() => {
    const choreographer = choreographerRef.current;
    try {
      sceneRef.current = host.mountManifest(
        visit,
        options => new ManifestScene({
          ...options,
          reducedMotion,
          onStats: setStats,
          onMetrics: setMetrics,
          onError: msg => showStatus({ text: msg, isError: true }),
        }),
        (delta, snap) => choreographer.tick(delta, snap),
        () => bridgeRef.current,
      );
      if (!sceneRef.current) return;
    } catch (error) {
      onMountError(error instanceof Error ? error.message : "The laboratory could not open.");
      return;
    }

    const abort = () => choreographer.abort();
    visit.addEventListener("abort", abort, { once: true });
    void runValidatedSpec(FLAGSHIP_PRESETS[0], "Flagship 01 ready — Wave Interference.", true).then(result => {
      if (!result.ok && !visit.aborted) onMountError(result.error ?? "The starting construction could not open.");
    });
    return () => {
      visit.removeEventListener("abort", abort);
      abort();
      sceneRef.current = null;
    };
  }, [host, visit]);

  const returnButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (presented) returnButton.current?.focus({ preventScroll: true }); }, [presented]);

  // Sync reducedMotion & animating flags
  useEffect(() => {
    sceneRef.current?.setReducedMotion(reducedMotion);
    if (reducedMotion) setAnimating(false);
  }, [reducedMotion]);

  useEffect(() => {
    sceneRef.current?.setAnimating(animating);
  }, [animating]);

  useEffect(() => {
    sceneRef.current?.setWireframeVisible(wireframe);
  }, [wireframe]);

  const inProgress =
    choreography.phase === "intention_received" ||
    choreography.phase === "validating" ||
    choreography.phase === "equation_emerged" ||
    choreography.phase === "geometry_emerging" ||
    choreography.phase === "material_resolving";

  const provenanceLabel = useMemo(() => {
    switch (activeSpec.provenance.mode) {
      case "offline-preset":
        return "OFFLINE PRESET // VERIFIED";
      case "deterministic-parser":
        return "OFFLINE DETERMINISTIC PARSER // NOT AI";
      case "mock-provider":
        return "MOCK SERVER PROVIDER // NOT LIVE AI";
      case "ai-provider":
        return `LIVE AI (${activeSpec.provenance.model ?? "CONFIGURED"})`;
    }
  }, [activeSpec.provenance]);

  const serverModeLabel = providerMode === "offline-deterministic" ? "MODE: OFFLINE" :
    !serverHealth ? "MODE: SERVER · CHECKING" :
    !serverHealth.reachable ? "MODE: SERVER · OFFLINE" :
    serverHealth.mode === "error" ? "MODE: SERVER · ERROR" :
    !serverHealth.supported ? "MODE: SERVER · UNSUPPORTED" :
    serverHealth.mode === "mock" ? "MODE: SERVER · MOCK" :
    serverHealth.liveAI && serverHealth.aiConfigured ? "MODE: SERVER · AI CONFIGURED" :
    "MODE: SERVER · AI UNCONFIGURED";

  const encounter = activeSpec.learningEncounter;
  const encounterComplete =
    Boolean(encounter) && predictionChoice !== null && hasManipulated && explanationRevealed;

  return (
    <div className="manifest-stage">
      <div className="manifest-vignette" />
      <div className="manifest-grain" />
      <div className="frame-corners">
        <span className="corner tl" />
        <span className="corner tr" />
        <span className="corner bl" />
        <span className="corner br" />
      </div>

      {/* Top HUD */}
      <header className="manifest-hud">
        <div className="hud-brand">
          <span className="hud-brand-title">MANIFEST // BEYOND HUMAN PERCEPTION</span>
          <span className="hud-brand-rule" />
          <span className="hud-brand-meta">MATHEMATICAL CREATION LABORATORY</span>
        </div>
        <div className="hud-telemetry">
          <span className="hud-stage-pill" data-phase={choreography.phase}>
            {PHASE_LABELS[choreography.phase]}
          </span>
          <span className="hud-metrics-line">
            {metrics.fps} FPS · {metrics.drawCalls} DRAWS · {metrics.triangles.toLocaleString()} TRIS · {metrics.quality.toUpperCase()}
          </span>
          <span className="hud-provenance-line">{provenanceLabel}</span>
        </div>
      </header>
      <button ref={returnButton} type="button" className="brutalist-btn manifest-return" data-manifest-return=""
        onClick={onExit} aria-label="Return to Nexus" aria-describedby="manifest-return-hint">
        ← Return to Nexus
        <span id="manifest-return-hint" role="status">↑ Scroll up to return</span>
      </button>

      {/* Top-right Viewport Controls */}
      <aside className="viewport-controls">
        <div className="control-strip">
          {(["mercury", "obsidian", "glass", "anomaly-wire"] as const).map((mat) => (
            <button
              key={mat}
              type="button"
              className="brutalist-btn"
              data-active={materialPreset === mat}
              onClick={() => {
                setMaterialPreset(mat);
                sceneRef.current?.setMaterialPreset(mat);
              }}
            >
              {mat === "anomaly-wire" ? "LATTICE" : mat.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="control-strip">
          <button
            type="button"
            className="brutalist-btn"
            data-active={wireframe}
            onClick={() => setWireframe((v) => !v)}
          >
            GRID {wireframe ? "ON" : "OFF"}
          </button>
          <button
            type="button"
            className="brutalist-btn"
            data-active={animating}
            disabled={reducedMotion}
            onClick={() => setAnimating((v) => !v)}
          >
            {animating ? "PAUSE" : "RUN"}
          </button>
          <button
            type="button"
            className="brutalist-btn"
            onClick={() => sceneRef.current?.resetCamera()}
          >
            RESET VIEW
          </button>
        </div>
      </aside>

      {/* Left Collapsible Scientific Instrument Sheet */}
      <section className="manifest-sheet" data-open={sheetOpen}>
        <div className="sheet-header">
          <div>
            <div className="sheet-kicker">
              {activeSpec.classification} · {activeSpec.kind.replace("_", " ")}
            </div>
            <h1 className="sheet-title">{activeSpec.title}</h1>
          </div>
          <button
            type="button"
            className="sheet-toggle"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen((v) => !v)}
          >
            {sheetOpen ? "HIDE" : "OPEN"}
          </button>
        </div>

        {sheetOpen && (
          <>
            <div className="sheet-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                className="sheet-tab"
                aria-selected={activeTab === "controls"}
                onClick={() => setActiveTab("controls")}
              >
                Parameters
              </button>
              <button
                type="button"
                role="tab"
                className="sheet-tab"
                aria-selected={activeTab === "inquiry"}
                onClick={() => setActiveTab("inquiry")}
              >
                Inquiry
              </button>
              <button
                type="button"
                role="tab"
                className="sheet-tab"
                aria-selected={activeTab === "experiment"}
                onClick={() => {
                  setActiveTab("experiment");
                  computeExperimentComparison();
                }}
              >
                Experiment
              </button>
              <button
                type="button"
                role="tab"
                className="sheet-tab"
                aria-selected={activeTab === "echo"}
                onClick={() => setActiveTab("echo")}
              >
                Contract & JSON
              </button>
            </div>

            <div className="sheet-body">
              <div className="equation-box">{activeSpec.equationDisplay}</div>

              {activeTab === "controls" && (
                <>
                  <p className="sheet-desc">{activeSpec.description}</p>
                  <div className="param-list">
                    {activeSpec.parameters.map((param, idx) => {
                      const val = paramValues[idx] ?? param.initial;
                      return (
                        <div className="param-item" key={param.id}>
                          <label htmlFor={`param-${param.id}`}>{param.label}</label>
                          <output htmlFor={`param-${param.id}`}>
                            {Number(val.toFixed(4))}
                            {param.unit ? ` ${param.unit}` : ""}
                          </output>
                          <input
                            id={`param-${param.id}`}
                            type="range"
                            min={param.min}
                            max={param.max}
                            step={param.step}
                            value={val}
                            onChange={(e) => handleSetParam(idx, e.currentTarget.valueAsNumber)}
                          />
                        </div>
                      );
                    })}
                  </div>

                  {activeSpec.id.includes("wave-interference") && (
                    <div className="param-quick-row">
                      <button
                        type="button"
                        className="brutalist-btn"
                        onClick={() => {
                          const idx = activeSpec.parameters.findIndex((p) => p.id === "phase");
                          if (idx >= 0) handleSetParam(idx, 0);
                        }}
                      >
                        IN-PHASE φ = 0
                      </button>
                      <button
                        type="button"
                        className="brutalist-btn"
                        onClick={() => {
                          const idx = activeSpec.parameters.findIndex((p) => p.id === "phase");
                          if (idx >= 0) handleSetParam(idx, 3.14);
                        }}
                      >
                        OUT-OF-PHASE φ = π
                      </button>
                    </div>
                  )}

                  {stats && (
                    <div className="readouts-grid">
                      {stats.readouts.map((r) => (
                        <div className="readout-row" key={r.id}>
                          <span className="readout-label">{r.label}</span>
                          <span className="readout-val">
                            {r.value}
                            {r.unit ? ` ${r.unit}` : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <details className="validation-scope" style={{ marginTop: 16 }}>
                    <summary style={{ cursor: 'pointer', fontSize: '11px', color: 'var(--mercury)', textTransform: 'uppercase', letterSpacing: '0.12em' }}>
                      Validation scope & visualization notes
                    </summary>
                    <div style={{ marginTop: 10, fontSize: '11px', lineHeight: 1.5, color: 'rgba(231, 229, 223, 0.65)' }}>
                      <p style={{ margin: '0 0 8px' }}>
                        <strong>Structural validation:</strong> Geometry is verified for mathematical consistency (topology, parameter bounds, mesh integrity).
                        This does not establish physical or chemical accuracy — the construction is a mathematical visualization, not a simulation.
                      </p>
                      <p style={{ margin: '0 0 8px' }}>
                        <strong>Scale:</strong> All coordinates and measurements are in arbitrary mathematical units.
                        The visualization applies a fixed projection; apparent size does not correspond to physical scale.
                      </p>
                      <p style={{ margin: 0 }}>
                        <strong>Parameters:</strong> Units shown (m, rad, etc.) are formal labels for the mathematical model.
                        They do not imply SI-traceable calibration or experimental equivalence.
                      </p>
                    </div>
                  </details>
                </>
              )}

              {activeTab === "inquiry" && (
                <>
                  {encounter ? (
                    <div className="encounter-card">
                      <p className="encounter-question">{encounter.question}</p>
                      <div className="encounter-choices">
                        {encounter.choices.map((choice, idx) => (
                          <label className="encounter-choice" key={choice}>
                            <input
                              type="radio"
                              name="manifest-prediction"
                              checked={predictionChoice === idx}
                              disabled={explanationRevealed}
                              onChange={() => setPredictionChoice(idx)}
                            />
                            <span>{choice}</span>
                          </label>
                        ))}
                      </div>
                      <div className="param-quick-row">
                        <button
                          type="button"
                          className="brutalist-btn"
                          onClick={() => setExplanationRevealed((v) => !v)}
                        >
                          {explanationRevealed ? "HIDE EXPLANATION" : "REVEAL EXPLANATION"}
                        </button>
                        <button
                          type="button"
                          className="brutalist-btn"
                          onClick={() => setActiveTab("controls")}
                        >
                          ADJUST PARAMETERS {hasManipulated ? "✓" : ""}
                        </button>
                      </div>
                      {explanationRevealed && (
                        <div className="encounter-reveal" role="status">
                          {predictionChoice !== null && (
                            <strong>
                              {predictionChoice === encounter.answerIndex
                                ? "Prediction matched."
                                : `Expected: ${encounter.choices[encounter.answerIndex]}`}
                            </strong>
                          )}
                          <span>{encounter.explanation}</span>
                          {encounterComplete && <strong>Learning encounter complete.</strong>}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="sheet-desc">{activeSpec.interpretation}</p>
                  )}

                  <div className="meta-block">
                    <strong>Scientific Interpretation</strong>
                    <span>{activeSpec.interpretation}</span>
                  </div>
                  <div className="meta-block">
                    <strong>Assumptions</strong>
                    <ul>
                      {activeSpec.assumptions.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="meta-block">
                    <strong>Limitations</strong>
                    <ul>
                      {activeSpec.limitations.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                    </ul>
                  </div>
                </>
              )}

              {activeTab === "experiment" && (
                <>
                  <div className="meta-block">
                    <strong>Experimental Workflow</strong>
                    <span style={{fontSize: "11px", lineHeight: 1.5, color: "rgba(231, 229, 223, 0.72)"}}>
                      Construct a mathematical model, capture a baseline, experiment with parameters, compare results, and reset.
                    </span>
                  </div>

                  {!experimentBaseline ? (
                    <div className="experiment-empty">
                      <div className="experiment-empty-icon" aria-hidden="true">◈</div>
                      <p className="experiment-empty-title">No Baseline Captured</p>
                      <p className="experiment-empty-desc">
                        Adjust parameters in the <strong>Parameters</strong> tab, then capture a baseline to begin comparing.
                      </p>
                      <button
                        type="button"
                        className="brutalist-btn"
                        onClick={captureExperimentBaseline}
                        disabled={!stats}
                      >
                        CAPTURE BASELINE
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="experiment-baseline-header">
                        <div className="experiment-baseline-meta">
                          <span className="experiment-baseline-label">Baseline:</span>
                          <span className="experiment-baseline-spec">{activeSpec.title}</span>
                          <span className="experiment-baseline-time">
                            Captured {new Date(experimentBaseline.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="param-quick-row">
                          <button
                            type="button"
                            className="brutalist-btn"
                            onClick={computeExperimentComparison}
                            disabled={!experimentBaseline || !stats}
                          >
                            REFRESH COMPARISON
                          </button>
                          <button
                            type="button"
                            className="brutalist-btn"
                            onClick={resetToBaseline}
                          >
                            RESET TO BASELINE
                          </button>
                          <button
                            type="button"
                            className="brutalist-btn"
                            onClick={clearExperimentBaseline}
                          >
                            CLEAR BASELINE
                          </button>
                        </div>
                      </div>

                      {experimentComparison && (
                        <>
                          {experimentComparison.changed.length > 0 && (
                            <div className="experiment-section">
                              <div className="experiment-section-header">
                                <strong>Changed Measurements ({experimentComparison.changed.length})</strong>
                                <span className="experiment-echo-hint">
                                  Ask ECHO: "Explain why the interference ratio shifted when I changed the source separation."
                                </span>
                              </div>
                              <div className="experiment-comparison-grid">
                                {experimentComparison.changed.map((change) => (
                                  <div key={change.id} className="experiment-comparison-row">
                                    <div className="experiment-comparison-label">{change.label}</div>
                                    <div className="experiment-comparison-values">
                                      <span className="experiment-value baseline" title="Baseline value">
                                        {change.baseline}{change.unit ? ` ${change.unit}` : ""}
                                      </span>
                                      <span className="experiment-arrow" aria-hidden="true">→</span>
                                      <span className="experiment-value current" title="Current value">
                                        {change.current}{change.unit ? ` ${change.unit}` : ""}
                                      </span>
                                      {change.diff && (
                                        <span className={`experiment-diff ${parseFloat(change.diff) >= 0 ? "positive" : "negative"}`}>
                                          {change.diff}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {experimentComparison.unchanged.length > 0 && (
                            <div className="experiment-section">
                              <div className="experiment-section-header">
                                <strong>Unchanged Measurements ({experimentComparison.unchanged.length})</strong>
                              </div>
                              <div className="experiment-unchanged-grid">
                                {experimentComparison.unchanged.map((reading) => (
                                  <div key={reading.id} className="experiment-unchanged-row">
                                    <span className="experiment-unchanged-label">{reading.label}</span>
                                    <span className="experiment-unchanged-value">
                                      {reading.value}{reading.unit ? ` ${reading.unit}` : ""}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {experimentComparison.changed.length === 0 && experimentComparison.unchanged.length > 0 && (
                            <div className="experiment-empty" style={{marginTop: "16px"}}>
                              <p className="experiment-empty-title">No Changes Detected</p>
                              <p className="experiment-empty-desc">
                                Current measurements match the baseline exactly. Adjust parameters to observe differences.
                              </p>
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              )}

              {activeTab === "echo" && (
                <>
                  <div className="meta-block">
                    <strong>Future ECHO Narrow Capability Contract ({MANIFEST_ECHO_CAPABILITIES.length} Actions)</strong>
                    <div className="param-quick-row">
                      <button
                        type="button"
                        className="brutalist-btn"
                        onClick={async () => {
                          const out = await bridge.invoke("get_generation_status");
                          setEchoOutput(JSON.stringify(out, null, 2));
                        }}
                      >
                        status()
                      </button>
                      <button
                        type="button"
                        className="brutalist-btn"
                        onClick={async () => {
                          const out = await bridge.invoke("list_parameters");
                          setEchoOutput(JSON.stringify(out, null, 2));
                        }}
                      >
                        list_parameters()
                      </button>
                      <button
                        type="button"
                        className="brutalist-btn"
                        onClick={async () => {
                          const out = await bridge.invoke("get_computed_results");
                          setEchoOutput(JSON.stringify(out, null, 2));
                        }}
                      >
                        computed_results()
                      </button>
                    </div>
                  </div>
                  {echoOutput && <pre className="spec-pre">{echoOutput}</pre>}
                  <div className="meta-block">
                    <strong>Validated ManifestSpec v1 JSON</strong>
                    <pre className="spec-pre">{JSON.stringify(activeSpec, null, 2)}</pre>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </section>

      {/* Bottom Intention Input & Flagship Selector */}
      <footer className="intention-dock">
        {statusMessage && (
          <div className="status-banner" data-error={statusMessage.isError} role="status">
            {statusMessage.text}
          </div>
        )}

        <div className="intention-rule" aria-hidden="true">
          <p>Describe a mathematical intention in natural language — MANIFEST constructs it as an interactive surface, wave, or curve.</p>
        </div>

        <form
          className="prompt-form"
          onSubmit={(e) => {
            e.preventDefault();
            void handlePromptSubmit(promptInput);
          }}
        >
          <input
            type="text"
            className="prompt-input"
            aria-label="Mathematical intention"
            maxLength={400}
            placeholder="Describe a wave, surface, or parametric curve (e.g. y = 0.4*sin(3*x)*cos(3*z))..."
            value={promptInput}
            onChange={(e) => setPromptInput(e.currentTarget.value)}
          />
          <button
            type="button"
            className="brutalist-btn"
            data-active={providerMode === "server-ai"}
            title={
              serverHealth
                ? serverHealth.error ?? `provider=${serverHealth.provider} reachable=${serverHealth.reachable} aiConfigured=${serverHealth.aiConfigured}`
                : "Provider health not checked yet."
            }
            onClick={() =>
              setProviderMode((m) => (m === "offline-deterministic" ? "server-ai" : "offline-deterministic"))
            }
          >
            {serverModeLabel}
          </button>
          {inProgress ? (
            <button
              type="button"
              className="brutalist-btn"
              onClick={() => handleCancelOrClear("cancel")}
            >
              CANCEL
            </button>
          ) : (
            <button type="submit" className="brutalist-btn" data-active="true">
              CONSTRUCT
            </button>
          )}
        </form>

        <p className="manifest-echo-hint" aria-hidden="true">
          ECHO can operate MANIFEST — ask ECHO to construct, adjust, or explain an intention.
        </p>

        <div className="flagship-row">
          {FLAGSHIP_PRESETS.map((preset, idx) => (
            <button
              key={preset.id}
              aria-label={preset.title}
              type="button"
              className="brutalist-btn"
              data-active={activeSpec.id === preset.id}
              onClick={() => {
                setPromptInput(preset.prompt);
                void runValidatedSpec(preset, `Manifested ${preset.title}.`, false);
              }}
            >
              0{idx + 1} {preset.title.split(" ")[0]}
            </button>
          ))}
          <select
            aria-label="Sample mathematical prompts"
            className="brutalist-btn"
            value=""
            onChange={(e) => {
              const chosen = e.currentTarget.value;
              if (chosen) {
                setPromptInput(chosen);
                void handlePromptSubmit(chosen);
              }
            }}
          >
            <option value="">+ Quick Intention...</option>
            {QUICK_INTENTIONS.map((q) => (
              <option key={q} value={q}>
                {q}
              </option>
            ))}
          </select>
        </div>
      </footer>
    </div>
  );
}
