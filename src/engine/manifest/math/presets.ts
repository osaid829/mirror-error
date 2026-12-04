import { MANIFEST_SCHEMA_VERSION, type ManifestSpec } from "../spec/manifestSpec";

const TAU = Number((Math.PI * 2).toFixed(7));

export const FLAGSHIP_PRESETS: readonly ManifestSpec[] = [
  {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    id: "wave-interference",
    title: "Dual-Source Wave Interference",
    prompt: "Interference between two circular waves with configurable separation, wavenumber, amplitude, and phase offset",
    classification: "Wave Mechanics",
    description:
      "Linear superposition of two coherent circular wavefields radiating from displaced point sources. Nodal hyperbolas form where the path difference equals an odd half-wavelength.",
    interpretation:
      "At any point (x, z), the resulting displacement is the algebraic sum y = y₁ + y₂. When Δ(k·r) + φ is an even multiple of π, crests reinforce (constructive interference); when it is an odd multiple of π, crests and troughs cancel into stationary nodal lines (destructive interference).",
    assumptions: [
      "Linear scalar wave superposition (no nonlinear wave-wave scattering).",
      "Isotropic 2D propagation speed with exponential spatial attenuation e^(−0.18r).",
      "Coherent monochromatic sources oscillating at common angular frequency ω.",
    ],
    limitations: [
      "Bounded square domain [−3.2, 3.2] m without absorbing boundary reflections.",
      "Spatial attenuation uses an illustrative 0.18 m⁻¹ decay rather than exact 1/√r Hankel asymptotics near r = 0.",
    ],
    equationDisplay: "y(x,z,t) = A₁·sin(k·r₁ − ωt)·e^(−0.18r₁) + A₂·sin(k·r₂ − ωt + φ)·e^(−0.18r₂)",
    kind: "wave_superposition",
    parameters: [
      { id: "d", label: "Source Separation", min: 0.4, max: 4.4, step: 0.1, initial: 2.2, unit: "m" },
      { id: "k", label: "Wavenumber k", min: 1.5, max: 12.0, step: 0.25, initial: 5.5, unit: "rad/m" },
      { id: "A1", label: "Source I Amplitude", min: 0, max: 0.6, step: 0.02, initial: 0.28, unit: "m" },
      { id: "A2", label: "Source II Amplitude", min: 0, max: 0.6, step: 0.02, initial: 0.28, unit: "m" },
      { id: "phase", label: "Phase Offset φ", min: 0, max: 6.28, step: 0.05, initial: 0, unit: "rad" },
      { id: "w", label: "Angular Freq ω", min: 0, max: 8.0, step: 0.2, initial: 2.6, unit: "rad/s" },
    ],
    domain: {
      xMin: -3.2,
      xMax: 3.2,
      zMin: -3.2,
      zMax: 3.2,
      segmentsX: 72,
      segmentsZ: 72,
    },
    equations: {
      waves: [
        {
          id: "source-1",
          label: "Wave Source I",
          expr: "A1 * sin(k * hypot(x + d / 2, z) - w * t) * exp(-0.18 * hypot(x + d / 2, z))",
          source: { xExpr: "-d / 2", zExpr: "0" },
        },
        {
          id: "source-2",
          label: "Wave Source II",
          expr: "A2 * sin(k * hypot(x - d / 2, z) - w * t + phase) * exp(-0.18 * hypot(x - d / 2, z))",
          source: { xExpr: "d / 2", zExpr: "0" },
        },
      ],
      animateTime: true,
    },
    materialPreset: "mercury",
    learningEncounter: {
      question:
        "With equal source amplitudes (A₁ = A₂), if you shift Source II phase offset φ from 0 to 3.14 rad (π), what happens along the central bisector x = 0?",
      choices: [
        "Constructive crest doubles in amplitude",
        "Destructive cancellation creates a flat nodal line (y = 0)",
        "The wavelength λ doubles across the entire grid",
      ],
      answerIndex: 1,
      explanation:
        "Along x = 0, both sources are equidistant (r₁ = r₂). Shifting φ by π puts Wave II half a cycle out of phase with Wave I, so sin(θ) + sin(θ + π) = 0 everywhere along the central bisector.",
      targetParamIds: ["phase", "A1", "A2"],
    },
    provenance: { mode: "offline-preset", isLiveAI: false },
  },
  {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    id: "hyperbolic-ripple-surface",
    title: "Saddle-Harmonic Manifold",
    prompt: "Configurable mathematical surface combining a hyperbolic saddle with damped radial harmonics",
    classification: "Mathematics",
    description:
      "An explicit scalar field y = f(x, z, t) uniting negative Gaussian saddle curvature with an anisotropic shear term and radial harmonic modulation.",
    interpretation:
      "Near the origin, the quadratic form a(x² − z²) + s·xz has opposite principal curvatures, creating a saddle point where orthogonal directions curve upward and downward simultaneously while radial ripples propagate outward.",
    assumptions: [
      "Single-valued explicit heightfield z_height = f(x, y) mapped to Y-up coordinates.",
      "Uniform Cartesian sampling over [−2.4, 2.4]² with 68×68 subdivisions.",
    ],
    limitations: [
      "Explicit heightfields cannot represent vertical overhangs or multi-valued folds.",
      "High spatial frequency k > 10 may alias near grid Nyquist limit.",
    ],
    equationDisplay: "y(x,z,t) = a(x² − z²) + s·xz + b·cos(kr − 1.2t)·e^(−0.12r²)",
    kind: "explicit_surface",
    parameters: [
      { id: "a", label: "Saddle Curvature", min: -0.45, max: 0.45, step: 0.01, initial: 0.22 },
      { id: "b", label: "Harmonic Amplitude", min: 0, max: 0.65, step: 0.02, initial: 0.28, unit: "m" },
      { id: "k", label: "Radial Frequency", min: 1.0, max: 10.0, step: 0.25, initial: 4.25, unit: "rad/m" },
      { id: "shear", label: "Anisotropic Shear", min: -0.5, max: 0.5, step: 0.02, initial: 0.0 },
    ],
    domain: {
      xMin: -2.4,
      xMax: 2.4,
      zMin: -2.4,
      zMax: 2.4,
      segmentsX: 68,
      segmentsZ: 68,
    },
    equations: {
      y: "a * (x^2 - z^2) + shear * x * z + b * cos(k * r - 1.2 * t) * exp(-0.12 * r^2)",
      animateTime: true,
    },
    materialPreset: "obsidian",
    learningEncounter: {
      question:
        "If Saddle Curvature a switches sign from +0.22 to −0.22 (with shear = 0), how does the surface geometry transform?",
      choices: [
        "It rotates by 90° around the vertical axis (axes swap elevation)",
        "It collapses into a flat plane",
        "Its surface area doubles",
      ],
      answerIndex: 0,
      explanation:
        "Negating a(x² − z²) gives a(z² − x²), which is identical to swapping the x and z axes (a 90° rotation around the Y axis).",
      targetParamIds: ["a", "b"],
    },
    provenance: { mode: "offline-preset", isLiveAI: false },
  },
  {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    id: "mobius-topology",
    title: "Configurable Möbius Manifold",
    prompt: "Parametric Möbius strip with configurable half-twists, radius, strip width, and harmonic edge ripple",
    classification: "Differential Geometry",
    description:
      "A single-sided manifold embedded in R³. Odd half-twist counts yield a non-orientable surface with a single boundary loop; even counts restore two-sided orientability.",
    interpretation:
      "Traversing u from 0 to 2π carries the normal vector along the spine while rotating the cross-section by n·π radians. Odd n reverses normal orientation upon return, eliminating any global inside/outside distinction.",
    assumptions: [
      "Zero-thickness embedded 2-manifold rendered double-sided.",
      "Parameter v ∈ [−1, 1] maps across strip width without self-collision for w < R.",
    ],
    limitations: [
      "Does not model physical bending energy or paper developability constraints for large phase warp.",
      "If w ≥ R, the inner edge passes through the central axis.",
    ],
    equationDisplay: "r(u,v) = ((R + vw·cos(nu/2))cos u, vw·sin(nu/2), (R + vw·cos(nu/2))sin u)",
    kind: "parametric_surface",
    parameters: [
      { id: "R", label: "Major Radius", min: 1.0, max: 2.5, step: 0.05, initial: 1.75, unit: "m" },
      { id: "w", label: "Strip Half-Width", min: 0.2, max: 0.95, step: 0.05, initial: 0.6, unit: "m" },
      { id: "twists", label: "Half-Twists n", min: 0, max: 5, step: 1, initial: 1 },
      { id: "ripple", label: "Phase Warp", min: 0, max: 0.3, step: 0.01, initial: 0.04, unit: "m" },
    ],
    domain: {
      uMin: 0,
      uMax: TAU,
      vMin: -1,
      vMax: 1,
      slices: 96,
      stacks: 22,
    },
    equations: {
      x: "(R + v * w * cos(twists * u / 2)) * cos(u)",
      y: "v * w * sin(twists * u / 2) + ripple * sin(3 * u + t)",
      z: "(R + v * w * cos(twists * u / 2)) * sin(u)",
      animateTime: true,
    },
    materialPreset: "mercury",
    learningEncounter: {
      question:
        "What changes topologically when you increase Half-Twists n from 1 (classic Möbius strip) to 2?",
      choices: [
        "The surface becomes orientable (two-sided) with two separate boundary edges",
        "The Euler characteristic χ changes from 0 to 2",
        "The surface area becomes zero",
      ],
      answerIndex: 0,
      explanation:
        "Even half-twist counts (n = 2 = one full 360° twist) restore consistent normal orientation, yielding a two-sided orientable ribbon with two distinct boundary curves.",
      targetParamIds: ["twists", "w"],
    },
    provenance: { mode: "offline-preset", isLiveAI: false },
  },
  {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    id: "torus-knot",
    title: "(p, q) Torus Knot",
    prompt: "Parametric (p,q) torus knot winding longitudinally and meridionally on an invisible torus",
    classification: "Differential Geometry",
    description:
      "A closed curve embedded on the surface of a torus. When p and q are coprime, the trajectory forms a single knotted loop; otherwise it splits into gcd(p, q) linked components.",
    interpretation:
      "The curve winds p times around the torus axis of symmetry and q times through the central hole. Topological invariants such as minimum crossing number min(p(q−1), q(p−1)) emerge directly from coprime winding integers.",
    assumptions: [
      "Extruded as a uniform circular tube of radius 0.125 m around the 1D centerline γ(u).",
      "Single parametric sweep u ∈ [0, 2π].",
    ],
    limitations: [
      "When gcd(p, q) > 1, a single curve parametrization traces only one reduced orbit rather than all linked components.",
      "Large minor radius r relative to R can produce self-overlapping tube cross-sections.",
    ],
    equationDisplay: "γ(u) = ((R + r·cos(qu))cos(pu), r·sin(qu), (R + r·cos(qu))sin(pu))",
    kind: "parametric_curve",
    parameters: [
      { id: "p", label: "Longitudinal p", min: 1, max: 7, step: 1, initial: 3 },
      { id: "q", label: "Meridional q", min: 1, max: 9, step: 1, initial: 5 },
      { id: "R", label: "Major Radius", min: 1.0, max: 2.3, step: 0.05, initial: 1.55, unit: "m" },
      { id: "r", label: "Minor Radius", min: 0.25, max: 0.95, step: 0.05, initial: 0.56, unit: "m" },
    ],
    domain: {
      uMin: 0,
      uMax: TAU,
      segments: 340,
      tubeRadius: 0.125,
      tubeRadialSegments: 14,
      closed: true,
    },
    equations: {
      x: "(R + r * cos(q * u + 0.35 * t)) * cos(p * u)",
      y: "r * sin(q * u + 0.35 * t)",
      z: "(R + r * cos(q * u + 0.35 * t)) * sin(p * u)",
      animateTime: true,
    },
    materialPreset: "glass",
    learningEncounter: {
      question:
        "If p = 2 and q = 4 (non-coprime, gcd = 2), what happens to the topological classification compared to (p = 3, q = 5)?",
      choices: [
        "It represents a 2-component torus link rather than a single prime knot",
        "It becomes an unknotted sphere",
        "Its arc length drops to zero",
      ],
      answerIndex: 0,
      explanation:
        "A (p, q) torus curve is a single knot iff gcd(p, q) = 1. When gcd(p, q) = d > 1, the torus orbit partitions into d linked components.",
      targetParamIds: ["p", "q"],
    },
    provenance: { mode: "offline-preset", isLiveAI: false },
  },
  {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    id: "standing-eigenmode",
    title: "Chladni Standing Eigenmode",
    prompt: "Standing wave membrane eigenmode superposition forming stationary nodal lines",
    classification: "Wave Mechanics",
    description:
      "Superposition of orthogonal rectangular cavity modes. Adjusting mode numbers m and n reshapes the stationary nodal curves across the vibrating plate.",
    interpretation:
      "Unlike traveling circular waves, standing eigenmodes separate space and time: nodal contours where A·sin(mx)cos(nz) + B·cos(nx)sin(mz) = 0 remain permanently motionless throughout the oscillation cycle.",
    assumptions: [
      "Degenerate square eigenmode basis without plate thickness or boundary clamping losses.",
    ],
    limitations: [
      "Idealized free-edge harmonic basis; real Chladni plates satisfy fourth-order biharmonic boundary conditions.",
    ],
    equationDisplay: "y(x,z,t) = (A·sin(mx)cos(nz) + B·cos(nx)sin(mz))·cos(ωt)",
    kind: "wave_superposition",
    parameters: [
      { id: "m", label: "Mode Index m", min: 1, max: 5, step: 1, initial: 2 },
      { id: "n", label: "Mode Index n", min: 1, max: 5, step: 1, initial: 3 },
      { id: "A", label: "Mode I Weight", min: 0, max: 0.5, step: 0.02, initial: 0.28 },
      { id: "B", label: "Mode II Weight", min: -0.5, max: 0.5, step: 0.02, initial: 0.22 },
      { id: "w", label: "Frequency ω", min: 0, max: 6.0, step: 0.2, initial: 2.2, unit: "rad/s" },
    ],
    domain: {
      xMin: -2.8,
      xMax: 2.8,
      zMin: -2.8,
      zMax: 2.8,
      segmentsX: 68,
      segmentsZ: 68,
    },
    equations: {
      waves: [
        {
          id: "mode-a",
          label: "Mode (m, n)",
          expr: "A * sin(m * x) * cos(n * z) * cos(w * t)",
        },
        {
          id: "mode-b",
          label: "Mode (n, m)",
          expr: "B * cos(n * x) * sin(m * z) * cos(w * t)",
        },
      ],
      animateTime: true,
    },
    materialPreset: "mercury",
    provenance: { mode: "offline-preset", isLiveAI: false },
  },
  {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    id: "klein-immersion",
    title: "Figure-8 Klein Immersion",
    prompt: "Figure-8 immersion of a non-orientable Klein bottle in three dimensions",
    classification: "Differential Geometry",
    description:
      "A closed non-orientable two-manifold immersed in R³ with a figure-eight cross-section sweeping along a circular spine.",
    interpretation:
      "Because a closed non-orientable surface cannot embed in R³ without self-intersection, the figure-8 immersion passes smoothly through itself along a closed circle while maintaining χ = 0 everywhere.",
    assumptions: [
      "Smooth parametric immersion over [0, 2π] × [0, 2π] with self-intersection allowed in R³.",
    ],
    limitations: [
      "Self-intersection is an artifact of 3D immersion; in R⁴ the Klein bottle embeds cleanly without crossing.",
    ],
    equationDisplay: "r(u,v) = ((R + s(cos(u/2)sin v − sin(u/2)sin 2v))cos u, ...)",
    kind: "parametric_surface",
    parameters: [
      { id: "R", label: "Spine Radius", min: 1.4, max: 3.0, step: 0.1, initial: 2.1, unit: "m" },
      { id: "s", label: "Cross-Section Scale", min: 0.4, max: 1.2, step: 0.05, initial: 0.85 },
      { id: "pinch", label: "Lobe Ratio", min: 0.5, max: 1.5, step: 0.05, initial: 1.0 },
    ],
    domain: {
      uMin: 0,
      uMax: TAU,
      vMin: 0,
      vMax: TAU,
      slices: 84,
      stacks: 44,
    },
    equations: {
      x: "0.75 * (R + s * (cos(u / 2) * sin(v) - pinch * sin(u / 2) * sin(2 * v))) * cos(u)",
      y: "0.75 * s * (sin(u / 2) * sin(v) + pinch * cos(u / 2) * sin(2 * v))",
      z: "0.75 * (R + s * (cos(u / 2) * sin(v) - pinch * sin(u / 2) * sin(2 * v))) * sin(u)",
      animateTime: false,
    },
    materialPreset: "glass",
    provenance: { mode: "offline-preset", isLiveAI: false },
  },
];

export function getPresetById(id: string): ManifestSpec | undefined {
  return FLAGSHIP_PRESETS.find((preset) => preset.id === id);
}
