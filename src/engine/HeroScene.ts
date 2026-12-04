import { WORLD_IDENTITIES } from "./immersion/identity";
import { measurementChanges } from "./echo/measurementChanges";
import type { ProviderHealth, ProviderMode } from "./manifest/translator/providerClient";
import { Genesis, GENESIS_DURATION, GENESIS_REDUCED_DURATION, GENESIS_RESOLVE } from "./render/Genesis";
import type { ManifestScene, ManifestSceneOptions } from "./manifest/render/ManifestScene";
import type { ManifestEchoBridge } from "./manifest/bridge/echoBridge";
/**
 * MIRROR / ERROR — observation, Breach and Nexus arrival.
 *
 * One canvas, one WebGLRenderer, one scene, one requestAnimationFrame loop.
 * Reflection and Breach optics are mutually exclusive.
 */

import * as THREE from "three";
import type { ComponentType } from "react";
import { createProceduralEnvironment } from "./render/environment";
import { createArchitecture, type Architecture } from "./render/architecture";
import { createTesseract, type TesseractSculpture } from "./render/tesseract";
import { createFragments, type Fragments } from "./render/fragments";
import { createAtmosphere, type Atmosphere } from "./render/atmosphere";
import { createMirrorFloor, type MirrorFloor } from "./render/floor";
import { createStreams, resolveSeed } from "./math/seeded";
import { BreachJourney, smooth, type JourneyFrame } from "./BreachJourney";
import { createBreachCamera, createBreachSpace, NEXUS_DOOR_COUNT, type GateProjection } from "./render/BreachSpace";
import { createBreachOptics } from "./render/BreachOptics";
import { GATES, type Gate, type GateId } from "./nexus/registry";
import { NexusNavigation, adjacentPlayable, randomPlayable } from "./nexus/navigation";
import { InteriorCamera, type ViewCommand } from "./immersion/camera";
import { resolveParameter, parameterValueError, type ExperimentInstrument, type Parameter, type ScienceHandle } from "./experiments/instrument";
import type { Activity } from "./experiments/Panel";
import type { VisualCue } from "./immersion/cinematic/effect";
import type { createImmersionWorld, InteriorAttachment } from "./immersion/world";

export interface GateExperiment {
  group: THREE.Group;
  update?: (seconds: number) => void;
  layout?: (aspect: number) => void;
  Panel?: ComponentType;
  instrument?: ExperimentInstrument;
  parameters?: readonly Parameter[];
  activity?: Activity;
  handles?: readonly ScienceHandle[];
  sceneryCue?(): [kind: VisualCue, value: number] | undefined;
  dispose(): void;
}
export type GateLoader = (gate: Gate, signal: AbortSignal) => Promise<GateExperiment>;
export type ExperimentStatus = { kind: "idle" } |
  { kind: "approach" | "loading"; gate: Gate; direct?: boolean } | { kind: "error"; gate: Gate } |
  { kind: "active"; gate: Gate; experiment: GateExperiment };

interface InteriorFrame {
  x: number;
  y: number;
  visible: boolean;
  veil: number;
  anomaly: boolean;
  handles: readonly { id: string; x: number; y: number; visible: boolean }[];
}

export interface HeroMetrics {
  fps: number;
  p50: number;
  p95: number;
  dpr: number;
  drawCalls: number;
  triangles: number;
  reflection: boolean;
  optics: boolean;
  quality: "full" | "reduced";
  width: number;
  height: number;
}

export interface HeroSceneOptions {
  canvas: HTMLCanvasElement;
  seed?: string;
  reducedMotion?: boolean;
  onReady?: () => void;
  onError?: (message: string) => void;
  onMetrics?: (metrics: HeroMetrics) => void;
  onJourney?: (frame: Readonly<JourneyFrame>) => void;
  onGatewayProjection?: (marks: readonly GateProjection[]) => void;
  onManifestProjection?: (point: { x: number; y: number }) => void;
  onGenesisFrame?: (veil: number, seconds: number) => void;
  onManifestStarted?: (visit: AbortSignal) => void;
  getManifestProvider?: () => { providerMode: ProviderMode; serverHealth: ProviderHealth | null };
  onManifestPresented?: (visit: AbortSignal) => void;
  onEchoReveal?: (gateId: GateId) => void;
  onEchoAwake?: () => void;
  onScienceCue?: (cue: VisualCue) => void;
  onExperiment?: (status: ExperimentStatus) => void;
  onInteriorFrame?: (frame: InteriorFrame) => void;
  enhanceInterior?: (gate: Gate, attach: InteriorAttachment, signal: AbortSignal) => void;
  experimentLoaders?: Partial<Record<string, GateLoader>>;
}

const MAX_DELTA = 1 / 20;

export class HeroScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private readonly canvas: HTMLCanvasElement;
  private readonly options: HeroSceneOptions;
  private readonly environment: ReturnType<typeof createProceduralEnvironment>;
  private readonly architecture: Architecture;
  private readonly tesseract: TesseractSculpture;
  private readonly fragments: Fragments;
  private readonly atmosphere: Atmosphere;
  private readonly floor: MirrorFloor;
  private readonly seed: string;
  private readonly journey = new BreachJourney();
  private readonly navigation = new NexusNavigation();
  private readonly exploreTarget = new THREE.Vector3();
  private readonly explorePose = new THREE.Vector3();
  private readonly gateEye = new THREE.Vector3();
  private readonly gateAim = new THREE.Vector3();
  private readonly gateRotation = new THREE.Quaternion();
  private readonly sciencePoint = new THREE.Vector3();
  private readonly aimCamera = new THREE.PerspectiveCamera();
  private gateFocus: GateId | null = null;
  private experiment: GateExperiment | null = null;
  private interior: ReturnType<typeof createImmersionWorld> | null = null;
  private readonly interiorCamera = new InteriorCamera();
  private interiorAge = 0;
  private interiorTime = 0;
  private arrivalVeil = 0;
  private anomaly = false;
  private readonly routeRandom: () => number;
  private readonly breachCamera = createBreachCamera();
  private readonly breachOptics = createBreachOptics();
  private readonly breachSpace: ReturnType<typeof createBreachSpace>;
  private readonly fog = new THREE.FogExp2(0x0f1019, 0.018);
  private readonly heroFog = new THREE.Color(0x0f1019);
  private readonly breachFog = new THREE.Color(0x030307);

  private genesis: Genesis | null = null;
  private genesisVisit: { visit: AbortSignal; time: number; reduced: boolean } | null = null;

  private manifest: {
    scene: ManifestScene;
    tick: (seconds: number, snap: boolean) => void;
    getBridge: () => ManifestEchoBridge;
  } | null = null;

  enterManifest(): AbortSignal | null {
    if (!this.canEnterManifest()) return null;
    const visit = this.navigation.enterManifest();
    if (visit) {
      this.genesisVisit = { visit, time: 0, reduced: !this.motion };
      this.getGenesis().begin(this.camera);
      this.echoRevision++;
      this.wakeEcho();
      this.echoNavigation = { status: "started", gateId: null, destinationId: "manifest" };
      this.options.onManifestStarted?.(visit);
    }
    return visit;
  }

  private canEnterManifest() {
    return !this.disposed && !this.contextLost && this.journey.frame.phase === "nexus" && !this.navigation.ownsInput;
  }

  failManifest(visit: AbortSignal, reason: string): void {
    if (!this.navigation.ownsManifest(visit)) return;
    this.returnToNexus(reason);
  }

  mountManifest(
    visit: AbortSignal,
    create: (options: Pick<ManifestSceneOptions, "renderer" | "aspect">) => ManifestScene,
    tick: (seconds: number, snap: boolean) => void,
    getBridge: () => ManifestEchoBridge,
  ): ManifestScene | null {
    if (!this.navigation.ownsManifest(visit) || this.manifest) return null;
    const scene = create({ renderer: this.renderer, aspect: this.camera.aspect });
    scene.controls.enabled = !this.genesisVisit;
    this.manifest = { scene, tick, getBridge };
    return scene;
  }

  async invokeManifest(name: string, args: Record<string, unknown>): Promise<unknown> {
    const attachment = this.genesisVisit ? null : this.manifest;
    if (!attachment) return { ok: false, error: "There is no active MANIFEST laboratory." };
    const result = await attachment.getBridge().invoke(name, args);
    return this.manifest === attachment ? result : { ok: false, error: "The MANIFEST visit ended." };
  }

  getEchoState() {
    const { phase, selection, previous } = this.navigation;
    const inTransit = phase === "approach" || phase === "loading";
    return {
      phase: this.journey.frame.phase === "nexus" ? this.navigation.phase : this.journey.frame.phase,
      revision: this.echoRevision,
      manifestEntranceAvailable: this.canEnterManifest(),
      manifestProvider: this.options.getManifestProvider?.(),
      manifestReady: this.manifest !== null && this.genesisVisit === null,
      objects: this.navigation.phase === "interior"
        ? [...(this.experiment?.handles ?? []).map(({ id, label }) => ({ id, label })), ...(this.anomaly ? [{ id: "anomaly", label: "Anomalous doorway" }] : [])]
        : [],
      gateId: phase === "interior" ? selection?.id ?? null : this.interior ? previous : null,
      destinationGateId: inTransit ? selection?.id ?? null : null,
      loadedGateIds: this.loadedGates().filter(gate => gate.availability === "playable").map(gate => gate.id),
      lastNavigation: this.echoNavigation ?? null,
      previous: this.navigation.previous,
      preceding: this.navigation.preceding,
      experiment: this.navigation.phase === "interior" && this.experiment?.instrument && this.experiment.parameters && this.navigation.selection
        ? { gate: this.navigation.selection, instrument: this.experiment.instrument, parameters: this.experiment.parameters, activity: this.experiment.activity }
        : null,
      anomaly: this.anomaly,
    };
  }

  setEchoParameter(key: string, value: number) {
    const active = this.getEchoState().experiment;
    if (!active) return { success: false, error: "no active experiment parameter" };
    const resolved = resolveParameter(active.gate.id, active.parameters, key);
    if (!resolved) return { success: false, error: "parameter not declared" };
    const { index, parameter, id } = resolved;
    const error = parameterValueError(parameter, value);
    if (error) return { success: false, error };
    const before = active.instrument.getSnapshot();
    const changed = active.instrument.set(index, value);
    if (changed) {
      this.cueInterior("manipulate");
      const scenery = this.experiment?.sceneryCue?.();
      if (scenery) this.cueInterior(...scenery);
      const handle = this.experiment?.handles?.find(item => item.id === `parameter-${index}`);
      if (handle) this.focusEchoObject(handle.id);
    }
    const snapshot = active.instrument.getSnapshot();
    return { success: true, status: changed ? "changed" : "already_set", parameterId: id,
      param: parameter.label, value: snapshot.values[index], readouts: snapshot.readouts,
      previousValue: before.values[index], currentValue: snapshot.values[index],
      ...measurementChanges(before.readouts, snapshot.readouts, (_, index) => index),
      supportedRelationships: [WORLD_IDENTITIES[active.gate.id].equation] };
  }

  revealEquation(): boolean {
    const gate = this.navigation.selection;
    if (!gate || !this.canExploreInterior()) return false;
    this.options.onEchoReveal?.(gate.id);
    this.cueInterior("reveal");
    return true;
  }

  private echoRevision = 0;
  private enteringNexus = false;
  private echoNavigation: { status: "started" | "arrived" | "interrupted" | "failed" | "returned"; gateId: GateId | null; destinationId?: "manifest" | "nexus"; reason?: string } | null = null;
  private echoArrival = 0;
  private firstNexusAt: number | null = null;
  private echoAwokeAt: number | null = null;
  private echoGateway: { id: GateId; expires: number } | null = null;
  private readonly nexusEcho = new THREE.Mesh(new THREE.IcosahedronGeometry(.09, 1),
    new THREE.MeshBasicMaterial({ color: 0xe7d7ff, transparent: true, depthWrite: false }));
  private readonly nexusEchoTarget = new THREE.Vector3();
  private readonly nexusEchoRim = new THREE.Mesh(new THREE.TorusGeometry(.129, .008, 6, 32),
    new THREE.MeshBasicMaterial({ color: 0xa992db, transparent: true, depthWrite: false }));
  // A restrained counter-orbit ring that makes the pearl read as a living presence.
  private readonly nexusEchoOrbit = new THREE.Mesh(new THREE.TorusGeometry(.15, .0022, 4, 48),
    new THREE.MeshBasicMaterial({ color: 0xd9c9ff, transparent: true, depthWrite: false }));

  wakeEcho(): void {
    if (this.echoAwokeAt !== null) return;
    this.echoAwokeAt = this.elapsed;
    this.options.onEchoAwake?.();
  }

  focusEchoGateway(id: GateId): void {
    this.echoGateway = { id, expires: this.elapsed + 8 };
  }
  private echoVoiceState: "idle" | "listening" | "thinking" | "speaking" = "idle";
  private echoLevel = 0;
  private echoFocus: { id: string; expires: number } | null = null;
  private readonly echoPosition = new THREE.Vector3();

  setEchoVoiceState(state: typeof this.echoVoiceState): void {
    this.echoVoiceState = state;
    if (state !== "speaking") this.echoLevel = 0;
  }

  setEchoVoiceLevel(level: number): void { this.echoLevel = level; }

  focusEchoObject(id: string): boolean {
    if (!this.canExploreInterior()) return false;
    if (id === "anomaly" ? !this.anomaly : !this.experiment?.handles?.some(handle => handle.id === id)) return false;
    this.echoFocus = { id, expires: this.interiorAge + 8 };
    return true;
  }

  private elapsed = 0;
  private lastFrame = 0;
  private raf = 0;
  private running = false;
  private disposed = false;
  private ready = false;
  private contextLost = false;

  private motion = true;
  private reflection = true;
  private optics = false;
  private opticsPrepared = false;

  private readonly pointer = new THREE.Vector2(0, 0);
  private readonly pointerSmooth = new THREE.Vector2(0, 0);
  private readonly cameraTarget = new THREE.Vector3(0.75, 3.35, 0);

  private readonly samples: number[] = [];
  private windowStart = 0;
  private startedAt = 0;
  private slowWindows = 0;
  private quality: "full" | "reduced" = "full";
  private lastMetrics: HeroMetrics = {
    fps: 0,
    p50: 0,
    p95: 0,
    dpr: 1,
    drawCalls: 0,
    triangles: 0,
    reflection: true,
    optics: false,
    quality: "full",
    width: 1,
    height: 1,
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    this.pointer.set(
      (event.clientX / window.innerWidth) * 2 - 1,
      (event.clientY / window.innerHeight) * 2 - 1,
    );
  };

  private readonly onPointerLeave = (): void => {
    this.pointer.set(0, 0);
  };

  private readonly onResize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.experiment?.layout?.(this.camera.aspect);
    this.interior?.layout(this.camera.aspect);
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(width, height, false);
    this.lastMetrics = {
      ...this.lastMetrics,
      dpr: this.renderer.getPixelRatio(),
      width,
      height,
    };
  };

  private readonly onVisibility = (): void => {
    if (this.disposed) return;
    if (document.hidden) {
      this.stopLoop();
    } else {
      this.samples.length = 0;
      this.windowStart = performance.now();
      this.lastFrame = performance.now();
      this.startLoop();
    }
  };

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    if (this.navigation.ownsInput) {
      this.returnToNexus(this.genesisVisit ? "The graphics context was lost during GENESIS." : undefined);
    }
    this.opticsPrepared = false;
    this.stopLoop();
    this.options.onError?.(
      "The WebGL context was lost. The mathematics is still here — reload to restore the environment.",
    );
  };

  private readonly onContextRestored = (): void => {
    if (this.disposed) return;
    try {
      this.environment.restore();
      this.contextLost = false;
      this.samples.length = 0;
      this.windowStart = performance.now();
      this.startLoop();
      this.options.onReady?.();
    } catch {
      this.options.onError?.("The projection could not be restored. Reload to return to observation.");
    }
  };

  constructor(options: HeroSceneOptions) {
    this.options = options;
    this.canvas = options.canvas;
    this.seed = options.seed ?? resolveSeed();
    this.motion = !options.reducedMotion;
    this.journey.setReduced(!this.motion);

    this.renderer = new THREE.WebGLRenderer({
      canvas: options.canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
      stencil: false,
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.38;
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    this.scene = new THREE.Scene();
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(
      40,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.08,
      150,
    );
    this.camera.position.set(0.25, 2.3, 19.2);
    this.camera.lookAt(this.cameraTarget);

    this.environment = createProceduralEnvironment(this.renderer);
    this.scene.environment = this.environment.envMap;
    this.scene.environmentIntensity = 1.0;

    const streams = createStreams(this.seed);
    this.routeRandom = streams.route;

    this.architecture = createArchitecture(streams.cosmetic);
    this.scene.add(this.architecture.group);

    this.tesseract = createTesseract(this.environment.equirect);
    this.tesseract.group.position.set(0.8, 4.5, 0);
    this.scene.add(this.tesseract.group);

    this.fragments = createFragments(this.environment.equirect, streams.cosmetic);
    this.scene.add(this.fragments.group);

    this.atmosphere = createAtmosphere(streams.cosmetic);
    this.scene.add(this.atmosphere.group);

    this.floor = createMirrorFloor();
    this.scene.add(this.floor.group);

    this.breachSpace = createBreachSpace(this.environment.equirect, streams.cosmetic, this.seed);
    this.nexusEcho.add(this.nexusEchoRim, this.nexusEchoOrbit);
    this.scene.add(this.breachSpace.group, this.nexusEcho);
    this.nexusEcho.visible = false;

    this.addLights();
    this.addEvents();

    this.windowStart = performance.now();
    this.startedAt = performance.now();
    this.lastFrame = performance.now();

    // First frame before announcing readiness, so the loader never reveals a
    // blank canvas.
    this.updateWorld(0, true);
    this.renderer.render(this.scene, this.camera);
    this.renderer.info.autoReset = false;
    this.ready = true;
    this.options.onReady?.();

    (window as unknown as { __mirror?: unknown }).__mirror = {
      metrics: () => this.getMetrics(),
      journey: () => ({ ...this.journey.frame }),
      doorCount: NEXUS_DOOR_COUNT,
      gateways: () => this.breachSpace.project(this.camera).map(mark => ({ ...mark })),
      seed: this.seed,
      scene: this,
    };

    this.startLoop();
  }

  private pixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, this.quality === "full" ? 1.5 : 1);
  }

  private addLights(): void {
    const hemisphere = new THREE.HemisphereLight(0xa8adba, 0x07070a, 0.58);
    this.scene.add(hemisphere);

    const key = new THREE.DirectionalLight(0xfff4e2, 3.2);
    key.position.set(4, 19, 5);
    key.target.position.set(0.8, 4.2, 0);
    this.scene.add(key);
    this.scene.add(key.target);

    const rim = new THREE.DirectionalLight(0xa39ccb, 0.62);
    rim.position.set(-13, 8, -8);
    rim.target.position.set(0.8, 4.2, 0);
    this.scene.add(rim);
    this.scene.add(rim.target);

    const spot = new THREE.SpotLight(0xf5f1e6, 380, 52, 0.56, 1, 1.3);
    spot.position.set(0.8, 19.5, 3.5);
    spot.target.position.set(0.8, 4.2, 0);
    this.scene.add(spot);
    this.scene.add(spot.target);

    const violet = new THREE.PointLight(0xc4b7e8, 40, 16, 2);
    violet.position.set(0.8, 1.35, 0.8);
    this.scene.add(violet);

    const violetRim = new THREE.PointLight(0xb9a9ea, 150, 22, 2);
    violetRim.position.set(-2.5, 6.2, -4.5);
    this.scene.add(violetRim);

    const coldBack = new THREE.PointLight(0xaab0c8, 170, 46, 2);
    coldBack.position.set(0, 11, -22);
    this.scene.add(coldBack);

    const frontFill = new THREE.DirectionalLight(0x9aa1b4, 0.42);
    frontFill.position.set(3, 7, 18);
    frontFill.target.position.set(0.8, 4.2, 0);
    this.scene.add(frontFill);
    this.scene.add(frontFill.target);

    // Backlight through the great arch: rims the columns and lifts the floor.
    const archLight = new THREE.DirectionalLight(0xdfe4f2, 1.28);
    archLight.position.set(0, 13, -40);
    archLight.target.position.set(0.8, 4.2, 12);
    this.scene.add(archLight);
    this.scene.add(archLight.target);

    // A low warm bounce off the stone, opposite the key.
    const bounce = new THREE.DirectionalLight(0xcbb9a6, 0.55);
    bounce.position.set(-14, 3, 8);
    bounce.target.position.set(0.8, 5, -4);
    this.scene.add(bounce);
    this.scene.add(bounce.target);
  }

  private addEvents(): void {
    window.addEventListener("pointermove", this.onPointerMove, { passive: true });
    window.addEventListener("pointerleave", this.onPointerLeave, { passive: true });
    window.addEventListener("resize", this.onResize);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.canvas.addEventListener("webglcontextlost", this.onContextLost);
    this.canvas.addEventListener("webglcontextrestored", this.onContextRestored);
  }

  scroll(distance: number): void {
    if (!this.navigation.ownsInput) this.journey.scroll(distance);
  }

  activate(): void {
    if (!this.navigation.ownsInput) this.journey.activate();
  }

  /** Start the cinematic observation→Nexus passage on ECHO's behalf. */
  enterNexus(): boolean {
    if (this.disposed || this.contextLost || this.journey.frame.phase === "nexus") return false;
    this.enteringNexus = true;
    this.echoRevision++;
    this.echoNavigation = { status: "started", gateId: null, destinationId: "nexus" };
    this.journey.enterNexus();
    return true;
  }

  reset(): void {
    this.returnToNexus();
    this.enteringNexus = false;
    this.exploreTarget.set(0, 0, 0);
    this.journey.reset();
  }

  focusGate(id: GateId | null): void { this.gateFocus = id; }

  getGateAt(x: number, y: number): GateId | null {
    if (this.journey.frame.phase !== "nexus" || this.navigation.ownsInput) return null;
    return this.breachSpace.pick(this.camera, x / window.innerWidth * 2 - 1,
      1 - y / window.innerHeight * 2, window.innerHeight);
  }

  explore(x: number, y: number, z: number): void {
    if (this.journey.frame.phase !== "nexus" || this.navigation.ownsInput || !this.motion) return;
    this.exploreTarget.x = THREE.MathUtils.clamp(this.exploreTarget.x + x, -0.85, 0.85);
    this.exploreTarget.y = THREE.MathUtils.clamp(this.exploreTarget.y + y, -0.58, 0.58);
    this.exploreTarget.z = THREE.MathUtils.clamp(this.exploreTarget.z + z, -1.45, 1.45);
  }

  selectGate(id: GateId) {
    const gate = GATES.find(item => item.id === id);
    if (!gate || this.journey.frame.phase !== "nexus") return "unavailable";
    const result = this.navigation.select(gate, Boolean(this.options.experimentLoaders?.[gate.sceneEntry]));
    if (result === "approach") {
      this.echoRevision++;
      this.echoNavigation = { status: "started", gateId: gate.id };
      this.options.onExperiment?.({ kind: "approach", gate });
    }
    return result;
  }

  travelToGate(id: GateId) {
    const gate = GATES.find(item => item.id === id && item.availability === "playable");
    if (!gate) return "unavailable";
    if (this.navigation.phase === "interior") return this.transfer(gate);
    if (this.navigation.phase === "nexus") return this.selectGate(id);
    return "busy";
  }

  transmigrate() {
    if (this.journey.frame.phase !== "nexus" || (this.navigation.ownsInput && !this.canExploreInterior())) return "busy";
    const eligible = this.loadedGates();
    const destination = randomPlayable(eligible, this.routeRandom, this.navigation.previous, this.navigation.preceding);
    if (!destination) return "unavailable";
    return this.interior ? this.transfer(destination) : this.selectGate(destination.id);
  }

  stepDimension(direction: -1 | 1) {
    if (!this.canExploreInterior() || !this.navigation.selection) return "busy";
    const current = this.navigation.selection.id;
    if (current === "G11" && direction === 1) return "unavailable";
    const destination = adjacentPlayable(this.loadedGates(), current, direction);
    return destination ? this.transfer(destination) : "unavailable";
  }

  private loadedGates(): readonly Gate[] {
    return GATES.filter(gate => this.options.experimentLoaders?.[gate.sceneEntry]);
  }

  private transfer(gate: Gate) {
    const result = this.navigation.transfer(gate, Boolean(this.options.experimentLoaders?.[gate.sceneEntry]));
    if (result === "approach") {
      this.echoRevision++;
      this.echoNavigation = { status: "started", gateId: gate.id };
      this.options.onExperiment?.({ kind: "approach", gate, direct: true });
    }
    return result;
  }

  private canExploreInterior(): boolean {
    return !!this.interior && this.navigation.phase === "interior";
  }

  moveInterior(command: ViewCommand): void {
    if (this.canExploreInterior()) this.interiorCamera.move(command);
  }

  lookInterior(horizontal: number, vertical: number): void {
    if (this.canExploreInterior()) this.interiorCamera.look(horizontal, vertical);
  }

  aimInterior(yaw: number, pitch: number): void {
    if (this.canExploreInterior()) this.interiorCamera.aim(yaw, pitch);
  }

  getInteriorOrientation() {
    return this.canExploreInterior() ? this.interiorCamera.orientation() : null;
  }

  private projectScienceHandle(handle: ScienceHandle) {
    const p = handle.anchor.getWorldPosition(this.sciencePoint).project(this.camera);
    return { id: handle.id, x: (p.x + 1) * .5, y: (1 - p.y) * .5,
      visible: p.z > -1 && p.z < 1 && Math.abs(p.x) < .94 && Math.abs(p.y) < .92 };
  }

  scienceHandleAt(x: number, y: number): ScienceHandle | undefined {
    if (!this.canExploreInterior()) return;
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    let closest: ScienceHandle | undefined;
    let limit = Math.min(74, Math.max(40, width * .057));
    for (const handle of this.experiment?.handles ?? []) {
      const point = this.projectScienceHandle(handle);
      const distance = Math.hypot(x - point.x * width, y - point.y * height);
      if (point.visible && distance < limit) { closest = handle; limit = distance; }
    }
    return closest;
  }

  startScienceDrag(x: number, y: number): ((dx: number, dy: number) => void) | undefined {
    const handle = this.scienceHandleAt(x, y);
    const experiment = this.experiment;
    if (!handle || !experiment) return;
    const move = handle.begin();
    const span = Math.max(180, Math.min(this.canvas.clientWidth, this.canvas.clientHeight) * .46);
    return (dx, dy) => {
      if (this.experiment !== experiment || !this.canExploreInterior() || !move(dx, dy, span)) return;
      this.cueInterior("manipulate");
      const scenery = experiment.sceneryCue?.();
      if (scenery) this.cueInterior(...scenery);
    };
  }

  cueInterior(kind: VisualCue, value?: number): void {
    if (!this.canExploreInterior()) return;
    if (this.motion) this.interior?.cue(kind, value);
    this.options.onScienceCue?.(kind);
  }

  revealAnomaly(): void {
    if (this.canExploreInterior()) this.interiorAge = Math.max(24, this.interiorAge);
  }

  pickAnomaly(x: number, y: number): boolean {
    return this.canExploreInterior() && this.anomaly && !!this.interior?.pickDoor(this.camera,
      x / window.innerWidth * 2 - 1, 1 - y / window.innerHeight * 2);
  }

  returnToNexus(manifestFailure?: string): void {
    const { phase, selection } = this.navigation;
    if (phase === "approach" || phase === "loading") {
      this.echoNavigation = { status: "interrupted", gateId: selection?.id ?? null, reason: "Transition was cancelled and navigation returned to the Nexus." };
    } else if (phase === "manifest") {
      this.echoNavigation = {
        status: manifestFailure ? "failed" : this.genesisVisit ? "interrupted" : "returned",
        gateId: null,
        destinationId: "manifest",
        reason: manifestFailure ?? (this.genesisVisit ? "GENESIS was cancelled. You are back in the Nexus." : undefined),
      };
    } else if (phase === "interior") {
      this.echoNavigation = { status: "returned", gateId: selection?.id ?? null };
    }
    this.echoRevision++;
    const manifest = this.manifest;
    this.manifest = null;
    this.genesisVisit = null;
    this.genesis?.release();
    this.options.onGenesisFrame?.(0, 0);
    this.navigation.returnToNexus();
    manifest?.scene.dispose();
    this.releaseInterior();
    this.anomaly = false;
    this.arrivalVeil = 0;
    if (!this.disposed) this.options.onExperiment?.({ kind: "idle" });
  }

  private releaseInterior(): void {
    this.echoFocus = null;
    const experiment = this.experiment;
    this.experiment = null;
    if (experiment) {
      this.scene.remove(experiment.group);
      experiment.dispose();
    }
    this.interior?.dispose();
    this.interior = null;
  }

  private async enterExperiment(gate: Gate, signal: AbortSignal): Promise<void> {
    const direct = !!this.interior;
    this.options.onExperiment?.({ kind: "loading", gate, direct });
    let result: GateExperiment | undefined;
    let interior: ReturnType<typeof createImmersionWorld> | undefined;
    try {
      result = await this.options.experimentLoaders?.[gate.sceneEntry]?.(gate, signal);
      if (signal.aborted || this.disposed) { result?.dispose(); return; }
      if (!result) throw new Error("Missing experiment loader");
      const { createImmersionWorld } = await import("./immersion/world");
      if (signal.aborted || this.disposed) { result.dispose(); return; }
      interior = createImmersionWorld(gate, this.seed, this.camera.aspect);
      result.layout?.(this.camera.aspect);
      try {
        this.options.enhanceInterior?.(gate, interior.attach, signal);
      } catch (error) {
        console.warn(`Optional scenery for ${gate.id} could not be mounted.`, error);
      }
      if (!this.navigation.mount(signal)) { result.dispose(); interior.dispose(); return; }
      this.releaseInterior();
      this.interior = interior;
      this.interiorCamera.reset();
      this.interiorAge = 0;
      this.interiorTime = 0;
      this.arrivalVeil = direct ? 1 : 0;
      this.echoArrival = .85;
      this.anomaly = false;
      this.scene.add(interior.group, result.group);
      this.experiment = result;
      this.echoNavigation = { status: "arrived", gateId: gate.id };
      this.options.onExperiment?.({ kind: "active", gate, experiment: result });
    } catch {
      if (result && this.experiment !== result) result.dispose();
      if (interior && this.interior !== interior) interior.dispose();
      if (!signal.aborted && !this.disposed) {
        this.returnToNexus();
        this.echoNavigation = { status: "failed", gateId: gate.id, reason: "The experiment failed to load. Navigation recovered to the Nexus." };
        this.options.onExperiment?.({ kind: "error", gate });
      }
    }
  }

  setMotion(enabled: boolean): void {
    this.motion = enabled;
    this.journey.setReduced(!enabled);
    if (!enabled) {
      this.pointer.set(0, 0);
      if (this.genesisVisit && !this.genesisVisit.reduced) {
        const visit = this.genesisVisit;
        visit.time = visit.time >= GENESIS_RESOLVE ? 0.41 : 0.24;
        visit.reduced = true;
        this.genesis?.release();
      }
    }
  }

  getMetrics(): HeroMetrics {
    return { ...this.lastMetrics };
  }

  startLoop(): void {
    if (this.running || this.disposed || this.contextLost || document.hidden) return;
    this.running = true;
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  private stopLoop(): void {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private readonly loop = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const rawDelta = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    if (!Number.isFinite(rawDelta) || rawDelta <= 0) return;
    const delta = Math.min(rawDelta, MAX_DELTA);

    if (this.motion) this.elapsed += delta;
    this.journey.advance(Math.min(rawDelta, 0.15));
    if (this.enteringNexus && this.journey.frame.phase === "nexus") {
      this.enteringNexus = false;
      this.echoRevision++;
      this.echoNavigation = { status: "arrived", gateId: null, destinationId: "nexus" };
    }
    this.pointerSmooth.x = THREE.MathUtils.damp(this.pointerSmooth.x, this.pointer.x, 5.5, delta);
    this.pointerSmooth.y = THREE.MathUtils.damp(this.pointerSmooth.y, this.pointer.y, 5.5, delta);

    if (this.genesisVisit) {
      this.renderGenesis(Math.min(rawDelta, 0.12), delta);
      return;
    }

    if (this.manifest) {
      const lab = this.manifest;
      lab.tick(delta, !this.motion);
      lab.scene.update(delta, now, this.camera.aspect);
      this.renderer.info.reset();
      this.renderer.render(lab.scene.scene, lab.scene.camera);
      lab.scene.afterRender(now, rawDelta * 1000);
      this.options.onJourney?.(this.journey.frame);
      return;
    }

    this.updateWorld(delta, !this.motion);
    const frame = this.journey.frame;
    if (!this.opticsPrepared && frame.phase === "threshold" && this.motion && this.quality === "full") {
      this.opticsPrepared = true;
      this.breachOptics.prepare(this.renderer, this.scene, this.camera);
    }
    const signal = this.navigation.advance(delta, !this.motion);
    if (signal && this.navigation.selection) void this.enterExperiment(this.navigation.selection, signal);
    this.experiment?.update?.(delta);
    this.renderer.info.reset();
    if (!frame.reduced && frame.progress > 0 && frame.progress < 1 && this.quality === "full") {
      this.optics = this.breachOptics.render(this.renderer, this.scene, this.camera, frame.progress);
    } else {
      this.optics = false;
      this.renderer.render(this.scene, this.camera);
    }

    this.collectMetrics(rawDelta * 1000, now);
    if (frame.phase === "nexus" && !this.navigation.ownsInput) {
      this.options.onGatewayProjection?.(this.breachSpace.project(this.camera));
      if (this.genesis) this.options.onManifestProjection?.(this.genesis.projection);
    }
    this.options.onJourney?.(frame);
  };

  private getGenesis(): Genesis {
    if (!this.genesis) {
      this.genesis = new Genesis();
      this.scene.add(this.genesis.entrance);
    }
    return this.genesis;
  }

  private renderGenesis(seconds: number, delta: number): void {
    const transition = this.genesisVisit;
    if (!transition || !this.genesis) return;
    const { reduced } = transition;
    const lab = this.manifest?.scene;
    const ready = Boolean(lab?.getSnapshotStats());
    const join = reduced ? 0.28 : GENESIS_RESOLVE;
    const finish = reduced ? GENESIS_REDUCED_DURATION : GENESIS_DURATION;
    transition.time = Math.min(ready ? finish : join - 0.02, transition.time + seconds);
    const time = transition.time;
    const closing = smooth(reduced ? 0.04 : 1.15, reduced ? 0.26 : join, time);
    const veil = closing * (1 - smooth(join, reduced ? 0.52 : 1.86, time));
    this.options.onGenesisFrame?.(veil, time);

    this.renderer.info.reset();
    if (lab && time >= join) {
      lab.stageGenesis(time, reduced, this.camera.aspect);
      if (this.genesis.fold.parent !== lab.scene) lab.scene.add(this.genesis.fold);
      if (!reduced) this.genesis.fracture(lab.camera, time, true, this.quality === "reduced");
      this.renderer.render(lab.scene, lab.camera);
      if (time === finish) {
        this.genesis.release();
        lab.controls.enabled = true;
        this.genesisVisit = null;
        this.echoRevision++;
        this.echoNavigation = { status: "arrived", gateId: null, destinationId: "manifest" };
        this.options.onManifestPresented?.(transition.visit);
      }
    } else {
      this.updateWorld(delta, reduced);
      this.nexusEcho.visible = false;
      this.genesis.suspend(this.camera, time, reduced);
      if (this.genesis.fold.parent !== this.scene) this.scene.add(this.genesis.fold);
      if (!reduced) this.genesis.fracture(this.camera, time, false, this.quality === "reduced");
      this.renderer.render(this.scene, this.camera);
    }
  }

  private setReflection(enabled: boolean): void {
    if (this.reflection === enabled) return;
    this.reflection = enabled;
    this.floor.setReflectionEnabled(enabled);
  }

  private updateWorld(delta: number, snap: boolean): void {
    const frame = this.journey.frame;
    const p = frame.progress;
    const t = this.elapsed;
    if (frame.phase === "nexus" && this.navigation.phase === "nexus") {
      this.firstNexusAt ??= t;
      if (t - this.firstNexusAt >= 6.5) this.wakeEcho();
    } else if (this.echoAwokeAt === null) this.firstNexusAt = null;
    const shortPassage = frame.reduced && p > 0;
    const entered = shortPassage ? p >= 0.52 : p > 0;
    const hallVisible = shortPassage ? !entered : p < 0.46;
    const fold = smooth(0.21, 0.46, p);
    this.fog.color.copy(this.heroFog).lerp(this.breachFog, fold);
    this.fog.density = 0.018 + 0.15 * fold;
    this.architecture.group.visible = hallVisible;
    this.tesseract.group.visible = hallVisible;
    this.fragments.group.visible = hallVisible;
    this.atmosphere.group.visible = hallVisible && p < 0.32;
    this.floor.group.visible = hallVisible && p < 0.28;
    this.setReflection(this.quality === "full" && p === 0);

    if (frame.phase !== "nexus") this.exploreTarget.set(0, 0, 0);
    if (snap) this.explorePose.set(0, 0, 0);
    else this.explorePose.lerp(this.exploreTarget, 1 - Math.exp(-delta * 5));
    const interior = this.interior;
    this.scene.background = interior?.background ?? null;
    this.scene.fog = interior?.fog ?? this.fog;
    this.nexusEcho.visible = false;
    if (interior) {
      this.breachSpace.group.visible = false;
      this.interiorAge += delta;
      if (!snap) this.interiorTime += delta;
      const crossing = this.navigation.phase !== "interior";
      const transit = crossing ? this.navigation.progress : 0;
      this.anomaly = interior.update(this.interiorTime, this.interiorAge, crossing, snap, delta, this.quality);
      this.interiorCamera.update(this.camera, delta, snap, transit, interior.doorPosition);
      this.camera.updateMatrixWorld();
      this.arrivalVeil = Math.max(0, this.arrivalVeil - delta * (snap ? 5.5 : 2.6));
      const veil = Math.max(this.arrivalVeil, snap ? smooth(.13, .85, transit) : smooth(.45, .96, transit));
      const focus = this.echoFocus && this.echoFocus.expires > this.interiorAge ? this.echoFocus.id : null;
      const target = focus === "anomaly" ? interior.doorPosition :
        this.experiment?.handles?.find(handle => handle.id === focus)?.anchor.getWorldPosition(this.echoPosition) ?? null;
      this.echoArrival = Math.max(0, this.echoArrival - delta * 2.5);
      interior.updateEcho(this.camera, target, this.interiorTime, delta, Math.max(veil, this.echoArrival), snap, this.echoVoiceState, this.echoLevel);
      this.options.onInteriorFrame?.({
        ...interior.projectEquation(this.camera), veil, anomaly: this.anomaly,
        handles: crossing ? [] : (this.experiment?.handles ?? []).map(handle => this.projectScienceHandle(handle)),
      });
      return;
    }
    if (entered) this.breachCamera(this.camera, frame, t, this.pointerSmooth, this.explorePose);
    else this.updateCamera(delta, snap);

    this.breachSpace.group.visible = entered;
    if (frame.phase === "nexus" && (this.navigation.phase === "nexus" || this.genesisVisit)) {
      const genesis = this.getGenesis();
      genesis.entrance.visible = true;
      genesis.updateEntrance(this.camera, t, snap, Boolean(this.genesisVisit));
    } else if (this.genesis) {
      this.genesis.entrance.visible = false;
    }
    if (entered) {
      const suppression = this.genesisVisit ? 1 - smooth(0, 0.65, this.genesisVisit.time) : 1;
      this.breachSpace.update(shortPassage ? 1 : p, t, this.camera.aspect, this.quality === "reduced",
        frame.reduced, this.gateFocus, delta, this.navigation.selection?.id ?? null, suppression);
    }
    if (this.navigation.ownsInput && this.navigation.selection && !frame.reduced) {
      const gate = this.navigation.selection;
      const matrix = this.breachSpace.gateMatrix(gate.id);
      if (matrix) {
        const travel = smooth(0, 1, this.navigation.progress);
        this.gateAim.setFromMatrixPosition(matrix);
        this.gateEye.set(0, 0, gate.approach.standOff).applyMatrix4(matrix);
        this.aimCamera.position.copy(this.gateEye);
        this.aimCamera.lookAt(this.gateAim);
        this.gateRotation.copy(this.aimCamera.quaternion);
        this.camera.position.lerp(this.gateEye, travel);
        this.camera.quaternion.slerp(this.gateRotation, travel);
      }
    }
    if (frame.phase === "nexus" && this.echoAwokeAt !== null) {
      const matrix = this.echoGateway && this.echoGateway.expires > this.elapsed
        ? this.breachSpace.gateMatrix(this.echoGateway.id) : null;
      const lateral = Math.min(.97, this.camera.aspect * .65);
      this.nexusEchoTarget.set(lateral + (snap ? 0 : .11 * Math.sin(t * .68)), .36 + (snap ? 0 : .12 * Math.sin(t)), -3.3)
        .applyQuaternion(this.camera.quaternion).add(this.camera.position);
      if (matrix) {
        this.echoPosition.setFromMatrixPosition(matrix).sub(this.camera.position).clampLength(0, 5).add(this.camera.position);
        this.nexusEchoTarget.lerp(this.echoPosition, .55);
      }
      this.nexusEcho.position.lerp(this.nexusEchoTarget, !this.nexusEcho.visible ? 1 : 1 - Math.exp(-delta * 6));
      const opacity = (1 - smooth(.15, .9, this.navigation.progress)) * (snap ? 1 : smooth(0, .85, t - this.echoAwokeAt));
      this.nexusEcho.visible = opacity > .025;
      this.nexusEcho.material.opacity = opacity * (.75 + this.echoLevel * .25);
      this.nexusEcho.scale.setScalar((.4 + opacity * .6) * (1 + this.echoLevel * .3));
      this.nexusEchoRim.rotation.set(.6, snap ? 0 : t * .9, snap ? 0 : t * .47);
      this.nexusEchoRim.material.opacity = opacity * (this.echoVoiceState === "listening" ? .76 : .46 + this.echoLevel * .4);
      const orbitSpeed = this.echoVoiceState === "speaking" ? 2.3 : this.echoVoiceState === "thinking" ? 1 : this.echoVoiceState === "listening" ? .5 : .72;
      this.nexusEchoOrbit.rotation.set(1.1, snap ? 0 : t * orbitSpeed, snap ? .2 : .55);
      this.nexusEchoOrbit.material.opacity = opacity * (this.echoVoiceState === "speaking" ? .9 :
        this.echoVoiceState === "thinking" ? .55 : this.echoVoiceState === "listening" ? .7 : .4);
    }
    if (!hallVisible) return;

    const separation = frame.reduced ? 0 : smooth(0.05, 0.93, frame.approach) * (1 - smooth(0.17, 0.37, p));
    this.tesseract.update(t, separation);
    this.fragments.update(t);
    if (this.atmosphere.group.visible) this.atmosphere.update(t);
    if (this.floor.group.visible) this.floor.update(t);

    for (const slab of this.architecture.slabs) {
      slab.mesh.position.y = slab.baseY + Math.sin(t * 0.08 + slab.phase) * slab.drift;
      slab.mesh.rotation.z = slab.baseRoll + Math.sin(t * 0.18 + slab.phase) * 0.045 + fold * Math.sin(slab.phase) * 0.74;
    }
  }

  private updateCamera(delta: number, snap: boolean): void {
    const aspect = this.camera.aspect;
    const mobile = aspect < 0.82;
    const entry = this.motion ? smooth(0.02, 1, this.journey.frame.approach) : 0;
    const t = this.elapsed;

    const invitationZ = mobile ? 27.5 + THREE.MathUtils.clamp((0.55 - aspect) * 32, 0, 4.5) : 20.5;
    const baseZ = THREE.MathUtils.lerp(invitationZ, 7.1, entry);
    const baseY = THREE.MathUtils.lerp(mobile ? 3.0 : 2.3, 4.44, entry);
    const baseX = THREE.MathUtils.lerp(mobile ? 0.2 : 0.25, 0.78, entry);
    const orbit = entry * (1 - entry) * Math.sin(t * 0.24) * 1.45;

    const px = this.motion ? this.pointerSmooth.x : 0;
    const py = this.motion ? this.pointerSmooth.y : 0;

    const targetX = baseX + orbit + px * 0.55 * (1 - entry);
    const targetY = baseY + (-py * 0.42 + Math.sin(t * 0.047) * 0.075) * (1 - entry);
    const targetZ = baseZ;

    if (snap || entry > 0 || this.journey.frame.phase === "returning") {
      this.camera.position.set(targetX, targetY, targetZ);
    } else {
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, targetX, 3.4, delta);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, targetY, 3.4, delta);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, targetZ, 2.2, delta);
    }

    const rightFraming = mobile ? 0 : Math.min(aspect, 2.05) * 2.45 * (1 - entry);
    this.cameraTarget.set(
      0.78 - rightFraming + px * 0.32 * (1 - entry),
      THREE.MathUtils.lerp(mobile ? 2.65 : 4.9, 4.46, entry) + (-py * 0.2 + Math.sin(t * 0.033) * 0.05) * (1 - entry),
      0,
    );

    const fov = THREE.MathUtils.lerp(mobile ? 46 : 40, 50, entry);
    const drift = this.motion ? Math.sin(t * 0.065) * 0.5 * (1 - entry) : 0;
    if (Math.abs(this.camera.fov - (fov + drift)) > 0.001) {
      this.camera.fov = fov + drift;
      this.camera.updateProjectionMatrix();
    }

    this.camera.lookAt(this.cameraTarget);
    this.camera.rotateZ((px * 0.02 + (this.motion ? Math.sin(t * 0.04) * 0.0035 : 0)) * (1 - entry));
  }

  private collectMetrics(frameMs: number, now: number): void {
    this.samples.push(frameMs);

    if (now - this.windowStart < 1000) return;
    const sorted = this.samples.splice(0).sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const mean = sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length);
    const info = this.renderer.info.render;

    this.lastMetrics = {
      fps: mean > 0 ? 1000 / mean : 0,
      p50,
      p95,
      dpr: this.renderer.getPixelRatio(),
      drawCalls: info.calls,
      triangles: info.triangles,
      reflection: this.reflection,
      optics: this.optics,
      quality: this.quality,
      width: window.innerWidth,
      height: window.innerHeight,
    };
    this.options.onMetrics?.(this.getMetrics());
    this.windowStart = now;

    // One-way adaptive downgrade after the scene has settled. No oscillation.
    if (now - this.startedAt > 6500) {
      if (p95 > 28) this.slowWindows++;
      else this.slowWindows = Math.max(0, this.slowWindows - 1);

      if (this.slowWindows >= 3 && this.quality === "full") {
        this.quality = "reduced";
        this.renderer.setPixelRatio(this.pixelRatio());
        this.setReflection(false);
        this.lastMetrics = { ...this.lastMetrics, reflection: false, quality: "reduced" };
        this.options.onMetrics?.(this.getMetrics());
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopLoop();

    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerleave", this.onPointerLeave);
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onContextRestored);

    this.architecture.dispose();
    this.tesseract.dispose();
    this.fragments.dispose();
    this.atmosphere.dispose();
    this.floor.dispose();
    this.returnToNexus();
    this.breachSpace.dispose();
    this.genesis?.dispose();
    this.nexusEcho.removeFromParent();
    this.nexusEcho.geometry.dispose();
    this.nexusEcho.material.dispose();
    this.nexusEchoRim.geometry.dispose();
    this.nexusEchoRim.material.dispose();
    this.nexusEchoOrbit.geometry.dispose();
    this.nexusEchoOrbit.material.dispose();
    this.breachOptics.dispose();
    this.environment.dispose();
    this.scene.environment = null;
    // Video and image uploads can leave unpack flags set on a reused canvas.
    if (!this.renderer.getContext().isContextLost()) this.renderer.resetState();
    this.renderer.dispose();

    if ((window as unknown as { __mirror?: unknown }).__mirror) {
      delete (window as unknown as { __mirror?: unknown }).__mirror;
    }
  }

  get isReady(): boolean {
    return this.ready;
  }

}
