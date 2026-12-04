import { smooth } from "../../BreachJourney";
/**
 * MANIFEST — Mathematical scene attached to the production renderer.
 *
 * Displays the generated mathematical geometry as the dominant focal sculpture
 * over a restrained wet-obsidian calibration dais with Metaphysical Brutalism optics.
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import type { ManifestSpec, MaterialPreset } from "../spec/manifestSpec";
import { buildManifestGeometry, type BuiltManifestGeometry, type GeometryStats } from "../math/geometryBuilder";
import type { CompiledManifest } from "../math/validator";
import { createProceduralEnvironment, type ProceduralEnvironment } from "./environment";
import {
  PALETTE,
  createObsidianMaterial,
  createRadialTexture,
  createSculptureMaterial,
  createTrimMaterial,
  createVioletEmissive,
} from "./materials";

export interface SceneMetrics {
  fps: number;
  p50: number;
  p95: number;
  dpr: number;
  drawCalls: number;
  triangles: number;
  vertexCount: number;
  quality: "full" | "reduced";
}

export interface ManifestSceneOptions {
  renderer: THREE.WebGLRenderer;
  aspect: number;
  reducedMotion?: boolean;
  onStats?: (stats: GeometryStats) => void;
  onMetrics?: (metrics: SceneMetrics) => void;
  onError?: (message: string) => void;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(4.9, 3.85, 5.4);
const DEFAULT_CAMERA_TARGET = new THREE.Vector3(0, 1.95, 0);
const SCULPTURE_ELEVATION = 1.95;

export class ManifestScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;

  private readonly environment: ProceduralEnvironment;
  private readonly sculptureGroup = new THREE.Group();
  private readonly daisGroup = new THREE.Group();
  private readonly sourceMarkersGroup = new THREE.Group();
  private readonly floorResources: Array<{ dispose(): void }> = [];

  private surfaceMesh: THREE.Mesh | null = null;
  private surfaceMaterial: THREE.Material | null = null;
  private wireframeLines: THREE.LineSegments | THREE.Line | null = null;
  private wireframeMaterial: THREE.LineBasicMaterial | null = null;
  private builtGeometry: BuiltManifestGeometry | null = null;

  private activeSpec: ManifestSpec | null = null;
  private activeCompiled: CompiledManifest | null = null;
  private paramValues: number[] = [];
  private materialPreset: MaterialPreset = "mercury";
  private wireframeVisible = true;
  private animating = true;
  private reducedMotion = false;
  private simTime = 0;

  private dustPoints: THREE.Points | null = null;
  private dustBase: Float32Array | null = null;
  private dustPhase: Float32Array | null = null;
  private ringVioletMat: THREE.MeshBasicMaterial | null = null;
  private reflector: Reflector | null = null;
  private reflectionEnabled = true;

  private disposed = false;
  private readonly samples: number[] = [];
  private windowStart = 0;
  private quality: "full" | "reduced" = "full";
  private readonly options: ManifestSceneOptions;

  constructor(options: ManifestSceneOptions) {
    this.options = options;
    this.reducedMotion = Boolean(options.reducedMotion);
    this.animating = !this.reducedMotion;

    this.renderer = options.renderer;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x090a10, 0.022);

    this.camera = new THREE.PerspectiveCamera(40, options.aspect, 0.08, 120);
    this.camera.position.copy(DEFAULT_CAMERA_POS);

    this.environment = createProceduralEnvironment(this.renderer);
    this.scene.environment = this.environment.envMap;
    this.scene.environmentIntensity = 1.1;

    this.sculptureGroup.position.set(0, SCULPTURE_ELEVATION, 0);
    this.sculptureGroup.add(this.sourceMarkersGroup);
    this.scene.add(this.sculptureGroup);

    try {
      this.buildLights();
      this.buildFloorAndDais();
      this.buildDust();
      this.controls = new OrbitControls(this.camera, options.renderer.domElement);
      this.controls.target.copy(DEFAULT_CAMERA_TARGET);
      this.controls.enableDamping = !this.reducedMotion;
      this.controls.dampingFactor = 0.06;
      this.controls.minDistance = 2.6;
      this.controls.maxDistance = 16.0;
      this.controls.maxPolarAngle = Math.PI * 0.49;
      this.controls.update();
    } catch (error) {
      for (const resource of this.floorResources) resource.dispose();
      this.environment.dispose();
      throw error;
    }

    this.windowStart = performance.now();
  }

  private buildLights(): void {
    const key = new THREE.DirectionalLight(0xf4f2ec, 2.2);
    key.position.set(4.5, 9.0, 5.2);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(PALETTE.anomaly, 1.35);
    rim.position.set(-5.5, 4.5, -4.5);
    this.scene.add(rim);

    const under = new THREE.PointLight(PALETTE.anomaly, 1.8, 14, 1.5);
    under.position.set(0, 0.55, 0);
    this.scene.add(under);

    const hemi = new THREE.HemisphereLight(0xd7dbe4, 0x09090d, 0.45);
    this.scene.add(hemi);
  }

  private buildFloorAndDais(): void {
    const mirrorGeometry = new THREE.PlaneGeometry(80, 80);
    const reflector = new Reflector(mirrorGeometry, {
      clipBias: 0.003,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x8e95a6,
      multisample: 0,
    });
    let lastReflection = -1000;
    const origBeforeRender = reflector.onBeforeRender;
    reflector.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      if (!this.reflectionEnabled) return;
      const now = performance.now();
      if (now - lastReflection < 1000 / 30) return;
      lastReflection = now;
      origBeforeRender.call(reflector, renderer, scene, camera, geometry, material, group);
    };
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.y = 0;
    this.reflector = reflector;
    this.scene.add(reflector);
    this.floorResources.push(reflector, mirrorGeometry);

    const darkMat = new THREE.MeshBasicMaterial({
      color: 0x050506,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const darkGeom = new THREE.PlaneGeometry(80, 80);
    const dark = new THREE.Mesh(darkGeom, darkMat);
    dark.rotation.x = -Math.PI / 2;
    dark.position.y = 0.01;
    this.scene.add(dark);
    this.floorResources.push(darkGeom, darkMat);

    const poolTex = createRadialTexture(
      "rgba(196,183,232,0.55)",
      "rgba(140,126,184,0.16)",
      "rgba(80,70,110,0)",
    );
    const poolMat = new THREE.MeshBasicMaterial({
      map: poolTex,
      color: PALETTE.anomaly,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const poolGeom = new THREE.PlaneGeometry(11, 11);
    const pool = new THREE.Mesh(poolGeom, poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.015;
    this.scene.add(pool);
    this.floorResources.push(poolGeom, poolMat, poolTex);

    // Open obsidian ring dais framing the reflection directly underneath the math sculpture
    const outerGeom = new THREE.RingGeometry(3.55, 4.35, 96, 1);
    const outerMat = createObsidianMaterial();
    const outer = new THREE.Mesh(outerGeom, outerMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = 0.02;
    this.daisGroup.add(outer);
    this.floorResources.push(outerGeom, outerMat);

    const trimGeom = new THREE.TorusGeometry(3.88, 0.015, 8, 160);
    const trimMat = createTrimMaterial();
    const trim = new THREE.Mesh(trimGeom, trimMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.08;
    this.daisGroup.add(trim);
    this.floorResources.push(trimGeom, trimMat);

    const violetGeom = new THREE.TorusGeometry(3.52, 0.012, 6, 140);
    const violetMat = createVioletEmissive(0.45);
    const violet = new THREE.Mesh(violetGeom, violetMat);
    violet.rotation.x = Math.PI / 2;
    violet.position.y = 0.085;
    this.ringVioletMat = violetMat;
    this.daisGroup.add(violet);
    this.floorResources.push(violetGeom, violetMat);

    const tickGeom = new THREE.BoxGeometry(0.22, 0.01, 0.022);
    const ticks = new THREE.InstancedMesh(tickGeom, trimMat, 36);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 3.7, 0.085, Math.sin(a) * 3.7);
      dummy.rotation.set(0, -a, 0);
      dummy.updateMatrix();
      ticks.setMatrixAt(i, dummy.matrix);
    }
    ticks.instanceMatrix.needsUpdate = true;
    this.daisGroup.add(ticks);
    this.floorResources.push(ticks, tickGeom);

    this.scene.add(this.daisGroup);
  }

  private buildDust(): void {
    const count = 240;
    const positions = new Float32Array(count * 3);
    const base = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const ivory = new THREE.Color(PALETTE.ivory);
    const anomaly = new THREE.Color(PALETTE.anomaly);

    // Deterministic LCG for zero runtime nondeterminism
    let seed = 20261129;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      base[i * 3] = (rand() - 0.5) * 14;
      base[i * 3 + 1] = 0.4 + rand() * 7.5;
      base[i * 3 + 2] = (rand() - 0.5) * 14;
      positions[i * 3] = base[i * 3];
      positions[i * 3 + 1] = base[i * 3 + 1];
      positions[i * 3 + 2] = base[i * 3 + 2];
      phase[i] = rand() * Math.PI * 2;
      const c = rand() < 0.16 ? anomaly : ivory;
      const b = 0.35 + rand() * 0.6;
      colors[i * 3] = c.r * b;
      colors[i * 3 + 1] = c.g * b;
      colors[i * 3 + 2] = c.b * b;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const sprite = createRadialTexture("rgba(255,255,255,1)", "rgba(255,255,255,0.45)", "rgba(255,255,255,0)");
    const mat = new THREE.PointsMaterial({
      size: 0.045,
      map: sprite,
      vertexColors: true,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    const points = new THREE.Points(geom, mat);
    points.frustumCulled = false;
    this.dustPoints = points;
    this.dustBase = base;
    this.dustPhase = phase;
    this.scene.add(points);
    this.floorResources.push(geom, mat, sprite);
  }

  private clearActiveSculpture(): void {
    if (this.surfaceMesh) {
      this.sculptureGroup.remove(this.surfaceMesh);
      this.surfaceMesh = null;
    }
    if (this.surfaceMaterial) {
      this.surfaceMaterial.dispose();
      this.surfaceMaterial = null;
    }
    if (this.wireframeLines) {
      this.sculptureGroup.remove(this.wireframeLines);
      this.wireframeLines = null;
    }
    if (this.wireframeMaterial) {
      this.wireframeMaterial.dispose();
      this.wireframeMaterial = null;
    }
    if (this.builtGeometry) {
      this.builtGeometry.dispose();
      this.builtGeometry = null;
    }
    this.clearSourceMarkers();
  }

  private clearSourceMarkers(): void {
    while (this.sourceMarkersGroup.children.length > 0) {
      const child = this.sourceMarkersGroup.children[0] as THREE.Mesh;
      this.sourceMarkersGroup.remove(child);
      child.geometry?.dispose();
      if (child.material && !Array.isArray(child.material)) {
        child.material.dispose();
      }
    }
  }

  private syncSourceMarkers(points: readonly THREE.Vector3[]): void {
    if (points.length === 0) {
      this.clearSourceMarkers();
      return;
    }
    while (this.sourceMarkersGroup.children.length < points.length) {
      const geom = new THREE.OctahedronGeometry(0.09, 0);
      const mat = new THREE.MeshBasicMaterial({
        color: PALETTE.anomaly,
        toneMapped: false,
      });
      const marker = new THREE.Mesh(geom, mat);
      this.sourceMarkersGroup.add(marker);
    }
    while (this.sourceMarkersGroup.children.length > points.length) {
      const child = this.sourceMarkersGroup.children[this.sourceMarkersGroup.children.length - 1] as THREE.Mesh;
      this.sourceMarkersGroup.remove(child);
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }
    for (let i = 0; i < points.length; i++) {
      const marker = this.sourceMarkersGroup.children[i];
      marker.position.set(points[i].x, points[i].y + 0.35, points[i].z);
    }
  }

  loadManifest(spec: ManifestSpec, compiled: CompiledManifest, initialParams?: readonly number[]): GeometryStats {
    const nextParams = initialParams ? initialParams.slice() : spec.parameters.map((p) => p.initial);

    // Build before clearing so a rejected construction leaves the last valid
    // sculpture, material, and camera state intact.
    const built = buildManifestGeometry(spec, compiled, nextParams);
    const mat = createSculptureMaterial(spec.materialPreset, this.environment.equirect);

    this.clearActiveSculpture();
    this.activeSpec = spec;
    this.activeCompiled = compiled;
    this.paramValues = nextParams;
    this.materialPreset = spec.materialPreset;
    this.simTime = 0;
    this.builtGeometry = built;
    this.surfaceMaterial = mat;
    const mesh = new THREE.Mesh(built.surfaceGeometry, mat);
    this.surfaceMesh = mesh;
    this.sculptureGroup.add(mesh);

    if (built.wireframeGeometry) {
      const wireMat = new THREE.LineBasicMaterial({
        color: this.materialPreset === "anomaly-wire" ? PALETTE.anomaly : PALETTE.mercury,
        transparent: true,
        opacity: this.materialPreset === "anomaly-wire" ? 0.62 : 0.22,
        depthWrite: false,
      });
      this.wireframeMaterial = wireMat;
      const lines =
        spec.kind === "parametric_curve"
          ? new THREE.Line(built.wireframeGeometry, wireMat)
          : new THREE.LineSegments(built.wireframeGeometry, wireMat);
      lines.visible = this.wireframeVisible;
      this.wireframeLines = lines;
      this.sculptureGroup.add(lines);
    }

    this.syncSourceMarkers(built.stats.sourcePoints);
    this.options.onStats?.(built.stats);
    return built.stats;
  }

  updateParameters(values: readonly number[]): GeometryStats | null {
    if (!this.builtGeometry) return null;
    const next = values.slice();
    const stats = this.builtGeometry.update(this.simTime, next);
    this.paramValues = next;
    this.syncSourceMarkers(stats.sourcePoints);
    this.options.onStats?.(stats);
    return stats;
  }

  setMaterialPreset(preset: MaterialPreset): void {
    this.materialPreset = preset;
    if (!this.surfaceMesh) return;
    const prev = this.surfaceMaterial;
    const next = createSculptureMaterial(preset, this.environment.equirect);
    this.surfaceMesh.material = next;
    this.surfaceMaterial = next;
    prev?.dispose();
    if (this.wireframeMaterial) {
      this.wireframeMaterial.color.setHex(preset === "anomaly-wire" ? PALETTE.anomaly : PALETTE.mercury);
      this.wireframeMaterial.opacity = preset === "anomaly-wire" ? 0.62 : 0.22;
    }
  }

  setWireframeVisible(visible: boolean): void {
    this.wireframeVisible = visible;
    if (this.wireframeLines) this.wireframeLines.visible = visible;
  }

  setAnimating(animating: boolean): void {
    this.animating = animating && !this.reducedMotion;
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    this.controls.enableDamping = !reduced;
    if (reduced) this.animating = false;
  }

  resetCamera(): void {
    this.camera.position.copy(DEFAULT_CAMERA_POS);
    this.controls.target.copy(DEFAULT_CAMERA_TARGET);
    this.controls.update();
  }

  stageGenesis(time: number, reduced: boolean, aspect: number): void {
    const settled = reduced ? 1 : smooth(1.48, 3.5, time);
    if (this.camera.aspect !== aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.camera.position.copy(DEFAULT_CAMERA_POS).lerp(DEFAULT_CAMERA_TARGET, (1 - settled) * 0.44);
    this.camera.position.y += (1 - settled) * 0.48;
    this.camera.lookAt(DEFAULT_CAMERA_TARGET);
    const emerge = reduced ? 1 : smooth(1.40, 2.63, time);
    this.setChoreographyProgress(emerge, reduced ? 1 : smooth(1.73, 3.22, time));
    this.sculptureGroup.scale.multiplyScalar(Math.max(0.02, emerge));
  }

  setChoreographyProgress(emergeProgress: number, materialProgress: number): void {
    const clampedEmerge = Math.max(0.02, Math.min(1, emergeProgress));
    const clampedMaterial = Math.max(0, Math.min(1, materialProgress));
    this.sculptureGroup.scale.set(
      0.86 + 0.14 * clampedEmerge,
      0.12 + 0.88 * clampedEmerge,
      0.86 + 0.14 * clampedEmerge,
    );
    if (this.surfaceMesh) {
      this.surfaceMesh.visible = clampedMaterial > 0.05;
      const mat = this.surfaceMaterial;
      if (mat instanceof THREE.MeshPhysicalMaterial || mat instanceof THREE.MeshStandardMaterial) {
        mat.envMapIntensity = (this.materialPreset === "mercury" ? 1.5 : 1.15) * clampedMaterial;
      } else if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uOpacity) {
        mat.uniforms.uOpacity.value = 0.92 * clampedMaterial;
      }
    }
    if (this.wireframeMaterial) {
      const baseOpacity = this.materialPreset === "anomaly-wire" ? 0.62 : 0.22;
      const scaffoldBoost = (1 - clampedMaterial) * 0.55;
      this.wireframeMaterial.opacity = Math.min(0.85, baseOpacity + scaffoldBoost);
    }
  }

  clearConstruction(): void {
    this.clearActiveSculpture();
    this.activeSpec = null;
    this.activeCompiled = null;
    this.paramValues = [];
    this.sculptureGroup.scale.setScalar(1);
  }

  getSnapshotStats(): GeometryStats | null {
    return this.builtGeometry?.stats ?? null;
  }

  update(dt: number, now: number, aspect: number): void {
    if (this.disposed) return;
    if (this.camera.aspect !== aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    this.controls.update();

    if (this.animating) {
      const nextTime = this.simTime + dt;
      if (this.activeCompiled?.animateTime && this.builtGeometry) {
        try {
          const stats = this.builtGeometry.update(nextTime, this.paramValues);
          this.simTime = nextTime;
          this.syncSourceMarkers(stats.sourcePoints);
          this.options.onStats?.(stats);
        } catch (error) {
          // Keep the last valid buffer visible and halt automatic advance
          // rather than rendering a corrupted manifold.
          this.animating = false;
          const message =
            error instanceof Error ? error.message : "Mathematical evaluation failed at the current time.";
          this.options.onError?.(message);
        }
      } else {
        this.simTime = nextTime;
        if (this.activeSpec && !this.activeCompiled?.animateTime) {
          this.sculptureGroup.rotation.y = Math.sin(this.simTime * 0.22) * 0.14;
        }
      }
    }

    if (this.surfaceMaterial instanceof THREE.ShaderMaterial && this.surfaceMaterial.uniforms.uTime) {
      this.surfaceMaterial.uniforms.uTime.value = this.simTime;
    }

    if (this.ringVioletMat) {
      this.ringVioletMat.opacity = 0.36 + 0.1 * Math.sin(this.simTime * 0.6);
    }

    if (this.dustPoints && this.dustBase && this.dustPhase && !this.reducedMotion) {
      const pos = this.dustPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const count = this.dustPhase.length;
      for (let i = 0; i < count; i++) {
        const p = this.dustPhase[i];
        arr[i * 3] = this.dustBase[i * 3] + Math.sin(now * 0.00025 + p) * 0.22;
        arr[i * 3 + 1] = this.dustBase[i * 3 + 1] + Math.cos(now * 0.0002 + p) * 0.18;
      }
      pos.needsUpdate = true;
    }
  }

  afterRender(now: number, frameMs: number): void {
    this.recordMetrics(now, frameMs);
  }

  private recordMetrics(now: number, frameMs: number): void {
    if (frameMs > 0 && frameMs < 500) {
      this.samples.push(frameMs);
    }
    if (now - this.windowStart >= 1000 && this.samples.length > 0) {
      const sorted = this.samples.slice().sort((a, b) => a - b);
      const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
      const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? mean;
      const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? mean;
      const fps = Math.min(120, 1000 / Math.max(1, mean));

      if (fps < 28 && this.quality === "full") {
        this.quality = "reduced";
        this.reflectionEnabled = false;
        if (this.reflector) this.reflector.visible = false;
      }

      this.options.onMetrics?.({
        fps: Number(fps.toFixed(1)),
        p50: Number(p50.toFixed(1)),
        p95: Number(p95.toFixed(1)),
        dpr: this.renderer.getPixelRatio(),
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        vertexCount: this.builtGeometry?.stats.vertexCount ?? 0,
        quality: this.quality,
      });

      this.samples.length = 0;
      this.windowStart = now;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearActiveSculpture();
    for (const res of this.floorResources) res.dispose();
    this.floorResources.length = 0;
    this.environment.dispose();
    this.controls.dispose();
    this.scene.clear();
  }
}
