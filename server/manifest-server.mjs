#!/usr/bin/env node
/**
 * MANIFEST — Separate Configurable Server-Side Provider.
 *
 * Security & credential isolation:
 * - Binds to 127.0.0.1:8088 by default. Set the host only for a private runtime ingress.
 * - Completely separate from ECHO (`references/echo-voice-lab/server.py` on 8000).
 * - Never reuses production ECHO credentials (`GEMINI_API_KEY`).
 * - Supported providers are exactly `mock` and `gemini`. The former
 *   `openai-compatible` advertisement was removed because it was never
 *   implemented; health now reports the real matrix.
 * - Defaults to `MANIFEST_PROVIDER=mock`, tagging provenance explicitly with
 *   `mode: "mock-provider"` and `isLiveAI: false` so mock generation is NEVER
 *   represented as live AI generation.
 * - Gemini uses `MANIFEST_GEMINI_API_KEY` only. No provider is called without
 *   an explicit key and owner authorization.
 * - Every generated specification is validated server-side before returning.
 */

import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";
import { validateSpec } from "./spec-validator.mjs";
import { createRequestGovernor, readLimit } from "./request-governor.mjs";

const PORT = Number(process.env.MANIFEST_SERVER_PORT || 8088);
const HOST = process.env.MANIFEST_SERVER_HOST || "127.0.0.1";
const PROVIDER = (process.env.MANIFEST_PROVIDER || "mock").toLowerCase();
const SUPPORTED_PROVIDERS = new Set(["mock", "gemini"]);
const requestGovernor = createRequestGovernor({
  peerLimit: readLimit(process.env, "MANIFEST_PEER_REQUESTS_PER_MINUTE", 20, { max: 10_000 }),
  maxPeers: readLimit(process.env, "MANIFEST_MAX_RATE_PEERS", 2_048, { max: 100_000 }),
  globalPerMinute: readLimit(process.env, "MANIFEST_GLOBAL_GENERATIONS_PER_MINUTE", 60, { min: 0, max: 100_000 }),
  globalPerDay: readLimit(process.env, "MANIFEST_GLOBAL_GENERATIONS_PER_DAY", 1_000, { min: 0, max: 1_000_000 }),
  maxConcurrent: readLimit(process.env, "MANIFEST_MAX_CONCURRENT_GENERATIONS", 4, { max: 1_000 }),
});
const REQUIRE_INGRESS_TOKEN = process.env.MIRROR_REQUIRE_INGRESS_TOKEN === "true";

const AI_TIMEOUT_MS = Math.min(
  60_000,
  Math.max(1_000, Number(process.env.MANIFEST_AI_TIMEOUT_MS || 15_000)),
);

// Gemini's structured output is deliberately a superset of manifest.v1's
// discriminated variants. The authoritative variant/field checks remain in
// validateSpec; provenance is supplied by the server, not the model.
const GEMINI_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    schemaVersion: { type: "STRING", enum: ["manifest.v1"] },
    id: { type: "STRING" }, title: { type: "STRING" }, prompt: { type: "STRING" },
    classification: { type: "STRING", enum: ["Mathematics", "Wave Mechanics", "Differential Geometry", "Theoretical Model"] },
    description: { type: "STRING" }, interpretation: { type: "STRING" },
    assumptions: { type: "ARRAY", items: { type: "STRING" } },
    limitations: { type: "ARRAY", items: { type: "STRING" } }, equationDisplay: { type: "STRING" },
    kind: { type: "STRING", enum: ["wave_superposition", "explicit_surface", "parametric_curve", "parametric_surface"] },
    parameters: { type: "ARRAY", items: { type: "OBJECT", properties: {
      id: { type: "STRING" }, label: { type: "STRING" }, min: { type: "NUMBER" }, max: { type: "NUMBER" },
      step: { type: "NUMBER" }, initial: { type: "NUMBER" }, unit: { type: "STRING" },
    }, required: ["id", "label", "min", "max", "step", "initial"] } },
    materialPreset: { type: "STRING", enum: ["mercury", "obsidian", "glass", "anomaly-wire"] },
    domain: { anyOf: [
      { type: "OBJECT", properties: {
        xMin: { type: "NUMBER" }, xMax: { type: "NUMBER" }, zMin: { type: "NUMBER" }, zMax: { type: "NUMBER" },
        segmentsX: { type: "INTEGER" }, segmentsZ: { type: "INTEGER" },
      }, required: ["xMin", "xMax", "zMin", "zMax", "segmentsX", "segmentsZ"] },
      { type: "OBJECT", properties: {
        uMin: { type: "NUMBER" }, uMax: { type: "NUMBER" }, segments: { type: "INTEGER" },
        tubeRadius: { type: "NUMBER" }, tubeRadialSegments: { type: "INTEGER" }, closed: { type: "BOOLEAN" },
      }, required: ["uMin", "uMax", "segments", "tubeRadius", "tubeRadialSegments", "closed"] },
      { type: "OBJECT", properties: {
        uMin: { type: "NUMBER" }, uMax: { type: "NUMBER" }, vMin: { type: "NUMBER" }, vMax: { type: "NUMBER" },
        slices: { type: "INTEGER" }, stacks: { type: "INTEGER" },
      }, required: ["uMin", "uMax", "vMin", "vMax", "slices", "stacks"] },
    ] },
    equations: { anyOf: [
      { type: "OBJECT", properties: {
        animateTime: { type: "BOOLEAN" },
        waves: { type: "ARRAY", items: { type: "OBJECT", properties: {
          id: { type: "STRING" }, label: { type: "STRING" }, expr: { type: "STRING" },
          source: { type: "OBJECT", properties: { xExpr: { type: "STRING" }, zExpr: { type: "STRING" } }, required: ["xExpr", "zExpr"] },
        }, required: ["id", "label", "expr"] } },
      }, required: ["animateTime", "waves"] },
      { type: "OBJECT", properties: { animateTime: { type: "BOOLEAN" }, y: { type: "STRING" } }, required: ["animateTime", "y"] },
      { type: "OBJECT", properties: {
        animateTime: { type: "BOOLEAN" }, x: { type: "STRING" }, y: { type: "STRING" }, z: { type: "STRING" },
      }, required: ["animateTime", "x", "y", "z"] },
    ] },
  },
  required: ["schemaVersion", "id", "title", "prompt", "classification", "description", "interpretation", "assumptions", "limitations", "equationDisplay", "kind", "parameters", "materialPreset", "domain", "equations"],
};

function validationFeedback(issues) {
  return issues.slice(0, 12).map(({ path, message }) => `${path}: ${message}`).join("\n");
}

const DOMAIN_CONTRACT = {
  wave_superposition: "domain requires finite numeric xMin, xMax, zMin, zMax and integer segmentsX, segmentsZ.",
  explicit_surface: "domain requires finite numeric xMin, xMax, zMin, zMax and integer segmentsX, segmentsZ.",
  parametric_curve: "domain requires finite numeric uMin, uMax, tubeRadius, integer segments, tubeRadialSegments and boolean closed.",
  parametric_surface: "domain requires finite numeric uMin, uMax, vMin, vMax and integer slices, stacks.",
};

const TAU = Number((Math.PI * 2).toFixed(7));

function hasIngressAccess(req) {
  if (!REQUIRE_INGRESS_TOKEN) return true;
  const expected = process.env.MANIFEST_BACKEND_INGRESS_TOKEN || "";
  const supplied = req.headers?.["x-mirror-backend-token"] || "";
  if (!expected || typeof supplied !== "string") return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(supplied);
  return left.length === right.length && timingSafeEqual(left, right);
}

function sendJson(res, status, payload) {
  if (res.destroyed) return;
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 16_384) {
  if (req.body !== undefined) {
    const raw = Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body));
    if (raw.length > maxBytes) return Promise.reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
    return Promise.resolve(JSON.parse(raw.toString("utf8") || "{}"));
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function buildMockResponse(prompt) {
  const lower = prompt.toLowerCase();

  if (lower.includes("interference") || (lower.includes("two") && lower.includes("wave"))) {
    return {
      ok: true,
      note: "Mock server provider synthesized two-wave interference (NOT live AI).",
      spec: {
        schemaVersion: "manifest.v1",
        id: "mock-wave-interference",
        title: "Dual-Source Wave Interference",
        prompt,
        classification: "Wave Mechanics",
        description: "Mock-synthesized coherent wave superposition over a bounded planar domain.",
        interpretation:
          "Phase offset φ shifts nodal hyperbolas directly; φ = π produces exact destructive cancellation along x = 0 when A₁ = A₂.",
        assumptions: ["Linear wave superposition with uniform radial decay."],
        limitations: ["Synthesized by deterministic mock provider (not live AI)."],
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
        domain: { xMin: -3.2, xMax: 3.2, zMin: -3.2, zMax: 3.2, segmentsX: 72, segmentsZ: 72 },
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
        provenance: {
          mode: "mock-provider",
          provider: "manifest-mock-server",
          model: "deterministic-mock-v1",
          isLiveAI: false,
        },
      },
    };
  }

  if (lower.includes("mobius") || lower.includes("möbius")) {
    return {
      ok: true,
      note: "Mock server provider synthesized Möbius manifold (NOT live AI).",
      spec: {
        schemaVersion: "manifest.v1",
        id: "mock-mobius-manifold",
        title: "Configurable Möbius Manifold",
        prompt,
        classification: "Differential Geometry",
        description: "Mock-synthesized parametric Möbius strip.",
        interpretation: "Odd half-twist counts yield a non-orientable single-sided surface.",
        assumptions: ["Zero-thickness parametric embedding over [0, 2π] × [−1, 1]."],
        limitations: ["Synthesized by deterministic mock provider (not live AI)."],
        equationDisplay: "r(u,v) = ((R + vw·cos(nu/2))cos u, vw·sin(nu/2), (R + vw·cos(nu/2))sin u)",
        kind: "parametric_surface",
        parameters: [
          { id: "R", label: "Major Radius", min: 1.0, max: 2.5, step: 0.05, initial: 1.75, unit: "m" },
          { id: "w", label: "Strip Half-Width", min: 0.2, max: 0.95, step: 0.05, initial: 0.6, unit: "m" },
          { id: "twists", label: "Half-Twists n", min: 0, max: 5, step: 1, initial: 1 },
        ],
        domain: { uMin: 0, uMax: TAU, vMin: -1, vMax: 1, slices: 96, stacks: 22 },
        equations: {
          x: "(R + v * w * cos(twists * u / 2)) * cos(u)",
          y: "v * w * sin(twists * u / 2)",
          z: "(R + v * w * cos(twists * u / 2)) * sin(u)",
          animateTime: false,
        },
        materialPreset: "mercury",
        provenance: {
          mode: "mock-provider",
          provider: "manifest-mock-server",
          model: "deterministic-mock-v1",
          isLiveAI: false,
        },
      },
    };
  }

  return {
    ok: true,
    note: "Mock server provider synthesized harmonic surface (NOT live AI).",
    spec: {
      schemaVersion: "manifest.v1",
      id: "mock-harmonic-surface",
      title: "Harmonic Wave Packet Surface",
      prompt,
      classification: "Mathematics",
      description: "Mock-synthesized explicit scalar surface y = A·cos(kr − ωt)·e^(−d·r²).",
      interpretation: "Demonstrates radial wave dispersion modulated by a Gaussian envelope.",
      assumptions: ["Smooth bounded scalar field over [−2.8, 2.8]²."],
      limitations: ["Synthesized by deterministic mock provider (not live AI)."],
      equationDisplay: "y(x,z,t) = A·cos(k·r − 2.2t)·e^(−d·r²)",
      kind: "explicit_surface",
      parameters: [
        { id: "A", label: "Peak Amplitude", min: 0.1, max: 1.4, step: 0.05, initial: 0.72, unit: "m" },
        { id: "k", label: "Spatial Frequency", min: 1.5, max: 12.0, step: 0.25, initial: 5.25, unit: "rad/m" },
        { id: "d", label: "Gaussian Decay", min: 0.05, max: 0.8, step: 0.02, initial: 0.24 },
      ],
      domain: { xMin: -2.8, xMax: 2.8, zMin: -2.8, zMax: 2.8, segmentsX: 68, segmentsZ: 68 },
      equations: {
        y: "A * cos(k * r - 2.2 * t) * exp(-d * r^2)",
        animateTime: true,
      },
      materialPreset: "obsidian",
      provenance: {
        mode: "mock-provider",
        provider: "manifest-mock-server",
        model: "deterministic-mock-v1",
        isLiveAI: false,
      },
    },
  };
}

function providerHealth() {
  const supported = SUPPORTED_PROVIDERS.has(PROVIDER);
  const geminiConfigured = Boolean(process.env.MANIFEST_GEMINI_API_KEY);
  const aiConfigured = supported && PROVIDER === "gemini" && geminiConfigured;
  const liveAI = aiConfigured;
  const mode = !supported
    ? "unsupported"
    : PROVIDER === "mock"
      ? "mock"
      : liveAI
        ? "live-ai"
        : "ai-unconfigured";
  return {
    ok: true,
    provider: PROVIDER,
    supported,
    mode,
    aiConfigured,
    liveAI,
    mockMode: PROVIDER === "mock",
    supportedProviders: [...SUPPORTED_PROVIDERS],
    ...(supported && PROVIDER === "gemini" && !geminiConfigured
      ? { validation: "Set MANIFEST_GEMINI_API_KEY to enable live Gemini generation." }
      : {}),
    ...(!supported ? { error: `Unsupported MANIFEST_PROVIDER "${PROVIDER}".` } : {}),
  };
}

/**
 * Validate a provider result before it can leave the server. The mock path is
 * validated too so the mock can never drift from the real schema contract.
 */
function gateProviderResult(result) {
  if (!result.body?.spec) {
    return {
      status: 502,
      body: { ok: false, error: "Provider returned no specification.", code: "invalid-response" },
    };
  }
  const validation = validateSpec(result.body.spec);
  if (!validation.ok) {
    return {
      status: 502,
      body: {
        ok: false,
        error: "Provider returned a specification that failed server-side mathematical validation.",
        code: "validation",
        issues: validation.issues.slice(0, 12),
      },
    };
  }
  return { status: result.status ?? 200, body: { ...result.body, spec: validation.spec } };
}

async function callLiveGeminiProvider(prompt, signal) {
  const apiKey = process.env.MANIFEST_GEMINI_API_KEY;
  if (!apiKey) {
    return {
      status: 503,
      body: {
        ok: false,
        code: "unconfigured",
        error: "MANIFEST_PROVIDER=gemini requires MANIFEST_GEMINI_API_KEY (separate from ECHO credentials).",
      },
    };
  }
  const model = process.env.MANIFEST_GEMINI_MODEL || "gemini-3.5-flash-lite";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const systemInstruction = [
    "Return one JSON object matching the supplied manifest.v1 response schema.",
    "CRITICAL EQUATION CONTRACT: every equations string is a scalar expression only, never an equation or assignment.",
    "Do not include a dependent-variable prefix, equals sign, units, LaTeX, or explanatory text in equations values.",
    "For example equations.y must be `A * cos(k * r - w * t)`, not `y = A * cos(k * r - w * t)`.",
    "Use only numeric literals, parameter identifiers, the kind's domain variables, + - * / % ^, parentheses, commas, and supported lowercase functions/constants.",
    "Supported functions: sin cos tan asin acos atan sinh cosh tanh sqrt cbrt abs sign exp log log10 floor ceil round fract atan2 min max pow hypot mod clamp mix smoothstep. Constants: pi tau e phi.",
    "No comparisons, assignments, semicolons, property access, indexing, implicit multiplication, or JavaScript/GLSL.",
    "Use the variables permitted by kind: wave_superposition and explicit_surface: x,z,r,theta,t; parametric_curve: u,t; parametric_surface: u,v,t. Parameter identifiers may also be used.",
    "Match domain to kind: " + Object.entries(DOMAIN_CONTRACT).map(([kind, contract]) => `${kind}: ${contract}`).join(" "),
    "equations.animateTime must be boolean; wave_superposition requires waves, explicit_surface requires y, and parametric_curve and parametric_surface require x, y and z.",
    "Keep expressions bounded and ensure the complete construction is finite, non-degenerate, and valid over its declared domain and parameter ranges.",
  ].join(" ");

  // Both provider calls share one total deadline and one admitted generation.
  const deadline = Date.now() + AI_TIMEOUT_MS;
  let feedback;
  let previousCandidate;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted) return { status: 499, body: { ok: false, code: "cancelled", error: "Request cancelled." } };
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) return { status: 504, body: { ok: false, code: "timeout", error: `Upstream Gemini request exceeded ${AI_TIMEOUT_MS}ms.` } };
    const timeout = AbortSignal.timeout(remainingMs);
    let json;
    try {
      const contents = [{ role: "user", parts: [{ text: prompt }] }];
      if (attempt > 0) contents.push(
        { role: "model", parts: [{ text: previousCandidate }] },
        { role: "user", parts: [{ text: `Correct the previous specification using this validation feedback. Return a complete corrected JSON object.\n${feedback}` }] },
      );
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: { responseMimeType: "application/json", responseSchema: GEMINI_RESPONSE_SCHEMA, temperature: 0.1 },
        }),
        signal: AbortSignal.any([signal, timeout]),
      });
      if (!response.ok) {
        return { status: 502, body: { ok: false, code: "upstream-error", error: `Upstream Gemini error (${response.status}).` } };
      }
      json = await response.json();
    } catch (error) {
      if (signal.aborted) return { status: 499, body: { ok: false, code: "cancelled", error: "Request cancelled." } };
      if (timeout.aborted) return { status: 504, body: { ok: false, code: "timeout", error: `Upstream Gemini request exceeded ${AI_TIMEOUT_MS}ms.` } };
      if (error instanceof SyntaxError) return { status: 502, body: { ok: false, code: "invalid-response", error: "Upstream Gemini returned malformed JSON." } };
      return { status: 502, body: { ok: false, code: "upstream-unreachable", error: "Upstream Gemini request failed." } };
    }

    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== "string" || text.trim().length === 0) {
      return { status: 502, body: { ok: false, code: "invalid-response", error: "Upstream Gemini returned empty content." } };
    }
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { return { status: 502, body: { ok: false, code: "invalid-response", error: "Upstream Gemini content was not valid JSON." } }; }
    const candidate = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? { ...parsed, provenance: { mode: "ai-provider", provider: "gemini-server", model, isLiveAI: true } }
      : parsed;
    const validation = validateSpec(candidate);
    if (!validation.ok) {
      if (attempt === 0 && !signal.aborted && Date.now() < deadline) {
        feedback = validationFeedback(validation.issues);
        if (validation.issues.some(issue => issue.path === "domain") && DOMAIN_CONTRACT[parsed?.kind]) {
          feedback += `\n${DOMAIN_CONTRACT[parsed.kind]}`;
        }
        previousCandidate = text;
        continue;
      }
      return { status: 502, body: {
        ok: false,
        error: "Provider returned a specification that failed server-side mathematical validation after one correction attempt.",
        code: "validation",
        issues: validation.issues.slice(0, 12),
      } };
    }
    const spec = validation.spec;
    return { status: 200, body: { ok: true, spec, note: `Synthesized via live Gemini model (${model}).` } };
  }
  return { status: 502, body: { ok: false, code: "validation", error: "Gemini did not return a validated construction." } };
}

export async function handleManifestRequest(req, res, { externalAdmission, peer: trustedPeer } = {}) {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);

  if (REQUIRE_INGRESS_TOKEN && !hasIngressAccess(req)) {
    return sendJson(res, 403, { ok: false, code: "forbidden" });
  }

  if (req.method === "GET" && url.pathname === "/api/manifest/health") {
    return sendJson(res, 200, providerHealth());
  }

  if (req.method === "POST" && url.pathname === "/api/manifest/generate") {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      return sendJson(res, error?.statusCode || 400, {
        ok: false,
        code: "bad-request",
        error: error instanceof Error ? error.message : "Invalid request body.",
      });
    }
    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt || prompt.length > 400) {
      return sendJson(res, 400, {
        ok: false,
        code: "bad-request",
        error: "prompt must be a non-empty string <= 400 chars.",
      });
    }

    if (!SUPPORTED_PROVIDERS.has(PROVIDER)) {
      return sendJson(res, 501, {
        ok: false,
        code: "unsupported-provider",
        error: `Unsupported MANIFEST_PROVIDER "${PROVIDER}". Use "mock" or "gemini".`,
      });
    }

    const peer = trustedPeer || req.socket?.remoteAddress || "127.0.0.1";
    const admission = externalAdmission ? await externalAdmission(peer) : requestGovernor.admit(peer);
    if (!admission.ok) {
      const capacity = admission.code === "peer-capacity" || admission.status === 503;
      return sendJson(res, admission.status || (capacity ? 503 : 429), {
        ok: false,
        code: admission.code,
        error: capacity ? "Request capacity is temporarily full." : "Generation budget exceeded.",
      });
    }
    const release = requestGovernor.acquire();
    if (!release) {
      await admission.release?.();
      return sendJson(res, 503, { ok: false, code: "busy", error: "Generation capacity is temporarily full." });
    }

    try {
      if (PROVIDER === "mock") {
        const result = gateProviderResult({ status: 200, body: buildMockResponse(prompt) });
        return sendJson(res, result.status, result.body);
      }
      const controller = new AbortController();
      const onClose = () => controller.abort();
      res.once("close", onClose);
      if (res.destroyed) onClose();
      try {
        const result = await callLiveGeminiProvider(prompt, controller.signal);
        if (!result.body.ok) return sendJson(res, result.status, result.body);
        const gated = gateProviderResult(result);
        return sendJson(res, gated.status, gated.body);
      } finally {
        res.off("close", onClose);
      }
    } catch {
      return sendJson(res, 502, { ok: false, code: "provider-failure", error: "The provider failed to return a validated construction." });
    } finally {
      release();
      await admission.release?.();
    }
  }

  sendJson(res, 404, { ok: false, error: "Not found" });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  http.createServer(handleManifestRequest).listen(PORT, HOST, () => {
    console.log(`[MANIFEST Server] Listening on http://${HOST}:${PORT} (provider=${PROVIDER})`);
  });
}
