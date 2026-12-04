/**
 * MANIFEST — Mathematical Geometry Evaluation & Three.js Buffer Builders.
 *
 * Reuses Three.js ParametricGeometry (MIT) and TubeGeometry (MIT) where
 * appropriate, and performs in-place BufferAttribute updates for real-time
 * wave and explicit surface deformation.
 */

import * as THREE from "three";
import { ParametricGeometry } from "three/addons/geometries/ParametricGeometry.js";
import { MANIFEST_LIMITS, type ManifestSpec } from "../spec/manifestSpec";
import type { CompiledManifest } from "./validator";

export class GeometryEvaluationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeometryEvaluationError";
  }
}

export interface ComputedReadout {
  id: string;
  label: string;
  value: string;
  unit?: string;
}

export interface GeometryStats {
  vertexCount: number;
  triangleCount: number;
  boundingRadius: number;
  readouts: ComputedReadout[];
  sourcePoints: THREE.Vector3[];
}

export interface BuiltManifestGeometry {
  surfaceGeometry: THREE.BufferGeometry;
  wireframeGeometry: THREE.BufferGeometry | null;
  stats: GeometryStats;
  update: (timeSeconds: number, paramValues: readonly number[]) => GeometryStats;
  dispose: () => void;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function populateScope(
  spec: ManifestSpec,
  paramValues: readonly number[],
  timeSeconds: number,
): Map<string, number> {
  const scope = new Map<string, number>();
  for (let i = 0; i < spec.parameters.length; i++) {
    const param = spec.parameters[i];
    scope.set(param.id, paramValues[i] ?? param.initial);
  }
  scope.set("t", timeSeconds);
  return scope;
}

function assertFiniteBounded(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new GeometryEvaluationError(`Non-finite mathematical output at ${label}.`);
  }
  if (Math.abs(value) > MANIFEST_LIMITS.maxOutputMagnitude) {
    throw new GeometryEvaluationError(
      `Mathematical output exceeds safe bound (${MANIFEST_LIMITS.maxOutputMagnitude}) at ${label}.`,
    );
  }
  return value;
}

function assertFiniteTime(timeSeconds: number): void {
  if (!Number.isFinite(timeSeconds)) {
    throw new GeometryEvaluationError("Evaluation time must be finite.");
  }
}

function computeHeightfieldMetrics(
  positions: Float32Array,
  nx: number,
  nz: number,
  dx: number,
  dz: number,
): {
  minY: number;
  maxY: number;
  meanY: number;
  rmsY: number;
  rmsGradient: number;
  surfaceArea: number;
  boundingRadius: number;
} {
  const stride = nx + 1;
  let minY = Infinity;
  let maxY = -Infinity;
  let sumY = 0;
  let sumSqY = 0;
  let sumGradSq = 0;
  let gradCount = 0;
  let area = 0;
  let maxR2 = 0;

  const total = (nx + 1) * (nz + 1);
  for (let i = 0; i < total; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    sumY += y;
    sumSqY += y * y;
    const r2 = x * x + y * y + z * z;
    if (r2 > maxR2) maxR2 = r2;
  }

  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const i00 = (iz * stride + ix) * 3;
      const i10 = (iz * stride + ix + 1) * 3;
      const i01 = ((iz + 1) * stride + ix) * 3;
      const i11 = ((iz + 1) * stride + ix + 1) * 3;

      const y00 = positions[i00 + 1];
      const y10 = positions[i10 + 1];
      const y01 = positions[i01 + 1];
      const y11 = positions[i11 + 1];

      const dfdx = (y10 - y00) / dx;
      const dfdz = (y01 - y00) / dz;
      sumGradSq += dfdx * dfdx + dfdz * dfdz;
      gradCount++;

      // Two triangles per quad: (00, 10, 01) and (10, 11, 01)
      const ax1 = dx;
      const ay1 = y10 - y00;
      const az1 = 0;
      const bx1 = 0;
      const by1 = y01 - y00;
      const bz1 = dz;
      const cx1 = ay1 * bz1 - az1 * by1;
      const cy1 = az1 * bx1 - ax1 * bz1;
      const cz1 = ax1 * by1 - ay1 * bx1;
      area += 0.5 * Math.hypot(cx1, cy1, cz1);

      const ax2 = 0;
      const ay2 = y11 - y10;
      const az2 = dz;
      const bx2 = -dx;
      const by2 = y01 - y10;
      const bz2 = dz;
      const cx2 = ay2 * bz2 - az2 * by2;
      const cy2 = az2 * bx2 - ax2 * bz2;
      const cz2 = ax2 * by2 - ay2 * bx2;
      area += 0.5 * Math.hypot(cx2, cy2, cz2);
    }
  }

  return {
    minY,
    maxY,
    meanY: sumY / total,
    rmsY: Math.sqrt(sumSqY / total),
    rmsGradient: gradCount > 0 ? Math.sqrt(sumGradSq / gradCount) : 0,
    surfaceArea: area,
    boundingRadius: Math.sqrt(maxR2),
  };
}

function buildHeightfieldGeometry(
  spec: Extract<ManifestSpec, { kind: "wave_superposition" | "explicit_surface" }>,
  compiled: Extract<CompiledManifest, { kind: "wave_superposition" | "explicit_surface" }>,
  initialParams: readonly number[],
): BuiltManifestGeometry {
  const { xMin, xMax, zMin, zMax, segmentsX, segmentsZ } = spec.domain;
  const cols = segmentsX + 1;
  const rows = segmentsZ + 1;
  const vertexCount = cols * rows;
  const dx = (xMax - xMin) / segmentsX;
  const dz = (zMax - zMin) / segmentsZ;

  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const cellAttr = new Float32Array(vertexCount);
  const indices: number[] = [];

  for (let iz = 0; iz <= segmentsZ; iz++) {
    const v = iz / segmentsZ;
    const z = zMin + v * (zMax - zMin);
    for (let ix = 0; ix <= segmentsX; ix++) {
      const u = ix / segmentsX;
      const x = xMin + u * (xMax - xMin);
      const idx = iz * cols + ix;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = 0;
      positions[idx * 3 + 2] = z;
      normals[idx * 3 + 1] = 1;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      cellAttr[idx] = ((ix + iz) % 2) * 0.4 + 0.3;
    }
  }

  for (let iz = 0; iz < segmentsZ; iz++) {
    for (let ix = 0; ix < segmentsX; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", posAttr);
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute("aCell", new THREE.BufferAttribute(cellAttr, 1));
  geometry.setIndex(indices);

  // Subsampled iso-grid wireframe for Metaphysical Brutalism legibility
  const wireIndices: number[] = [];
  const stepX = Math.max(1, Math.floor(segmentsX / 24));
  const stepZ = Math.max(1, Math.floor(segmentsZ / 24));
  for (let iz = 0; iz <= segmentsZ; iz += stepZ) {
    for (let ix = 0; ix < segmentsX; ix++) {
      const a = iz * cols + ix;
      wireIndices.push(a, a + 1);
    }
  }
  for (let ix = 0; ix <= segmentsX; ix += stepX) {
    for (let iz = 0; iz < segmentsZ; iz++) {
      const a = iz * cols + ix;
      wireIndices.push(a, a + cols);
    }
  }
  const wireframeGeometry = new THREE.BufferGeometry();
  wireframeGeometry.setAttribute("position", posAttr);
  wireframeGeometry.setIndex(wireIndices);

  const evaluateAt = (timeSeconds: number, paramValues: readonly number[]): GeometryStats => {
    assertFiniteTime(timeSeconds);
    const scope = populateScope(spec, paramValues, timeSeconds);
    const sourcePoints: THREE.Vector3[] = [];
    const waveEnergy = new Array<number>(
      compiled.kind === "wave_superposition" ? compiled.waves.length : 0,
    ).fill(0);

    if (compiled.kind === "wave_superposition") {
      for (const wave of compiled.waves) {
        if (wave.source) {
          const sx = assertFiniteBounded(
            wave.source.xExpr.evaluate(scope),
            `wave "${wave.id}" source x`,
          );
          const sz = assertFiniteBounded(
            wave.source.zExpr.evaluate(scope),
            `wave "${wave.id}" source z`,
          );
          sourcePoints.push(new THREE.Vector3(sx, 0, sz));
        }
      }
    }

    // Evaluate into a temporary buffer so a rejected sample never partially
    // mutates the last valid construction.
    const nextY = new Float32Array(vertexCount);

    for (let iz = 0; iz <= segmentsZ; iz++) {
      const z = zMin + (iz / segmentsZ) * (zMax - zMin);
      scope.set("z", z);
      for (let ix = 0; ix <= segmentsX; ix++) {
        const x = xMin + (ix / segmentsX) * (xMax - xMin);
        const idx = iz * cols + ix;
        scope.set("x", x);
        scope.set("r", Math.hypot(x, z));
        scope.set("theta", Math.atan2(z, x));
        const label = `(x=${x.toFixed(3)}, z=${z.toFixed(3)}, t=${timeSeconds.toFixed(3)})`;

        let y = 0;
        if (compiled.kind === "wave_superposition") {
          for (let w = 0; w < compiled.waves.length; w++) {
            const contrib = assertFiniteBounded(
              compiled.waves[w].expr.evaluate(scope),
              `wave "${compiled.waves[w].id}" ${label}`,
            );
            waveEnergy[w] += contrib * contrib;
            y += contrib;
          }
          y = assertFiniteBounded(y, `wave superposition ${label}`);
        } else {
          y = assertFiniteBounded(compiled.y.evaluate(scope), `surface ${label}`);
        }
        nextY[idx] = y;
      }
    }

    for (let i = 0; i < vertexCount; i++) {
      positions[i * 3 + 1] = nextY[i];
    }

    posAttr.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

    const metrics = computeHeightfieldMetrics(positions, segmentsX, segmentsZ, dx, dz);
    const readouts: ComputedReadout[] = [
      { id: "peak-span", label: "Height Span [min, max]", value: `[${metrics.minY.toFixed(3)}, ${metrics.maxY.toFixed(3)}]`, unit: "m" },
      { id: "rms-amp", label: "RMS Amplitude", value: metrics.rmsY.toFixed(4), unit: "m" },
      { id: "rms-grad", label: "RMS Slope |∇f|", value: metrics.rmsGradient.toFixed(4) },
      { id: "surface-area", label: "Surface Area", value: metrics.surfaceArea.toFixed(3), unit: "m²" },
    ];

    if (compiled.kind === "wave_superposition") {
      scope.set("x", 0);
      scope.set("z", 0);
      scope.set("r", 0);
      scope.set("theta", 0);
      let originY = 0;
      for (const wave of compiled.waves) {
        originY += assertFiniteBounded(wave.expr.evaluate(scope), `wave "${wave.id}" origin`);
      }
      originY = assertFiniteBounded(originY, "wave superposition origin");
      readouts.push({ id: "origin-y", label: "Bisector Origin y(0,0)", value: originY.toFixed(4), unit: "m" });
      const kParam = spec.parameters.find((p) => p.id === "k");
      if (kParam) {
        const kVal = scope.get("k") ?? kParam.initial;
        const wavelength = (Math.PI * 2) / Math.max(0.001, kVal);
        readouts.push({ id: "wavelength", label: "Wavelength λ = 2π/k", value: wavelength.toFixed(3), unit: "m" });
      }
      if (compiled.waves.length >= 2) {
        const individualEnergySum = waveEnergy.reduce((acc, v) => acc + v, 0);
        const superposedEnergy = metrics.rmsY * metrics.rmsY * vertexCount;
        const interferenceRatio = individualEnergySum > 1e-9 ? superposedEnergy / individualEnergySum : 1;
        const regime =
          interferenceRatio > 1.15 ? "Constructive" : interferenceRatio < 0.85 ? "Destructive" : "Balanced";
        readouts.push({
          id: "interference-ratio",
          label: "RMS Superposition Ratio (proxy, not physical power)",
          value: `${interferenceRatio.toFixed(3)} (${regime})`,
        });
      }
    }

    return {
      vertexCount,
      triangleCount: indices.length / 3,
      boundingRadius: metrics.boundingRadius,
      readouts,
      sourcePoints,
    };
  };

  const initialStats = evaluateAt(0, initialParams);

  const built: BuiltManifestGeometry = {
    surfaceGeometry: geometry,
    wireframeGeometry,
    stats: initialStats,
    update: (timeSeconds, paramValues) => {
      const nextStats = evaluateAt(timeSeconds, paramValues);
      built.stats = nextStats;
      return nextStats;
    },
    dispose: () => {
      geometry.dispose();
      wireframeGeometry.dispose();
    },
  };
  return built;
}

class ManifestCurve extends THREE.Curve<THREE.Vector3> {
  constructor(
    private readonly uMin: number,
    private readonly uMax: number,
    private readonly xFn: (u: number) => number,
    private readonly yFn: (u: number) => number,
    private readonly zFn: (u: number) => number,
  ) {
    super();
  }

  override getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const u = this.uMin + t * (this.uMax - this.uMin);
    return optionalTarget.set(this.xFn(u), this.yFn(u), this.zFn(u));
  }
}

function attachCellAttribute(geometry: THREE.BufferGeometry): void {
  const pos = geometry.getAttribute("position");
  const cells = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    cells[i] = (i % 17) / 17;
  }
  geometry.setAttribute("aCell", new THREE.BufferAttribute(cells, 1));
}

function buildCurveGeometry(
  spec: Extract<ManifestSpec, { kind: "parametric_curve" }>,
  compiled: Extract<CompiledManifest, { kind: "parametric_curve" }>,
  initialParams: readonly number[],
): BuiltManifestGeometry {
  const { uMin, uMax, segments, tubeRadius, tubeRadialSegments, closed } = spec.domain;

  const createTube = (timeSeconds: number, paramValues: readonly number[]) => {
    assertFiniteTime(timeSeconds);
    const scope = populateScope(spec, paramValues, timeSeconds);
    const curve = new ManifestCurve(
      uMin,
      uMax,
      (u) => {
        scope.set("u", u);
        return assertFiniteBounded(compiled.x.evaluate(scope), `curve x at u=${u.toFixed(4)}`);
      },
      (u) => {
        scope.set("u", u);
        return assertFiniteBounded(compiled.y.evaluate(scope), `curve y at u=${u.toFixed(4)}`);
      },
      (u) => {
        scope.set("u", u);
        return assertFiniteBounded(compiled.z.evaluate(scope), `curve z at u=${u.toFixed(4)}`);
      },
    );

    // Sample and validate before allocating the tube buffers.
    const pts = curve.getPoints(segments);
    const tube = new THREE.TubeGeometry(curve, segments, tubeRadius, tubeRadialSegments, closed);
    attachCellAttribute(tube);
    tube.computeBoundingSphere();
    let arcLength = 0;
    let maxR = 0;
    for (let i = 0; i < pts.length; i++) {
      const len = pts[i].length();
      if (len > maxR) maxR = len;
      if (i > 0) arcLength += pts[i].distanceTo(pts[i - 1]);
    }
    const closureGap = pts[0].distanceTo(pts[pts.length - 1]);

    const readouts: ComputedReadout[] = [
      { id: "arc-length", label: "Arc Length L", value: arcLength.toFixed(3), unit: "m" },
      { id: "bounding-radius", label: "Max Radius", value: maxR.toFixed(3), unit: "m" },
      { id: "closure-gap", label: "Endpoint Gap", value: closureGap.toFixed(4), unit: "m" },
    ];

    const pParam = spec.parameters.find((p) => p.id === "p");
    const qParam = spec.parameters.find((p) => p.id === "q");
    if (pParam && qParam) {
      const pVal = Math.round(scope.get("p") ?? pParam.initial);
      const qVal = Math.round(scope.get("q") ?? qParam.initial);
      const divisor = gcd(pVal, qVal);
      const crossings = Math.min(pVal * (qVal - 1), qVal * (pVal - 1));
      readouts.push({
        id: "knot-invariants",
        label: "Topology (p, q)",
        value: divisor === 1 ? `Single Knot · c ≥ ${Math.max(0, crossings)}` : `${divisor}-Component Link`,
      });
    }

    const stats: GeometryStats = {
      vertexCount: tube.getAttribute("position").count,
      triangleCount: tube.index ? tube.index.count / 3 : tube.getAttribute("position").count / 3,
      boundingRadius: tube.boundingSphere?.radius ?? maxR,
      readouts,
      sourcePoints: [],
    };

    const centerWire = new THREE.BufferGeometry().setFromPoints(pts);

    return { tube, centerWire, stats };
  };

  let current = createTube(0, initialParams);

  return {
    surfaceGeometry: current.tube,
    wireframeGeometry: current.centerWire,
    get stats() {
      return current.stats;
    },
    update: (timeSeconds, paramValues) => {
      const next = createTube(timeSeconds, paramValues);
      // Copy vertex/normal buffers in-place if topology size matches to keep mesh reference stable
      const prevPos = current.tube.getAttribute("position") as THREE.BufferAttribute;
      const nextPos = next.tube.getAttribute("position") as THREE.BufferAttribute;
      const prevNorm = current.tube.getAttribute("normal") as THREE.BufferAttribute;
      const nextNorm = next.tube.getAttribute("normal") as THREE.BufferAttribute;
      if (prevPos.count === nextPos.count) {
        (prevPos.array as Float32Array).set(nextPos.array as Float32Array);
        (prevNorm.array as Float32Array).set(nextNorm.array as Float32Array);
        prevPos.needsUpdate = true;
        prevNorm.needsUpdate = true;
        current.tube.computeBoundingSphere();

        const prevWire = current.centerWire.getAttribute("position") as THREE.BufferAttribute;
        const nextWire = next.centerWire.getAttribute("position") as THREE.BufferAttribute;
        if (prevWire.count === nextWire.count) {
          (prevWire.array as Float32Array).set(nextWire.array as Float32Array);
          prevWire.needsUpdate = true;
        }
        next.tube.dispose();
        next.centerWire.dispose();
        current.stats = next.stats;
        return next.stats;
      }
      // Fallback: swap contents if count differs
      current.tube.copy(next.tube);
      current.centerWire.copy(next.centerWire);
      next.tube.dispose();
      next.centerWire.dispose();
      current.stats = next.stats;
      return next.stats;
    },
    dispose: () => {
      current.tube.dispose();
      current.centerWire.dispose();
    },
  };
}

function computeParametricSurfaceArea(geometry: THREE.BufferGeometry): {
  area: number;
  minY: number;
  maxY: number;
  boundingRadius: number;
} {
  const pos = geometry.getAttribute("position");
  const idx = geometry.getIndex();
  let minY = Infinity;
  let maxY = -Infinity;
  let maxR2 = 0;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    const r2 = x * x + y * y + z * z;
    if (r2 > maxR2) maxR2 = r2;
  }

  let area = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();

  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(pos, idx.getX(i));
      b.fromBufferAttribute(pos, idx.getX(i + 1));
      c.fromBufferAttribute(pos, idx.getX(i + 2));
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      cross.crossVectors(ab, ac);
      area += 0.5 * cross.length();
    }
  }

  return { area, minY, maxY, boundingRadius: Math.sqrt(maxR2) };
}

function buildParametricSurfaceGeometry(
  spec: Extract<ManifestSpec, { kind: "parametric_surface" }>,
  compiled: Extract<CompiledManifest, { kind: "parametric_surface" }>,
  initialParams: readonly number[],
): BuiltManifestGeometry {
  const { uMin, uMax, vMin, vMax, slices, stacks } = spec.domain;

  const evaluateGeometry = (timeSeconds: number, paramValues: readonly number[]) => {
    assertFiniteTime(timeSeconds);
    const scope = populateScope(spec, paramValues, timeSeconds);
    const geom = new ParametricGeometry(
      (uNorm, vNorm, target) => {
        const u = uMin + uNorm * (uMax - uMin);
        const v = vMin + vNorm * (vMax - vMin);
        scope.set("u", u);
        scope.set("v", v);
        const label = `(u=${u.toFixed(3)}, v=${v.toFixed(3)}, t=${timeSeconds.toFixed(3)})`;
        target.set(
          assertFiniteBounded(compiled.x.evaluate(scope), `surface x ${label}`),
          assertFiniteBounded(compiled.y.evaluate(scope), `surface y ${label}`),
          assertFiniteBounded(compiled.z.evaluate(scope), `surface z ${label}`),
        );
      },
      slices,
      stacks,
    );
    geom.computeVertexNormals();
    attachCellAttribute(geom);
    geom.computeBoundingSphere();

    const metrics = computeParametricSurfaceArea(geom);
    if (!Number.isFinite(metrics.area) || !Number.isFinite(metrics.boundingRadius)) {
      geom.dispose();
      throw new GeometryEvaluationError("Parametric surface metrics are not finite.");
    }
    const readouts: ComputedReadout[] = [
      { id: "surface-area", label: "Surface Area", value: metrics.area.toFixed(3), unit: "m²" },
      { id: "height-span", label: "Vertical Span", value: `[${metrics.minY.toFixed(2)}, ${metrics.maxY.toFixed(2)}]`, unit: "m" },
      { id: "bounding-radius", label: "Bounding Radius", value: metrics.boundingRadius.toFixed(3), unit: "m" },
    ];

    const twistsParam = spec.parameters.find((p) => p.id === "twists");
    if (twistsParam) {
      const n = Math.round(scope.get("twists") ?? twistsParam.initial);
      const orientable = n % 2 === 0;
      const boundaryComponents = orientable ? 2 : 1;
      readouts.push({
        id: "orientability",
        label: "Orientability",
        value: orientable ? `Orientable (2-sided, n=${n})` : `Non-orientable (1-sided, n=${n})`,
      });
      readouts.push({
        id: "euler-char",
        label: "Euler Characteristic χ",
        value: `0 · ${boundaryComponents} boundary ${boundaryComponents === 1 ? "component" : "components"}`,
      });
    } else if (spec.id.includes("klein")) {
      readouts.push({
        id: "orientability",
        label: "Manifold Class",
        value: "Closed Non-orientable (χ = 0)",
      });
    }

    const stats: GeometryStats = {
      vertexCount: geom.getAttribute("position").count,
      triangleCount: geom.index ? geom.index.count / 3 : 0,
      boundingRadius: metrics.boundingRadius,
      readouts,
      sourcePoints: [],
    };

    return { geom, stats };
  };

  const initial = evaluateGeometry(0, initialParams);

  // Sparse structural wireframe lines from the parametric grid
  const wireIndices: number[] = [];
  const sliceCount = slices + 1;
  const uStep = Math.max(1, Math.floor(slices / 24));
  const vStep = Math.max(1, Math.floor(stacks / 10));
  for (let i = 0; i <= stacks; i += vStep) {
    for (let j = 0; j < slices; j++) {
      const a = i * sliceCount + j;
      wireIndices.push(a, a + 1);
    }
  }
  for (let j = 0; j <= slices; j += uStep) {
    for (let i = 0; i < stacks; i++) {
      const a = i * sliceCount + j;
      wireIndices.push(a, a + sliceCount);
    }
  }
  const wireframeGeometry = new THREE.BufferGeometry();
  wireframeGeometry.setAttribute("position", initial.geom.getAttribute("position"));
  wireframeGeometry.setIndex(wireIndices);

  const built: BuiltManifestGeometry = {
    surfaceGeometry: initial.geom,
    wireframeGeometry,
    stats: initial.stats,
    update: (timeSeconds, paramValues) => {
      const next = evaluateGeometry(timeSeconds, paramValues);
      const prevPos = built.surfaceGeometry.getAttribute("position") as THREE.BufferAttribute;
      const nextPos = next.geom.getAttribute("position") as THREE.BufferAttribute;
      const prevNorm = built.surfaceGeometry.getAttribute("normal") as THREE.BufferAttribute;
      const nextNorm = next.geom.getAttribute("normal") as THREE.BufferAttribute;
      if (prevPos.count === nextPos.count) {
        (prevPos.array as Float32Array).set(nextPos.array as Float32Array);
        (prevNorm.array as Float32Array).set(nextNorm.array as Float32Array);
        prevPos.needsUpdate = true;
        prevNorm.needsUpdate = true;
        built.surfaceGeometry.computeBoundingSphere();
      }
      built.stats = next.stats;
      next.geom.dispose();
      return built.stats;
    },
    dispose: () => {
      built.surfaceGeometry.dispose();
      wireframeGeometry.dispose();
    },
  };
  return built;
}

export function buildManifestGeometry(
  spec: ManifestSpec,
  compiled: CompiledManifest,
  initialParams?: readonly number[],
): BuiltManifestGeometry {
  const params = initialParams ?? spec.parameters.map((p) => p.initial);
  switch (spec.kind) {
    case "wave_superposition":
    case "explicit_surface":
      return buildHeightfieldGeometry(
        spec,
        compiled as Extract<CompiledManifest, { kind: "wave_superposition" | "explicit_surface" }>,
        params,
      );
    case "parametric_curve":
      return buildCurveGeometry(
        spec,
        compiled as Extract<CompiledManifest, { kind: "parametric_curve" }>,
        params,
      );
    case "parametric_surface":
      return buildParametricSurfaceGeometry(
        spec,
        compiled as Extract<CompiledManifest, { kind: "parametric_surface" }>,
        params,
      );
  }
}
