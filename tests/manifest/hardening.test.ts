import { afterEach, describe, expect, it, vi } from "vitest";
import { FLAGSHIP_PRESETS, getPresetById } from "../../src/engine/manifest/math/presets";
import { validateManifestSpec, validateParameterValues } from "../../src/engine/manifest/math/validator";
import { buildManifestGeometry, GeometryEvaluationError } from "../../src/engine/manifest/math/geometryBuilder";
import { ManifestEchoBridge } from "../../src/engine/manifest/bridge/echoBridge";
import {
  checkServerProviderHealth,
  generateManifestFromPrompt,
} from "../../src/engine/manifest/translator/providerClient";
import type { ManifestSpec } from "../../src/engine/manifest/spec/manifestSpec";

/**
 * Build a spec whose initial parameter vector is safe but which can be driven
 * into a non-finite sample by a legal in-range parameter change.
 */
function singularSpec(): ManifestSpec {
  const base = structuredClone(getPresetById("hyperbolic-ripple-surface")!);
  if (base.kind !== "explicit_surface") throw new Error("unexpected preset kind");
  base.parameters = [
    ...base.parameters,
    { id: "c", label: "Singularity Offset", min: -3, max: 3, step: 0.1, initial: 3 },
  ];
  base.equations.y = "a * (x^2 - z^2) / (x - c)";
  return base;
}

function validPresetSpec(): ManifestSpec {
  return structuredClone(FLAGSHIP_PRESETS[0]);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Numerical hardening: explicit rejection over silent clamping", () => {
  it("validates parameter vectors against the compiled manifest and rejects non-finite output", () => {
    const candidate = singularSpec();
    const validated = validateManifestSpec(candidate);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const safe = candidate.parameters.map((p) => p.initial);
    expect(validateParameterValues(validated.spec, validated.compiled, safe)).toEqual([]);

    const cIndex = candidate.parameters.findIndex((p) => p.id === "c");
    const singular = safe.slice();
    singular[cIndex] = 0;
    const issues = validateParameterValues(validated.spec, validated.compiled, singular);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0].message.toLowerCase()).toContain("non-finite");
  });

  it("rejects out-of-range, non-finite, and wrong-length parameter vectors", () => {
    const candidate = getPresetById("wave-interference")!;
    const validated = validateManifestSpec(candidate);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const initial = candidate.parameters.map((p) => p.initial);

    const outOfRange = initial.slice();
    outOfRange[0] = candidate.parameters[0].max + 10;
    expect(validateParameterValues(validated.spec, validated.compiled, outOfRange).length).toBeGreaterThan(0);

    const nonFinite = initial.slice();
    nonFinite[0] = Number.POSITIVE_INFINITY;
    expect(validateParameterValues(validated.spec, validated.compiled, nonFinite).length).toBeGreaterThan(0);

    expect(validateParameterValues(validated.spec, validated.compiled, [1, 2]).length).toBeGreaterThan(0);
  });

  it("throws GeometryEvaluationError at runtime and preserves the last valid buffer", () => {
    const candidate = singularSpec();
    const validated = validateManifestSpec(candidate);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const initial = candidate.parameters.map((p) => p.initial);
    const built = buildManifestGeometry(validated.spec, validated.compiled, initial);
    const before = built.stats.readouts.find((r) => r.id === "surface-area")?.value;
    expect(Number(before)).toBeGreaterThan(0);

    const cIndex = candidate.parameters.findIndex((p) => p.id === "c");
    const singular = initial.slice();
    singular[cIndex] = 0;

    expect(() => built.update(0, singular)).toThrow(GeometryEvaluationError);

    // The previously committed geometry must remain evaluable and unchanged.
    const after = built.update(0, initial);
    expect(after.readouts.find((r) => r.id === "surface-area")?.value).toBe(before);
    expect(Number.isFinite(after.boundingRadius)).toBe(true);
    built.dispose();
  });

  it("labels the interference ratio as an RMS proxy rather than physical energy", () => {
    const preset = getPresetById("wave-interference")!;
    const validated = validateManifestSpec(preset);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const built = buildManifestGeometry(
      validated.spec,
      validated.compiled,
      preset.parameters.map((p) => p.initial),
    );
    const ratio = built.stats.readouts.find((r) => r.id === "interference-ratio");
    expect(ratio?.label).toMatch(/RMS/i);
    expect(ratio?.label).toMatch(/proxy/i);
    expect(ratio?.label).not.toMatch(/Energy Ratio/i);
    built.dispose();
  });

  it("reports Euler characteristic together with the actual boundary count", () => {
    const preset = getPresetById("mobius-topology")!;
    const validated = validateManifestSpec(preset);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const params = preset.parameters.map((p) => p.initial);
    const built = buildManifestGeometry(validated.spec, validated.compiled, params);

    const twistsIndex = preset.parameters.findIndex((p) => p.id === "twists");
    const odd = built.stats.readouts.find((r) => r.id === "euler-char")?.value;
    expect(odd).toContain("1 boundary");

    params[twistsIndex] = 2;
    const evenStats = built.update(0, params);
    const even = evenStats.readouts.find((r) => r.id === "euler-char")?.value;
    expect(even).toContain("2 boundary");
    built.dispose();
  });
});

describe("Provider client hardening: timeouts, cancellation, and structured errors", () => {
  it("returns a truthful mock health report that never claims live AI", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            provider: "mock",
            supported: true,
            mode: "mock",
            aiConfigured: false,
            liveAI: false,
            mockMode: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const health = await checkServerProviderHealth();
    expect(health.reachable).toBe(true);
    expect(health.mode).toBe("mock");
    expect(health.aiConfigured).toBe(false);
    expect(health.liveAI).toBe(false);
    expect(health.supported).toBe(true);
  });

  it("reports an unsupported provider as unsupported instead of healthy AI", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            provider: "openai-compatible",
            supported: false,
            mode: "unsupported",
            aiConfigured: false,
            liveAI: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const health = await checkServerProviderHealth();
    expect(health.supported).toBe(false);
    expect(health.liveAI).toBe(false);
    expect(health.mode).toBe("unsupported");
  });

  it("reports an HTTP health failure as a server error, not an unsupported provider", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 502 })));
    const health = await checkServerProviderHealth();
    expect(health.mode).toBe("error");
    expect(health.error).toBe("Health endpoint returned HTTP 502.");
    expect(health.liveAI).toBe(false);
  });

  it("rejects malformed provider JSON with a structured error code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("this is not json", { status: 200 })),
    );

    const result = await generateManifestFromPrompt("interference", "server-ai");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("invalid-response");
  });

  it("surfaces HTTP failures without pretending a manifest was produced", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: false, error: "upstream exploded" }), { status: 500 }),
      ),
    );

    const result = await generateManifestFromPrompt("interference", "server-ai");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("upstream exploded");
  });

  it("rejects a server response that fails client-side mathematical validation", async () => {
    const bad = structuredClone(validPresetSpec()) as unknown as Record<string, unknown>;
    bad.schemaVersion = "not-manifest";

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ok: true, spec: bad }), { status: 200 })),
    );

    const result = await generateManifestFromPrompt("interference", "server-ai");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("validation");
    expect(result.issues?.length).toBeGreaterThan(0);
  });

  it("accepts a valid server specification", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: true, spec: validPresetSpec(), note: "ok" }), { status: 200 }),
      ),
    );

    const result = await generateManifestFromPrompt("interference", "server-ai");
    expect(result.ok).toBe(true);
  });

  it("cancels immediately when the signal is already aborted", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const controller = new AbortController();
    controller.abort();

    const result = await generateManifestFromPrompt("interference", "server-ai", controller.signal);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("cancelled");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("cancels an in-flight request when the signal aborts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            );
          }),
      ),
    );

    const controller = new AbortController();
    const pending = generateManifestFromPrompt("interference", "server-ai", controller.signal);
    controller.abort();

    const result = await pending;
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("cancelled");
  });

  it("times out a stalled provider request with a timeout code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("Timed out", "TimeoutError")),
            );
          }),
      ),
    );

    const result = await generateManifestFromPrompt("interference", "server-ai", undefined, 10);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("timeout");
  });
});

describe("Server-side spec validation parity", () => {
  const loadServerValidator = async () => {
    // @ts-expect-error - plain ESM server module intentionally has no TS types
    const { validateSpec } = await import("../../server/spec-validator.mjs");
    return validateSpec as (raw: unknown) => { ok: boolean; issues: { path: string; message: string }[] };
  };

  it("accepts the same presets as the client and rejects invalid output", async () => {
    const validateSpec = await loadServerValidator();

    for (const preset of FLAGSHIP_PRESETS) {
      const result = validateSpec(structuredClone(preset)) as { ok: boolean };
      expect(result.ok, `server rejected preset ${preset.id}`).toBe(true);
    }

    const singular = structuredClone(getPresetById("hyperbolic-ripple-surface")!);
    if (singular.kind === "explicit_surface") singular.equations.y = "1 / (x - x)";
    const rejected = validateSpec(singular) as { ok: boolean; issues: { message: string }[] };
    expect(rejected.ok).toBe(false);
    expect(rejected.issues.length).toBeGreaterThan(0);
  });

  it("rejects every malformed generated specification shape", async () => {
    const validateSpec = await loadServerValidator();

    const malformed: { label: string; value: unknown }[] = [
      { label: "not an object", value: "spec" },
      { label: "array payload", value: [1, 2, 3] },
      { label: "empty object", value: {} },
      { label: "wrong schemaVersion", value: { ...validPresetSpec(), schemaVersion: "manifest.v2" } },
      { label: "missing schemaVersion", value: (() => { const s = structuredClone(validPresetSpec()); delete (s as { schemaVersion?: string }).schemaVersion; return s; })() },
      { label: "unknown kind", value: { ...validPresetSpec(), kind: "fractal_flame" } },
      { label: "missing equations", value: (() => { const s = structuredClone(validPresetSpec()); delete (s as { equations?: unknown }).equations; return s; })() },
      { label: "missing domain", value: (() => { const s = structuredClone(validPresetSpec()); delete (s as { domain?: unknown }).domain; return s; })() },
      { label: "no interpretation metadata", value: (() => { const s = structuredClone(validPresetSpec()); delete (s as { interpretation?: unknown }).interpretation; return s; })() },
    ];

    for (const { label, value } of malformed) {
      const result = validateSpec(value);
      expect(result.ok, `server accepted malformed spec: ${label}`).toBe(false);
    }
  });

  it("enforces expression security limits server-side (reserved identifiers and oversized sources)", async () => {
    const validateSpec = await loadServerValidator();

    const injection = structuredClone(validPresetSpec());
    if (injection.kind === "wave_superposition") {
      injection.equations.waves = [{ ...injection.equations.waves[0], expr: "constructor" }];
    }
    expect(validateSpec(injection).ok).toBe(false);

    const protoAccess = structuredClone(validPresetSpec());
    if (protoAccess.kind === "wave_superposition") {
      protoAccess.equations.waves = [{ ...protoAccess.equations.waves[0], expr: "__proto__" }];
    }
    expect(validateSpec(protoAccess).ok).toBe(false);

    const oversized = structuredClone(validPresetSpec());
    if (oversized.kind === "wave_superposition") {
      const filler = "x+".repeat(200);
      oversized.equations.waves = [{ ...oversized.equations.waves[0], expr: `${filler}x` }];
    }
    const oversizedResult = validateSpec(oversized);
    expect(oversizedResult.ok).toBe(false);
    expect(oversizedResult.issues.some((i) => /token|length|node/i.test(i.message))).toBe(true);
  });

  it("enforces geometry resolution budgets server-side", async () => {
    const validateSpec = await loadServerValidator();

    const hugeGrid = structuredClone(validPresetSpec());
    if (hugeGrid.kind === "wave_superposition") {
      hugeGrid.domain = { ...hugeGrid.domain, segmentsX: 400, segmentsZ: 400 };
    }
    expect(validateSpec(hugeGrid).ok).toBe(false);

    const tooManyWaves = structuredClone(validPresetSpec());
    if (tooManyWaves.kind === "wave_superposition") {
      const wave = tooManyWaves.equations.waves[0];
      tooManyWaves.equations.waves = Array.from({ length: 8 }, (_, i) => ({ ...wave, id: `w${i}` }));
    }
    expect(validateSpec(tooManyWaves).ok).toBe(false);
  });

  it("server-accepted specs round-trip through the independent client validator", async () => {
    const validateSpec = await loadServerValidator();

    for (const preset of FLAGSHIP_PRESETS) {
      const serverResult = validateSpec(structuredClone(preset)) as { ok: boolean; spec?: ManifestSpec };
      expect(serverResult.ok, preset.id).toBe(true);
      if (!serverResult.spec) continue;
      const clientResult = validateManifestSpec(serverResult.spec);
      expect(clientResult.ok, `client rejected server-accepted spec ${preset.id}`).toBe(true);
    }
  });
});

describe("ECHO bridge: parameter lifecycle exposes rejection details", () => {
  it("propagates validation issues and preserves the previous value on rejection", async () => {
    const preset = getPresetById("wave-interference")!;
    const validated = validateManifestSpec(preset);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const values = preset.parameters.map((p) => p.initial);
    const bridge = new ManifestEchoBridge({
      requestManifestation: async () => ({ ok: true, specId: preset.id }),
      getGenerationStatus: () => ({
        phase: "interactive",
        emergeProgress: 1,
        materialProgress: 1,
        activeId: preset.id,
        error: null,
        provenance: preset.provenance,
      }),
      getActiveSpecification: () => preset,
      getParameterValues: () => values,
      setParameterValue: (id, raw) => {
        const idx = preset.parameters.findIndex((p) => p.id === id);
        if (idx < 0) return { success: false, error: "unknown parameter" };
        const next = values.slice();
        next[idx] = raw;
        const issues = validateParameterValues(validated.spec, validated.compiled, next);
        if (issues.length > 0) return { success: false, error: "rejected", issues };
        values[idx] = raw;
        return { success: true, id, value: values[idx], readouts: [] };
      },
      getComputedStats: () => null,
      cancelOrClear: () => ({ ok: true, phase: "idle" }),
    });

    const rejected = (await bridge.invoke("set_parameter", {
      id: preset.parameters[0].id,
      value: preset.parameters[0].max + 1,
    })) as { success: boolean; issues?: { message: string }[] };

    expect(rejected.success).toBe(false);
    expect(rejected.issues?.length).toBeGreaterThan(0);
    expect(values[0]).toBe(preset.parameters[0].initial);

    const accepted = (await bridge.invoke("set_parameter", {
      id: preset.parameters[0].id,
      value: preset.parameters[0].min,
    })) as { success: boolean; value: number };
    expect(accepted.success).toBe(true);
    expect(accepted.value).toBe(preset.parameters[0].min);
  });

  it("rejects non-finite values at the capability boundary", async () => {
    const preset = FLAGSHIP_PRESETS[0];
    const bridge = new ManifestEchoBridge({
      requestManifestation: async () => ({ ok: true }),
      getGenerationStatus: () => ({
        phase: "idle",
        emergeProgress: 0,
        materialProgress: 0,
        activeId: null,
        error: null,
        provenance: null,
      }),
      getActiveSpecification: () => preset,
      getParameterValues: () => preset.parameters.map((p) => p.initial),
      setParameterValue: () => ({ success: true }),
      getComputedStats: () => null,
      cancelOrClear: () => ({ ok: true, phase: "idle" }),
    });

    const res = (await bridge.invoke("set_parameter", {
      id: "phase",
      value: Number.NaN,
    })) as { success: boolean; error?: string };
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/finite/i);
  });
});
