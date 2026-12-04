/**
 * MANIFEST — Specification, Geometry Budget, and Numerical Validation.
 *
 * Validates structural JSON schema, scientific metadata, parameter bounds/steps,
 * geometry complexity budgets, AST safety, and finite numerical outputs across
 * the sampling domain before any Three.js buffer is allocated.
 */

import {
  DOMAIN_VARIABLES,
  MANIFEST_LIMITS,
  MANIFEST_SCHEMA_VERSION,
  type CurveDomain,
  type LearningEncounter,
  type ManifestClassification,
  type ManifestKind,
  type ManifestParameter,
  type ManifestProvenance,
  type ManifestSpec,
  type MaterialPreset,
  type ParametricSurfaceDomain,
  type SurfaceDomain,
  type WaveComponentSpec,
} from "../spec/manifestSpec";
import { compileExpression, ExpressionError, type CompiledExpression } from "./expression";

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface CompiledWave {
  id: string;
  label: string;
  expr: CompiledExpression;
  source?: {
    xExpr: CompiledExpression;
    zExpr: CompiledExpression;
  };
}

export type CompiledManifest =
  | {
      kind: "wave_superposition";
      waves: CompiledWave[];
      animateTime: boolean;
    }
  | {
      kind: "explicit_surface";
      y: CompiledExpression;
      animateTime: boolean;
    }
  | {
      kind: "parametric_curve";
      x: CompiledExpression;
      y: CompiledExpression;
      z: CompiledExpression;
      animateTime: boolean;
    }
  | {
      kind: "parametric_surface";
      x: CompiledExpression;
      y: CompiledExpression;
      z: CompiledExpression;
      animateTime: boolean;
    };

export type ValidationResult =
  | { ok: true; spec: ManifestSpec; compiled: CompiledManifest }
  | { ok: false; issues: ValidationIssue[] };

const IDENT_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,23}$/;
const SPEC_ID_RE = /^[a-z0-9][a-z0-9_-]{0,62}$/i;
const VALID_KINDS = new Set<ManifestKind>([
  "wave_superposition",
  "explicit_surface",
  "parametric_curve",
  "parametric_surface",
]);
const VALID_CLASSIFICATIONS = new Set<ManifestClassification>([
  "Mathematics",
  "Wave Mechanics",
  "Differential Geometry",
  "Theoretical Model",
]);
const VALID_MATERIALS = new Set<MaterialPreset>(["mercury", "obsidian", "glass", "anomaly-wire"]);
const RESERVED_PARAM_NAMES = new Set([
  "pi",
  "tau",
  "e",
  "phi",
  "__proto__",
  "constructor",
  "prototype",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function quantizeStep(value: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  const snapped = min + Math.round((clamped - min) / step) * step;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(10));
}

function validateString(
  value: unknown,
  path: string,
  maxLen: number,
  issues: ValidationIssue[],
  allowEmpty = false,
): string | null {
  if (typeof value !== "string") {
    issues.push({ path, message: "Must be a string." });
    return null;
  }
  const trimmed = value.trim();
  if (!allowEmpty && trimmed.length === 0) {
    issues.push({ path, message: "Cannot be empty." });
    return null;
  }
  if (trimmed.length > maxLen) {
    issues.push({ path, message: `Exceeds maximum length (${maxLen}).` });
    return null;
  }
  return trimmed;
}

function validateStringArray(
  raw: unknown,
  path: string,
  issues: ValidationIssue[],
): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    issues.push({ path, message: "Must be a non-empty array of strings." });
    return [];
  }
  if (raw.length > MANIFEST_LIMITS.maxListItems) {
    issues.push({ path, message: `Exceeds maximum of ${MANIFEST_LIMITS.maxListItems} entries.` });
    return [];
  }
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = validateString(raw[i], `${path}[${i}]`, MANIFEST_LIMITS.maxListItemLength, issues);
    if (item) out.push(item);
  }
  return out;
}

function validateParameters(
  rawParams: unknown,
  domainVars: readonly string[],
  issues: ValidationIssue[],
): ManifestParameter[] {
  if (!Array.isArray(rawParams)) {
    issues.push({ path: "parameters", message: "Must be an array." });
    return [];
  }
  if (rawParams.length > MANIFEST_LIMITS.maxParameters) {
    issues.push({
      path: "parameters",
      message: `Exceeds maximum of ${MANIFEST_LIMITS.maxParameters} parameters.`,
    });
    return [];
  }

  const domainVarSet = new Set(domainVars);
  const seen = new Set<string>();
  const params: ManifestParameter[] = [];

  for (let i = 0; i < rawParams.length; i++) {
    const item = rawParams[i];
    const base = `parameters[${i}]`;
    if (!isRecord(item)) {
      issues.push({ path: base, message: "Parameter must be an object." });
      continue;
    }

    const id = validateString(item.id, `${base}.id`, 24, issues);
    if (id) {
      if (!IDENT_RE.test(id)) {
        issues.push({ path: `${base}.id`, message: "Invalid parameter identifier." });
      } else if (RESERVED_PARAM_NAMES.has(id) || domainVarSet.has(id)) {
        issues.push({
          path: `${base}.id`,
          message: `Parameter id "${id}" collides with a domain variable or constant.`,
        });
      } else if (seen.has(id)) {
        issues.push({ path: `${base}.id`, message: `Duplicate parameter id "${id}".` });
      } else {
        seen.add(id);
      }
    }

    const label = validateString(item.label, `${base}.label`, 48, issues);
    const { min, max, step, initial } = item;

    if (!isFiniteNumber(min) || !isFiniteNumber(max) || !isFiniteNumber(step) || !isFiniteNumber(initial)) {
      issues.push({ path: base, message: "min, max, step, and initial must be finite numbers." });
      continue;
    }
    if (
      Math.abs(min) > MANIFEST_LIMITS.maxParameterMagnitude ||
      Math.abs(max) > MANIFEST_LIMITS.maxParameterMagnitude
    ) {
      issues.push({
        path: base,
        message: `Parameter bounds must stay within [-${MANIFEST_LIMITS.maxParameterMagnitude}, ${MANIFEST_LIMITS.maxParameterMagnitude}].`,
      });
      continue;
    }
    if (min >= max) {
      issues.push({ path: base, message: "min must be strictly less than max." });
      continue;
    }
    if (step <= 0 || step > max - min) {
      issues.push({ path: `${base}.step`, message: "step must be positive and <= (max - min)." });
      continue;
    }
    if ((max - min) / step > 10000) {
      issues.push({ path: `${base}.step`, message: "step resolution exceeds 10,000 increments." });
      continue;
    }
    if (initial < min - 1e-9 || initial > max + 1e-9) {
      issues.push({ path: `${base}.initial`, message: "initial must lie within [min, max]." });
      continue;
    }

    let unit: string | undefined;
    if (item.unit !== undefined) {
      const validatedUnit = validateString(item.unit, `${base}.unit`, 16, issues, true);
      if (validatedUnit) unit = validatedUnit;
    }

    if (id && label) {
      params.push({
        id,
        label,
        min,
        max,
        step,
        initial: quantizeStep(initial, min, max, step),
        ...(unit ? { unit } : {}),
      });
    }
  }

  return params;
}

function validateLearningEncounter(
  raw: unknown,
  paramIds: ReadonlySet<string>,
  issues: ValidationIssue[],
): LearningEncounter | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    issues.push({ path: "learningEncounter", message: "Must be an object." });
    return undefined;
  }
  const question = validateString(raw.question, "learningEncounter.question", 260, issues);
  const explanation = validateString(raw.explanation, "learningEncounter.explanation", 480, issues);
  const choices = validateStringArray(raw.choices, "learningEncounter.choices", issues);
  const answerIndex = raw.answerIndex;
  if (
    !isFiniteNumber(answerIndex) ||
    !Number.isInteger(answerIndex) ||
    answerIndex < 0 ||
    answerIndex >= choices.length
  ) {
    issues.push({ path: "learningEncounter.answerIndex", message: "Must reference a valid choice index." });
  }
  const targetParamIds = Array.isArray(raw.targetParamIds)
    ? raw.targetParamIds.filter((p): p is string => typeof p === "string" && paramIds.has(p))
    : [];

  if (!question || !explanation || choices.length < 2 || !isFiniteNumber(answerIndex)) {
    return undefined;
  }
  return { question, choices, answerIndex, explanation, targetParamIds };
}

function validateSurfaceDomain(raw: unknown, issues: ValidationIssue[]): SurfaceDomain | null {
  if (!isRecord(raw)) {
    issues.push({ path: "domain", message: "Surface domain must be an object." });
    return null;
  }
  const { xMin, xMax, zMin, zMax, segmentsX, segmentsZ } = raw;
  if (
    !isFiniteNumber(xMin) ||
    !isFiniteNumber(xMax) ||
    !isFiniteNumber(zMin) ||
    !isFiniteNumber(zMax) ||
    !isFiniteNumber(segmentsX) ||
    !isFiniteNumber(segmentsZ)
  ) {
    issues.push({ path: "domain", message: "All domain bounds and segment counts must be finite numbers." });
    return null;
  }
  if (xMax - xMin < MANIFEST_LIMITS.minDomainSpan || zMax - zMin < MANIFEST_LIMITS.minDomainSpan) {
    issues.push({ path: "domain", message: "Domain spans must be positive." });
    return null;
  }
  if (
    Math.max(Math.abs(xMin), Math.abs(xMax), Math.abs(zMin), Math.abs(zMax)) >
    MANIFEST_LIMITS.maxDomainCoord
  ) {
    issues.push({
      path: "domain",
      message: `Domain coordinates must remain within ±${MANIFEST_LIMITS.maxDomainCoord}.`,
    });
    return null;
  }
  if (!Number.isInteger(segmentsX) || !Number.isInteger(segmentsZ)) {
    issues.push({ path: "domain", message: "segmentsX and segmentsZ must be integers." });
    return null;
  }
  if (
    segmentsX < MANIFEST_LIMITS.minGridSegments ||
    segmentsX > MANIFEST_LIMITS.maxGridSegments ||
    segmentsZ < MANIFEST_LIMITS.minGridSegments ||
    segmentsZ > MANIFEST_LIMITS.maxGridSegments
  ) {
    issues.push({
      path: "domain",
      message: `Grid segments must be between ${MANIFEST_LIMITS.minGridSegments} and ${MANIFEST_LIMITS.maxGridSegments}.`,
    });
    return null;
  }
  if ((segmentsX + 1) * (segmentsZ + 1) > MANIFEST_LIMITS.maxSurfaceVertices) {
    issues.push({
      path: "domain",
      message: `Vertex count exceeds budget (${MANIFEST_LIMITS.maxSurfaceVertices}).`,
    });
    return null;
  }
  return { xMin, xMax, zMin, zMax, segmentsX, segmentsZ };
}

function validateCurveDomain(raw: unknown, issues: ValidationIssue[]): CurveDomain | null {
  if (!isRecord(raw)) {
    issues.push({ path: "domain", message: "Curve domain must be an object." });
    return null;
  }
  const { uMin, uMax, segments, tubeRadius, tubeRadialSegments, closed } = raw;
  if (
    !isFiniteNumber(uMin) ||
    !isFiniteNumber(uMax) ||
    !isFiniteNumber(segments) ||
    !isFiniteNumber(tubeRadius) ||
    !isFiniteNumber(tubeRadialSegments) ||
    typeof closed !== "boolean"
  ) {
    issues.push({ path: "domain", message: "Curve domain contains invalid field types." });
    return null;
  }
  if (uMax - uMin < MANIFEST_LIMITS.minDomainSpan) {
    issues.push({ path: "domain", message: "uMax must exceed uMin." });
    return null;
  }
  if (Math.max(Math.abs(uMin), Math.abs(uMax)) > MANIFEST_LIMITS.maxDomainCoord) {
    issues.push({ path: "domain", message: "Curve parameter range exceeds coordinate limit." });
    return null;
  }
  if (
    !Number.isInteger(segments) ||
    segments < MANIFEST_LIMITS.minCurveSegments ||
    segments > MANIFEST_LIMITS.maxCurveSegments
  ) {
    issues.push({
      path: "domain.segments",
      message: `segments must be an integer in [${MANIFEST_LIMITS.minCurveSegments}, ${MANIFEST_LIMITS.maxCurveSegments}].`,
    });
    return null;
  }
  if (
    !Number.isInteger(tubeRadialSegments) ||
    tubeRadialSegments < MANIFEST_LIMITS.minTubeRadialSegments ||
    tubeRadialSegments > MANIFEST_LIMITS.maxTubeRadialSegments
  ) {
    issues.push({
      path: "domain.tubeRadialSegments",
      message: `tubeRadialSegments must be an integer in [${MANIFEST_LIMITS.minTubeRadialSegments}, ${MANIFEST_LIMITS.maxTubeRadialSegments}].`,
    });
    return null;
  }
  if (tubeRadius < MANIFEST_LIMITS.minTubeRadius || tubeRadius > MANIFEST_LIMITS.maxTubeRadius) {
    issues.push({
      path: "domain.tubeRadius",
      message: `tubeRadius must lie in [${MANIFEST_LIMITS.minTubeRadius}, ${MANIFEST_LIMITS.maxTubeRadius}].`,
    });
    return null;
  }
  return { uMin, uMax, segments, tubeRadius, tubeRadialSegments, closed };
}

function validateParametricSurfaceDomain(
  raw: unknown,
  issues: ValidationIssue[],
): ParametricSurfaceDomain | null {
  if (!isRecord(raw)) {
    issues.push({ path: "domain", message: "Parametric surface domain must be an object." });
    return null;
  }
  const { uMin, uMax, vMin, vMax, slices, stacks } = raw;
  if (
    !isFiniteNumber(uMin) ||
    !isFiniteNumber(uMax) ||
    !isFiniteNumber(vMin) ||
    !isFiniteNumber(vMax) ||
    !isFiniteNumber(slices) ||
    !isFiniteNumber(stacks)
  ) {
    issues.push({ path: "domain", message: "All domain bounds and subdivision counts must be finite numbers." });
    return null;
  }
  if (uMax - uMin < MANIFEST_LIMITS.minDomainSpan || vMax - vMin < MANIFEST_LIMITS.minDomainSpan) {
    issues.push({ path: "domain", message: "u and v domain spans must be positive." });
    return null;
  }
  if (
    Math.max(Math.abs(uMin), Math.abs(uMax), Math.abs(vMin), Math.abs(vMax)) >
    MANIFEST_LIMITS.maxDomainCoord
  ) {
    issues.push({ path: "domain", message: "Parametric domain coordinates exceed limit." });
    return null;
  }
  if (
    !Number.isInteger(slices) ||
    !Number.isInteger(stacks) ||
    slices < MANIFEST_LIMITS.minGridSegments ||
    slices > MANIFEST_LIMITS.maxGridSegments ||
    stacks < MANIFEST_LIMITS.minGridSegments ||
    stacks > MANIFEST_LIMITS.maxGridSegments
  ) {
    issues.push({
      path: "domain",
      message: `slices and stacks must be integers in [${MANIFEST_LIMITS.minGridSegments}, ${MANIFEST_LIMITS.maxGridSegments}].`,
    });
    return null;
  }
  if ((slices + 1) * (stacks + 1) > MANIFEST_LIMITS.maxSurfaceVertices) {
    issues.push({
      path: "domain",
      message: `Parametric surface vertex count exceeds budget (${MANIFEST_LIMITS.maxSurfaceVertices}).`,
    });
    return null;
  }
  return { uMin, uMax, vMin, vMax, slices, stacks };
}

function buildParameterScope(
  parameters: readonly ManifestParameter[],
  values?: readonly number[],
): Map<string, number> {
  const scope = new Map<string, number>();
  for (let i = 0; i < parameters.length; i++) {
    const param = parameters[i];
    scope.set(param.id, values?.[i] ?? param.initial);
  }
  return scope;
}

/**
 * Time samples used when validating animated constructions. These are not a
 * substitute for continuous proof, but they catch the common tan/log/division
 * failures before a buffer is committed.
 */
export const PARAMETER_VALIDATION_TIMES: readonly number[] = Object.freeze([0, 1.25, 2.5, 3.75]);

function dryRunValidate(
  spec: ManifestSpec,
  compiled: CompiledManifest,
  issues: ValidationIssue[],
  parameterValues?: readonly number[],
  timeSamples?: readonly number[],
): void {
  const scope = buildParameterScope(spec.parameters, parameterValues);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const trackPoint = (x: number, y: number, z: number, label: string): boolean => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      issues.push({ path: "equations", message: `Non-finite numerical output at ${label}.` });
      return false;
    }
    if (
      Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > MANIFEST_LIMITS.maxOutputMagnitude
    ) {
      issues.push({
        path: "equations",
        message: `Coordinate magnitude exceeds safe bound (${MANIFEST_LIMITS.maxOutputMagnitude}) at ${label}.`,
      });
      return false;
    }
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    return true;
  };

  const times = compiled.animateTime ? (timeSamples ?? PARAMETER_VALIDATION_TIMES) : [0];

  if (spec.kind === "wave_superposition" && compiled.kind === "wave_superposition") {
    const samples = 8;
    for (const t of times) {
      scope.set("t", t);
      for (const wave of compiled.waves) {
        if (wave.source) {
          const sx = wave.source.xExpr.evaluate(scope);
          const sz = wave.source.zExpr.evaluate(scope);
          if (!Number.isFinite(sx) || !Number.isFinite(sz)) {
            issues.push({
              path: "equations.waves",
              message: `Non-finite source coordinate in wave "${wave.id}".`,
            });
            return;
          }
        }
      }
      for (let ix = 0; ix <= samples; ix++) {
        const x = spec.domain.xMin + (ix / samples) * (spec.domain.xMax - spec.domain.xMin);
        for (let iz = 0; iz <= samples; iz++) {
          const z = spec.domain.zMin + (iz / samples) * (spec.domain.zMax - spec.domain.zMin);
          scope.set("x", x);
          scope.set("z", z);
          scope.set("r", Math.hypot(x, z));
          scope.set("theta", Math.atan2(z, x));
          let y = 0;
          for (const wave of compiled.waves) {
            y += wave.expr.evaluate(scope);
          }
          if (!trackPoint(x, y, z, `(x=${x.toFixed(2)}, z=${z.toFixed(2)}, t=${t})`)) return;
        }
      }
    }
  } else if (spec.kind === "explicit_surface" && compiled.kind === "explicit_surface") {
    const samples = 8;
    for (const t of times) {
      scope.set("t", t);
      for (let ix = 0; ix <= samples; ix++) {
        const x = spec.domain.xMin + (ix / samples) * (spec.domain.xMax - spec.domain.xMin);
        for (let iz = 0; iz <= samples; iz++) {
          const z = spec.domain.zMin + (iz / samples) * (spec.domain.zMax - spec.domain.zMin);
          scope.set("x", x);
          scope.set("z", z);
          scope.set("r", Math.hypot(x, z));
          scope.set("theta", Math.atan2(z, x));
          const y = compiled.y.evaluate(scope);
          if (!trackPoint(x, y, z, `(x=${x.toFixed(2)}, z=${z.toFixed(2)}, t=${t})`)) return;
        }
      }
    }
  } else if (spec.kind === "parametric_curve" && compiled.kind === "parametric_curve") {
    const samples = 24;
    for (const t of times) {
      scope.set("t", t);
      for (let i = 0; i <= samples; i++) {
        const u = spec.domain.uMin + (i / samples) * (spec.domain.uMax - spec.domain.uMin);
        scope.set("u", u);
        const x = compiled.x.evaluate(scope);
        const y = compiled.y.evaluate(scope);
        const z = compiled.z.evaluate(scope);
        if (!trackPoint(x, y, z, `(u=${u.toFixed(2)}, t=${t})`)) return;
      }
    }
  } else if (spec.kind === "parametric_surface" && compiled.kind === "parametric_surface") {
    const samples = 8;
    for (const t of times) {
      scope.set("t", t);
      for (let iu = 0; iu <= samples; iu++) {
        const u = spec.domain.uMin + (iu / samples) * (spec.domain.uMax - spec.domain.uMin);
        for (let iv = 0; iv <= samples; iv++) {
          const v = spec.domain.vMin + (iv / samples) * (spec.domain.vMax - spec.domain.vMin);
          scope.set("u", u);
          scope.set("v", v);
          const x = compiled.x.evaluate(scope);
          const y = compiled.y.evaluate(scope);
          const z = compiled.z.evaluate(scope);
          if (!trackPoint(x, y, z, `(u=${u.toFixed(2)}, v=${v.toFixed(2)}, t=${t})`)) return;
        }
      }
    }
  }

  const span = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ);
  if (!Number.isFinite(span) || span < MANIFEST_LIMITS.minBoundingRadius) {
    issues.push({
      path: "equations",
      message: "Geometry collapses to a degenerate point (bounding span below minimum threshold).",
    });
  }
}

/**
 * Validate a proposed parameter vector against an already-validated spec.
 * This is intentionally separate from `validateManifestSpec`: callers use it
 * before committing a slider/bridge change so the last valid construction is
 * preserved when a parameter would create non-finite or unbounded geometry.
 */
export function validateParameterValues(
  spec: ManifestSpec,
  compiled: CompiledManifest,
  values: readonly number[],
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (values.length !== spec.parameters.length) {
    return [
      {
        path: "parameters",
        message: `Expected ${spec.parameters.length} parameter value(s), received ${values.length}.`,
      },
    ];
  }

  for (let i = 0; i < spec.parameters.length; i++) {
    const param = spec.parameters[i];
    const value = values[i];
    if (!Number.isFinite(value)) {
      issues.push({ path: `parameters[${i}]`, message: `Value for "${param.id}" must be finite.` });
      continue;
    }
    if (value < param.min - 1e-9 || value > param.max + 1e-9) {
      issues.push({
        path: `parameters[${i}]`,
        message: `Value ${value} for "${param.id}" must lie in [${param.min}, ${param.max}].`,
      });
    }
  }

  if (issues.length > 0) return issues;

  dryRunValidate(spec, compiled, issues, values);
  return issues;
}

export function validateManifestSpec(raw: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  if (!isRecord(raw)) {
    return { ok: false, issues: [{ path: "", message: "Specification must be a JSON object." }] };
  }

  if (raw.schemaVersion !== MANIFEST_SCHEMA_VERSION) {
    issues.push({
      path: "schemaVersion",
      message: `Expected "${MANIFEST_SCHEMA_VERSION}".`,
    });
  }

  const id = validateString(raw.id, "id", MANIFEST_LIMITS.maxIdLength, issues);
  if (id && !SPEC_ID_RE.test(id)) {
    issues.push({ path: "id", message: "id must contain only alphanumeric, underscore, or hyphen characters." });
  }

  const title = validateString(raw.title, "title", MANIFEST_LIMITS.maxTitleLength, issues);
  const prompt = validateString(raw.prompt, "prompt", MANIFEST_LIMITS.maxPromptLength, issues);
  const description = validateString(raw.description, "description", MANIFEST_LIMITS.maxDescriptionLength, issues);
  const interpretation = validateString(
    raw.interpretation,
    "interpretation",
    MANIFEST_LIMITS.maxInterpretationLength,
    issues,
  );
  const assumptions = validateStringArray(raw.assumptions, "assumptions", issues);
  const limitations = validateStringArray(raw.limitations, "limitations", issues);
  const equationDisplay = validateString(
    raw.equationDisplay,
    "equationDisplay",
    MANIFEST_LIMITS.maxEquationDisplayLength,
    issues,
  );

  const kind = raw.kind;
  if (typeof kind !== "string" || !VALID_KINDS.has(kind as ManifestKind)) {
    issues.push({ path: "kind", message: "Unsupported manifest kind." });
    return { ok: false, issues };
  }
  const typedKind = kind as ManifestKind;

  const classification = raw.classification;
  if (
    typeof classification !== "string" ||
    !VALID_CLASSIFICATIONS.has(classification as ManifestClassification)
  ) {
    issues.push({ path: "classification", message: "Unsupported classification." });
  }

  const materialPreset = raw.materialPreset;
  if (typeof materialPreset !== "string" || !VALID_MATERIALS.has(materialPreset as MaterialPreset)) {
    issues.push({ path: "materialPreset", message: "Unsupported materialPreset." });
  }

  let provenance: ManifestProvenance = { mode: "offline-preset", isLiveAI: false };
  if (!isRecord(raw.provenance)) {
    issues.push({ path: "provenance", message: "provenance must be an object." });
  } else if (
    raw.provenance.mode !== "offline-preset" &&
    raw.provenance.mode !== "deterministic-parser" &&
    raw.provenance.mode !== "mock-provider" &&
    raw.provenance.mode !== "ai-provider"
  ) {
    issues.push({ path: "provenance.mode", message: "Invalid provenance mode." });
  } else {
    provenance = {
      mode: raw.provenance.mode,
      isLiveAI: raw.provenance.mode === "ai-provider" && Boolean(raw.provenance.isLiveAI),
      ...(typeof raw.provenance.provider === "string"
        ? { provider: raw.provenance.provider.slice(0, 48) }
        : {}),
      ...(typeof raw.provenance.model === "string"
        ? { model: raw.provenance.model.slice(0, 64) }
        : {}),
    };
  }

  const parameters = validateParameters(raw.parameters, DOMAIN_VARIABLES[typedKind], issues);
  const paramIdSet = new Set(parameters.map((p) => p.id));
  const learningEncounter = validateLearningEncounter(raw.learningEncounter, paramIdSet, issues);
  const allowedVars = new Set<string>([...DOMAIN_VARIABLES[typedKind], ...paramIdSet]);
  const paramOnlyVars = new Set<string>(["t", ...paramIdSet]);

  if (!isRecord(raw.equations)) {
    issues.push({ path: "equations", message: "equations must be an object." });
    return { ok: false, issues };
  }

  const animateTime = raw.equations.animateTime;
  if (typeof animateTime !== "boolean") {
    issues.push({ path: "equations.animateTime", message: "animateTime must be a boolean." });
  }

  let validatedSpec: ManifestSpec | null = null;
  let compiled: CompiledManifest | null = null;

  const tryCompile = (exprRaw: unknown, path: string, vars: ReadonlySet<string>): CompiledExpression | null => {
    if (typeof exprRaw !== "string") {
      issues.push({ path, message: "Expression must be a string." });
      return null;
    }
    try {
      return compileExpression(exprRaw, vars);
    } catch (error) {
      const message = error instanceof ExpressionError ? error.message : "Failed to parse expression.";
      issues.push({ path, message });
      return null;
    }
  };

  const commonReady =
    Boolean(id && title && prompt && description && interpretation && equationDisplay) &&
    assumptions.length > 0 &&
    limitations.length > 0 &&
    typeof animateTime === "boolean";

  if (typedKind === "wave_superposition") {
    const domain = validateSurfaceDomain(raw.domain, issues);
    if (!Array.isArray(raw.equations.waves) || raw.equations.waves.length === 0) {
      issues.push({ path: "equations.waves", message: "Must provide at least 1 wave component." });
    } else if (raw.equations.waves.length > MANIFEST_LIMITS.maxWaves) {
      issues.push({
        path: "equations.waves",
        message: `Wave component count exceeds limit (${MANIFEST_LIMITS.maxWaves}).`,
      });
    } else if (domain && commonReady) {
      const wavesSpec: WaveComponentSpec[] = [];
      const compiledWaves: CompiledWave[] = [];
      for (let i = 0; i < raw.equations.waves.length; i++) {
        const w = raw.equations.waves[i];
        const wPath = `equations.waves[${i}]`;
        if (!isRecord(w)) {
          issues.push({ path: wPath, message: "Wave component must be an object." });
          continue;
        }
        const wid = validateString(w.id, `${wPath}.id`, 32, issues);
        const wlabel = validateString(w.label, `${wPath}.label`, 48, issues);
        const exprCompiled = tryCompile(w.expr, `${wPath}.expr`, allowedVars);
        let sourceSpec: { xExpr: string; zExpr: string } | undefined;
        let sourceCompiled: { xExpr: CompiledExpression; zExpr: CompiledExpression } | undefined;
        if (w.source !== undefined) {
          if (!isRecord(w.source)) {
            issues.push({ path: `${wPath}.source`, message: "Wave source must be an object." });
          } else {
            const xCompiled = tryCompile(w.source.xExpr, `${wPath}.source.xExpr`, paramOnlyVars);
            const zCompiled = tryCompile(w.source.zExpr, `${wPath}.source.zExpr`, paramOnlyVars);
            if (xCompiled && zCompiled) {
              sourceSpec = { xExpr: xCompiled.source, zExpr: zCompiled.source };
              sourceCompiled = { xExpr: xCompiled, zExpr: zCompiled };
            }
          }
        }
        if (wid && wlabel && exprCompiled) {
          wavesSpec.push({
            id: wid,
            label: wlabel,
            expr: exprCompiled.source,
            ...(sourceSpec ? { source: sourceSpec } : {}),
          });
          compiledWaves.push({
            id: wid,
            label: wlabel,
            expr: exprCompiled,
            ...(sourceCompiled ? { source: sourceCompiled } : {}),
          });
        }
      }
      if (issues.length === 0) {
        validatedSpec = {
          schemaVersion: MANIFEST_SCHEMA_VERSION,
          id: id!,
          title: title!,
          prompt: prompt!,
          classification: classification as ManifestClassification,
          description: description!,
          interpretation: interpretation!,
          assumptions,
          limitations,
          equationDisplay: equationDisplay!,
          kind: "wave_superposition",
          parameters,
          domain,
          equations: { waves: wavesSpec, animateTime: animateTime as boolean },
          materialPreset: materialPreset as MaterialPreset,
          ...(learningEncounter ? { learningEncounter } : {}),
          provenance,
        };
        compiled = { kind: "wave_superposition", waves: compiledWaves, animateTime: animateTime as boolean };
      }
    }
  } else if (typedKind === "explicit_surface") {
    const domain = validateSurfaceDomain(raw.domain, issues);
    const yCompiled = tryCompile(raw.equations.y, "equations.y", allowedVars);
    if (domain && yCompiled && commonReady && issues.length === 0) {
      validatedSpec = {
        schemaVersion: MANIFEST_SCHEMA_VERSION,
        id: id!,
        title: title!,
        prompt: prompt!,
        classification: classification as ManifestClassification,
        description: description!,
        interpretation: interpretation!,
        assumptions,
        limitations,
        equationDisplay: equationDisplay!,
        kind: "explicit_surface",
        parameters,
        domain,
        equations: { y: yCompiled.source, animateTime: animateTime as boolean },
        materialPreset: materialPreset as MaterialPreset,
        ...(learningEncounter ? { learningEncounter } : {}),
        provenance,
      };
      compiled = { kind: "explicit_surface", y: yCompiled, animateTime: animateTime as boolean };
    }
  } else if (typedKind === "parametric_curve") {
    const domain = validateCurveDomain(raw.domain, issues);
    const xCompiled = tryCompile(raw.equations.x, "equations.x", allowedVars);
    const yCompiled = tryCompile(raw.equations.y, "equations.y", allowedVars);
    const zCompiled = tryCompile(raw.equations.z, "equations.z", allowedVars);
    if (domain && xCompiled && yCompiled && zCompiled && commonReady && issues.length === 0) {
      validatedSpec = {
        schemaVersion: MANIFEST_SCHEMA_VERSION,
        id: id!,
        title: title!,
        prompt: prompt!,
        classification: classification as ManifestClassification,
        description: description!,
        interpretation: interpretation!,
        assumptions,
        limitations,
        equationDisplay: equationDisplay!,
        kind: "parametric_curve",
        parameters,
        domain,
        equations: {
          x: xCompiled.source,
          y: yCompiled.source,
          z: zCompiled.source,
          animateTime: animateTime as boolean,
        },
        materialPreset: materialPreset as MaterialPreset,
        ...(learningEncounter ? { learningEncounter } : {}),
        provenance,
      };
      compiled = {
        kind: "parametric_curve",
        x: xCompiled,
        y: yCompiled,
        z: zCompiled,
        animateTime: animateTime as boolean,
      };
    }
  } else if (typedKind === "parametric_surface") {
    const domain = validateParametricSurfaceDomain(raw.domain, issues);
    const xCompiled = tryCompile(raw.equations.x, "equations.x", allowedVars);
    const yCompiled = tryCompile(raw.equations.y, "equations.y", allowedVars);
    const zCompiled = tryCompile(raw.equations.z, "equations.z", allowedVars);
    if (domain && xCompiled && yCompiled && zCompiled && commonReady && issues.length === 0) {
      validatedSpec = {
        schemaVersion: MANIFEST_SCHEMA_VERSION,
        id: id!,
        title: title!,
        prompt: prompt!,
        classification: classification as ManifestClassification,
        description: description!,
        interpretation: interpretation!,
        assumptions,
        limitations,
        equationDisplay: equationDisplay!,
        kind: "parametric_surface",
        parameters,
        domain,
        equations: {
          x: xCompiled.source,
          y: yCompiled.source,
          z: zCompiled.source,
          animateTime: animateTime as boolean,
        },
        materialPreset: materialPreset as MaterialPreset,
        ...(learningEncounter ? { learningEncounter } : {}),
        provenance,
      };
      compiled = {
        kind: "parametric_surface",
        x: xCompiled,
        y: yCompiled,
        z: zCompiled,
        animateTime: animateTime as boolean,
      };
    }
  }

  if (!validatedSpec || !compiled || issues.length > 0) {
    return { ok: false, issues };
  }

  dryRunValidate(validatedSpec, compiled, issues);
  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return { ok: true, spec: validatedSpec, compiled };
}
