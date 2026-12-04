/**
 * MANIFEST — Deterministic Offline Natural-Language Translator.
 *
 * Converts natural-language mathematical requests into constrained ManifestSpec
 * objects without external API calls or paid usage. Every synthesized spec is
 * verified by `validateManifestSpec` before returning.
 */

import { MANIFEST_SCHEMA_VERSION, type ManifestSpec } from "../spec/manifestSpec";
import { FLAGSHIP_PRESETS, getPresetById } from "../math/presets";
import { validateManifestSpec, type ValidationIssue } from "../math/validator";

export type TranslationResult =
  | { ok: true; spec: ManifestSpec; note: string }
  | { ok: false; error: string; issues?: ValidationIssue[]; code?: string };

const TAU = Number((Math.PI * 2).toFixed(7));

function slugify(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return cleaned ? `nl-${cleaned}` : "nl-manifest";
}

function normalizeUserFormula(raw: string, mapYToZ = false): string {
  let expr = raw
    .trim()
    .replace(/\*\*/g, "^")
    .replace(/×/g, "*")
    .replace(/−/g, "-")
    .replace(/π/g, "pi");

  expr = expr.replace(/(\d)([a-zA-Z(])/g, "$1 * $2");
  expr = expr.replace(/\)(\s*)(\(|[a-zA-Z0-9])/g, ") * $2");

  if (mapYToZ) {
    expr = expr.replace(/\by\b/g, "z");
  }
  return expr;
}

function cloneSpec(spec: ManifestSpec, prompt: string, idSuffix?: string): ManifestSpec {
  const cloned = JSON.parse(JSON.stringify(spec)) as ManifestSpec;
  cloned.prompt = prompt;
  cloned.id = idSuffix ? `${spec.id}-${idSuffix}` : spec.id;
  cloned.provenance = {
    mode: "deterministic-parser",
    provider: "manifest-offline-rules",
    isLiveAI: false,
  };
  return cloned;
}

function extractNumbers(text: string): number[] {
  const matches = text.match(/-?\d+(?:\.\d+)?/g);
  return matches ? matches.map(Number).filter((n) => Number.isFinite(n)) : [];
}

function finalizeSpec(spec: ManifestSpec, note: string): TranslationResult {
  const validation = validateManifestSpec(spec);
  if (!validation.ok) {
    return {
      ok: false,
      error: validation.issues.map((i) => `${i.path || "spec"}: ${i.message}`).join("; "),
      issues: validation.issues,
    };
  }
  return { ok: true, spec: validation.spec, note };
}

function tryParseParametricTriplet(prompt: string): ManifestSpec | null {
  const xMatch = /\bx\s*\(\s*u\s*\)\s*=\s*([^;\n,]+)/i.exec(prompt);
  const yMatch = /\by\s*\(\s*u\s*\)\s*=\s*([^;\n,]+)/i.exec(prompt);
  const zMatch = /\bz\s*\(\s*u\s*\)\s*=\s*([^;\n,]+)/i.exec(prompt);
  if (!xMatch || !yMatch || !zMatch) return null;

  const xExpr = normalizeUserFormula(xMatch[1]);
  const yExpr = normalizeUserFormula(yMatch[1]);
  const zExpr = normalizeUserFormula(zMatch[1]);

  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    id: slugify(prompt),
    title: "Custom Parametric Curve",
    prompt,
    classification: "Mathematics",
    description: "Synthesized 1D parametric trajectory γ(u) = (x(u), y(u), z(u)) extruded into a mercury tube.",
    interpretation: "Each point along u ∈ [0, 2π] evaluates a validated scalar AST triplet into 3D coordinates.",
    assumptions: [
      "Curve parameter u spans [0, 2π] with 300 uniform Frenet tube segments.",
      "Uniform circular tube cross-section of radius 0.1 m.",
    ],
    limitations: [
      "Sharp cusps or zero-derivative points may twist Frenet frames locally.",
    ],
    equationDisplay: `γ(u) = (${xExpr}, ${yExpr}, ${zExpr})`,
    kind: "parametric_curve",
    parameters: [
      { id: "scale", label: "Global Scale", min: 0.4, max: 2.2, step: 0.05, initial: 1.0 },
    ],
    domain: {
      uMin: 0,
      uMax: TAU,
      segments: 300,
      tubeRadius: 0.1,
      tubeRadialSegments: 12,
      closed: false,
    },
    equations: {
      x: `scale * (${xExpr})`,
      y: `scale * (${yExpr})`,
      z: `scale * (${zExpr})`,
      animateTime: false,
    },
    materialPreset: "mercury",
    provenance: { mode: "deterministic-parser", provider: "manifest-offline-rules", isLiveAI: false },
  };
}

function tryParseExplicitSurfaceFormula(prompt: string): ManifestSpec | null {
  const match = /(?:^|\s)(?:f\s*\(\s*x\s*,\s*([yz])\s*\)|([yz]))\s*=\s*([^\n;]+)/i.exec(prompt);
  if (!match) return null;

  const secondVar = (match[1] ?? "").toLowerCase();
  const lhs = (match[2] ?? "").toLowerCase();
  const rawRhs = match[3].trim();
  if (!rawRhs) return null;

  const expanded = normalizeUserFormula(rawRhs, false);
  const mapYToZ = secondVar === "y" || (lhs === "z" && /\by\b/.test(expanded) && !/\bz\b/.test(expanded));
  const yExpr = mapYToZ ? expanded.replace(/\by\b/g, "z") : expanded;

  const hasA = /\ba\b/.test(yExpr);
  const hasK = /\bk\b/.test(yExpr);
  const parameters: ManifestSpec["parameters"] = [
    { id: "amp", label: "Amplitude Scale", min: 0.2, max: 2.5, step: 0.05, initial: 1.0 },
  ];
  if (hasA) parameters.push({ id: "a", label: "Parameter a", min: -2, max: 2, step: 0.05, initial: 0.5 });
  if (hasK) parameters.push({ id: "k", label: "Frequency k", min: 0.5, max: 10, step: 0.25, initial: 3.0 });

  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    id: slugify(prompt),
    title: "Explicit Mathematical Surface",
    prompt,
    classification: "Mathematics",
    description: "Scalar heightfield parsed from natural-language formula and bound to interactive scale controls.",
    interpretation: "Evaluates the scalar expression over a bounded Cartesian plane, mapping mathematical elevation to vertical displacement.",
    assumptions: [
      "Cartesian z = f(x, y) mapped cleanly into Y-up 3D coordinates over [−2.6, 2.6]².",
      "Single-valued smooth heightfield sampled at 68×68 resolution.",
    ],
    limitations: [
      "Singularities (e.g. 1/0) or values exceeding ±500 m are rejected during dry-run validation.",
    ],
    equationDisplay: `y(x,z,t) = amp · (${yExpr})`,
    kind: "explicit_surface",
    parameters,
    domain: {
      xMin: -2.6,
      xMax: 2.6,
      zMin: -2.6,
      zMax: 2.6,
      segmentsX: 68,
      segmentsZ: 68,
    },
    equations: {
      y: `amp * (${yExpr})`,
      animateTime: /\bt\b/.test(yExpr),
    },
    materialPreset: "obsidian",
    provenance: { mode: "deterministic-parser", provider: "manifest-offline-rules", isLiveAI: false },
  };
}

export function translatePromptDeterministic(rawPrompt: string): TranslationResult {
  const prompt = rawPrompt.trim();
  if (!prompt) {
    return { ok: false, error: "Enter a mathematical request or select a flagship demonstration." };
  }
  if (prompt.length > 400) {
    return { ok: false, error: "Prompt exceeds maximum length (400 characters)." };
  }

  const lower = prompt.toLowerCase();

  // Reject obvious code-injection / arbitrary execution attempts cleanly
  if (
    lower.includes("javascript") ||
    lower.includes("glsl") ||
    lower.includes("eval(") ||
    lower.includes("function(") ||
    lower.includes("import(") ||
    lower.includes("<script")
  ) {
    return {
      ok: false,
      error: "Rejected: arbitrary code, GLSL shaders, and script payloads are prohibited by MANIFEST validation.",
    };
  }

  const triplet = tryParseParametricTriplet(prompt);
  if (triplet) {
    return finalizeSpec(triplet, "Parsed explicit parametric curve equations γ(u).");
  }

  const explicit = tryParseExplicitSurfaceFormula(prompt);
  if (explicit) {
    return finalizeSpec(explicit, "Parsed explicit surface equation into bounded AST.");
  }

  if (
    lower.includes("interference") ||
    (lower.includes("two") && lower.includes("wave")) ||
    lower.includes("double slit") ||
    lower.includes("superposition")
  ) {
    const base = cloneSpec(getPresetById("wave-interference") ?? FLAGSHIP_PRESETS[0], prompt, "custom");
    const nums = extractNumbers(lower);
    if (base.kind === "wave_superposition") {
      if (lower.includes("destructive") || lower.includes("out of phase") || lower.includes("pi")) {
        const phaseParam = base.parameters.find((p) => p.id === "phase");
        if (phaseParam) phaseParam.initial = 3.14;
      }
      if (nums.length >= 1 && nums[0] >= 0.5 && nums[0] <= 4.4 && !lower.includes("two")) {
        const dParam = base.parameters.find((p) => p.id === "d");
        if (dParam) dParam.initial = nums[0];
      }
    }
    return finalizeSpec(base, "Synthesized two-source wave superposition specification.");
  }

  if (lower.includes("standing") || lower.includes("chladni") || lower.includes("eigenmode") || lower.includes("nodal")) {
    const base = cloneSpec(getPresetById("standing-eigenmode")!, prompt, "custom");
    const ints = extractNumbers(lower).filter((n) => Number.isInteger(n) && n >= 1 && n <= 5);
    if (ints.length >= 2) {
      const mParam = base.parameters.find((p) => p.id === "m");
      const nParam = base.parameters.find((p) => p.id === "n");
      if (mParam) mParam.initial = ints[0];
      if (nParam) nParam.initial = ints[1];
    }
    return finalizeSpec(base, "Synthesized Chladni standing-wave eigenmode field.");
  }

  if (lower.includes("torus knot") || lower.includes("trefoil") || lower.includes("cinquefoil") || lower.includes("knot")) {
    const base = cloneSpec(getPresetById("torus-knot")!, prompt, "custom");
    const pParam = base.parameters.find((p) => p.id === "p");
    const qParam = base.parameters.find((p) => p.id === "q");
    if (lower.includes("trefoil") && pParam && qParam) {
      pParam.initial = 2;
      qParam.initial = 3;
    } else if (lower.includes("cinquefoil") && pParam && qParam) {
      pParam.initial = 2;
      qParam.initial = 5;
    } else {
      const ints = extractNumbers(lower).filter((n) => Number.isInteger(n) && n >= 1 && n <= 9);
      if (ints.length >= 2 && pParam && qParam) {
        pParam.initial = Math.min(7, ints[0]);
        qParam.initial = Math.min(9, ints[1]);
      }
    }
    return finalizeSpec(base, "Synthesized parametric (p, q) torus knot curve.");
  }

  if (lower.includes("mobius") || lower.includes("möbius") || lower.includes("moebius")) {
    const base = cloneSpec(getPresetById("mobius-topology")!, prompt, "custom");
    const ints = extractNumbers(lower).filter((n) => Number.isInteger(n) && n >= 0 && n <= 5);
    if (ints.length >= 1) {
      const twist = base.parameters.find((p) => p.id === "twists");
      if (twist) twist.initial = ints[0];
    } else if (lower.includes("double") || lower.includes("two")) {
      const twist = base.parameters.find((p) => p.id === "twists");
      if (twist) twist.initial = 2;
    } else if (lower.includes("triple") || lower.includes("three")) {
      const twist = base.parameters.find((p) => p.id === "twists");
      if (twist) twist.initial = 3;
    }
    return finalizeSpec(base, "Synthesized parametric Möbius manifold.");
  }

  if (lower.includes("klein")) {
    const base = cloneSpec(getPresetById("klein-immersion")!, prompt, "custom");
    return finalizeSpec(base, "Synthesized figure-8 Klein bottle immersion.");
  }

  if (lower.includes("helix") || lower.includes("spiral") || lower.includes("coil")) {
    const spec: ManifestSpec = {
      schemaVersion: MANIFEST_SCHEMA_VERSION,
      id: slugify(prompt),
      title: "Parametric Cylindrical Helix",
      prompt,
      classification: "Differential Geometry",
      description: "Constant-curvature, constant-torsion helical space curve wrapped around a vertical axis.",
      interpretation: "Both curvature κ and torsion τ remain strictly constant along the curve, yielding uniform pitch and radius.",
      assumptions: [
        "Constant radius cylinder parameterized over u ∈ [0, 2π].",
      ],
      limitations: [
        "Open curve endpoints are not smoothly closed.",
      ],
      equationDisplay: "γ(u) = (R·cos(n·u + ωt), h·(u/2π − 0.5), R·sin(n·u + ωt))",
      kind: "parametric_curve",
      parameters: [
        { id: "R", label: "Helix Radius", min: 0.4, max: 2.4, step: 0.05, initial: 1.35, unit: "m" },
        { id: "turns", label: "Turn Count", min: 1, max: 8, step: 0.5, initial: 4 },
        { id: "height", label: "Vertical Span", min: 1.0, max: 4.5, step: 0.1, initial: 2.8, unit: "m" },
      ],
      domain: {
        uMin: 0,
        uMax: TAU,
        segments: 260,
        tubeRadius: 0.095,
        tubeRadialSegments: 12,
        closed: false,
      },
      equations: {
        x: "R * cos(turns * u + 0.5 * t)",
        y: "height * (u / tau - 0.5)",
        z: "R * sin(turns * u + 0.5 * t)",
        animateTime: true,
      },
      materialPreset: "mercury",
      provenance: { mode: "deterministic-parser", provider: "manifest-offline-rules", isLiveAI: false },
    };
    return finalizeSpec(spec, "Synthesized parametric cylindrical helix.");
  }

  if (lower.includes("lissajous") || lower.includes("harmonic curve")) {
    const ints = extractNumbers(lower).filter((n) => Number.isInteger(n) && n >= 1 && n <= 8);
    const spec: ManifestSpec = {
      schemaVersion: MANIFEST_SCHEMA_VERSION,
      id: slugify(prompt),
      title: "3D Lissajous Harmonic Loop",
      prompt,
      classification: "Mathematics",
      description: "Three-dimensional harmonic curve generated by rational frequency ratios along orthogonal axes.",
      interpretation: "Integer frequency ratios (fx : fy : fz) guarantee a periodic closed trajectory in 3-space.",
      assumptions: ["Rational integer frequencies over u ∈ [0, 2π]."],
      limitations: ["Self-intersections may occur when frequencies share even factors and phase δ = 0."],
      equationDisplay: "γ(u) = (1.6·sin(fx·u + δ), 1.25·sin(fy·u), 1.6·sin(fz·u))",
      kind: "parametric_curve",
      parameters: [
        { id: "fx", label: "Freq X", min: 1, max: 8, step: 1, initial: ints[0] ?? 3 },
        { id: "fy", label: "Freq Y", min: 1, max: 8, step: 1, initial: ints[1] ?? 4 },
        { id: "fz", label: "Freq Z", min: 1, max: 8, step: 1, initial: ints[2] ?? 5 },
        { id: "delta", label: "Phase δ", min: 0, max: 3.14, step: 0.05, initial: 0.8, unit: "rad" },
      ],
      domain: {
        uMin: 0,
        uMax: TAU,
        segments: 340,
        tubeRadius: 0.085,
        tubeRadialSegments: 12,
        closed: true,
      },
      equations: {
        x: "1.6 * sin(fx * u + delta + 0.25 * t)",
        y: "1.25 * sin(fy * u)",
        z: "1.6 * sin(fz * u)",
        animateTime: true,
      },
      materialPreset: "glass",
      provenance: { mode: "deterministic-parser", provider: "manifest-offline-rules", isLiveAI: false },
    };
    return finalizeSpec(spec, "Synthesized 3D Lissajous harmonic trajectory.");
  }

  if (lower.includes("monkey saddle")) {
    const spec: ManifestSpec = {
      schemaVersion: MANIFEST_SCHEMA_VERSION,
      id: slugify(prompt),
      title: "Monkey Saddle Surface",
      prompt,
      classification: "Differential Geometry",
      description: "Degenerate cubic saddle z = Re((x + iz)³) = x³ − 3xz² exhibiting threefold symmetry around the origin.",
      interpretation: "Both Gaussian curvature K and mean curvature H vanish at (0, 0), forming a flat umbilical saddle with three alternating valleys and ridges.",
      assumptions: ["Smooth cubic polynomial heightfield over [−2.1, 2.1]²."],
      limitations: ["Steep cubic growth near domain corners."],
      equationDisplay: "y(x,z) = a · (x³ − 3x·z²)",
      kind: "explicit_surface",
      parameters: [
        { id: "a", label: "Cubic Scale a", min: 0.04, max: 0.35, step: 0.01, initial: 0.14 },
        { id: "ripple", label: "Radial Pulse", min: 0, max: 0.35, step: 0.01, initial: 0.08 },
      ],
      domain: {
        xMin: -2.1,
        xMax: 2.1,
        zMin: -2.1,
        zMax: 2.1,
        segmentsX: 64,
        segmentsZ: 64,
      },
      equations: {
        y: "a * (x^3 - 3 * x * z^2) + ripple * cos(4 * r - t) * exp(-0.2 * r^2)",
        animateTime: true,
      },
      materialPreset: "obsidian",
      provenance: { mode: "deterministic-parser", provider: "manifest-offline-rules", isLiveAI: false },
    };
    return finalizeSpec(spec, "Synthesized threefold monkey saddle surface.");
  }

  if (lower.includes("enneper") || lower.includes("minimal surface")) {
    const spec: ManifestSpec = {
      schemaVersion: MANIFEST_SCHEMA_VERSION,
      id: slugify(prompt),
      title: "Enneper Minimal Surface",
      prompt,
      classification: "Differential Geometry",
      description: "Self-intersecting minimal surface of zero mean curvature H = 0 everywhere.",
      interpretation: "Defined via Weierstrass–Enneper representation, principal curvatures are equal and opposite at every point when breath warp = 0.",
      assumptions: ["Bounded parameter square (u, v) ∈ [−1.6, 1.6]²."],
      limitations: ["Self-intersects for parameter radii beyond √3 ≈ 1.732."],
      equationDisplay: "r(u,v) = s·(u − u³/3 + uv², u² − v², v − v³/3 + u²v)",
      kind: "parametric_surface",
      parameters: [
        { id: "s", label: "Scale Factor", min: 0.3, max: 1.0, step: 0.05, initial: 0.62 },
        { id: "warp", label: "Normal Breath", min: 0, max: 0.25, step: 0.01, initial: 0.05 },
      ],
      domain: {
        uMin: -1.6,
        uMax: 1.6,
        vMin: -1.6,
        vMax: 1.6,
        slices: 56,
        stacks: 56,
      },
      equations: {
        x: "s * (u - (u^3) / 3 + u * v^2)",
        y: "s * (u^2 - v^2) + warp * sin(t) * (u^2 + v^2) * 0.25",
        z: "s * (v - (v^3) / 3 + v * u^2)",
        animateTime: true,
      },
      materialPreset: "mercury",
      provenance: { mode: "deterministic-parser", provider: "manifest-offline-rules", isLiveAI: false },
    };
    return finalizeSpec(spec, "Synthesized Enneper zero-mean-curvature minimal surface.");
  }

  if (lower.includes("saddle") || lower.includes("hyperbolic") || lower.includes("paraboloid")) {
    const base = cloneSpec(getPresetById("hyperbolic-ripple-surface")!, prompt, "custom");
    return finalizeSpec(base, "Synthesized hyperbolic saddle-harmonic surface.");
  }

  if (
    lower.includes("sinc") ||
    lower.includes("mexican") ||
    lower.includes("ripple") ||
    lower.includes("gaussian") ||
    lower.includes("surface")
  ) {
    const spec: ManifestSpec = {
      schemaVersion: MANIFEST_SCHEMA_VERSION,
      id: slugify(prompt),
      title: "Radial Sinc Wave Packet",
      prompt,
      classification: "Mathematics",
      description: "Axisymmetric damped sinc-Gaussian surface showing concentric phase rings decaying from the origin.",
      interpretation: "Combines radial cosine oscillation with a Gaussian envelope e^(−d·r²) that localizes wave energy near the origin.",
      assumptions: ["Axisymmetric scalar wave packet over [−3, 3]²."],
      limitations: ["Truncated at grid boundaries where Gaussian envelope is small."],
      equationDisplay: "y(x,z,t) = A · cos(k·r − 2.2t) · exp(−d·r²)",
      kind: "explicit_surface",
      parameters: [
        { id: "A", label: "Peak Amplitude", min: 0.1, max: 1.4, step: 0.05, initial: 0.75, unit: "m" },
        { id: "k", label: "Spatial Frequency", min: 1.5, max: 12.0, step: 0.25, initial: 5.5, unit: "rad/m" },
        { id: "d", label: "Gaussian Decay", min: 0.05, max: 0.8, step: 0.02, initial: 0.24 },
      ],
      domain: {
        xMin: -3.0,
        xMax: 3.0,
        zMin: -3.0,
        zMax: 3.0,
        segmentsX: 72,
        segmentsZ: 72,
      },
      equations: {
        y: "A * cos(k * r - 2.2 * t) * exp(-d * r^2)",
        animateTime: true,
      },
      materialPreset: "mercury",
      provenance: { mode: "deterministic-parser", provider: "manifest-offline-rules", isLiveAI: false },
    };
    return finalizeSpec(spec, "Synthesized radial harmonic wave packet surface.");
  }

  return {
    ok: false,
    error:
      'Unrecognized mathematical phrasing. Try e.g. "two-wave interference", "torus knot 3,5", "mobius strip", "saddle surface", "lissajous curve", "helix", "klein bottle", or an explicit formula like "y = 0.4 * sin(3*x) * cos(3*z)".',
  };
}
