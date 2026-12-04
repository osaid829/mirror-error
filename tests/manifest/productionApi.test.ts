import { Readable } from "node:stream";
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { generateManifestFromPrompt } from "../../src/engine/manifest/translator/providerClient";
import { validateManifestSpec } from "../../src/engine/manifest/math/validator";
import { FLAGSHIP_PRESETS } from "../../src/engine/manifest/math/presets";

function request(method: string, url: string, body = "", headers: Record<string, string> = {}) {
  return Object.assign(Readable.from([Buffer.from(body)]), { method, url, headers, socket: { remoteAddress: "test" } });
}

function response() {
  const res = Object.assign(new EventEmitter(), { destroyed: false, writeHead: vi.fn(), end: vi.fn() });
  return { res, status: () => res.writeHead.mock.calls[0]?.[0], json: () => JSON.parse(res.end.mock.calls[0][0]) };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("MANIFEST production HTTP handlers", () => {
  it("reports mock provenance and returns server-validated geometry through the API", async () => {
    vi.stubEnv("MANIFEST_PROVIDER", "mock");
    const { handleManifestRequest } = await import("../../server/manifest-server.mjs");
    const health = response();
    await handleManifestRequest(request("GET", "/api/manifest/health"), health.res);
    expect(health.status()).toBe(200);
    expect(health.json()).toMatchObject({ mode: "mock", liveAI: false });

    const result = response();
    await handleManifestRequest(request("POST", "/api/manifest/generate",
      JSON.stringify({ prompt: "Wave interference" })), result.res);
    expect(result.status()).toBe(200);
    expect(result.json()).toMatchObject({ ok: true, note: expect.any(String) });
    expect(result.json().spec.provenance).toMatchObject({ mode: "mock-provider", isLiveAI: false });
    expect(validateManifestSpec(result.json().spec).ok).toBe(true);

    const invalid = response();
    await handleManifestRequest(request("POST", "/api/manifest/generate", "null"), invalid.res);
    expect(invalid.status()).toBe(400);
    expect(invalid.json().code).toBe("bad-request");
  });

  it("rejects an unconfigured live provider even when an ECHO credential is present", async () => {
    vi.stubEnv("MANIFEST_PROVIDER", "gemini");
    vi.stubEnv("MANIFEST_GEMINI_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "unused-test-credential");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { handleManifestRequest } = await import("../../server/manifest-server.mjs");
    const result = response();
    await handleManifestRequest(request("POST", "/api/manifest/generate",
      JSON.stringify({ prompt: "Wave interference" })), result.res);
    expect(result.status()).toBe(503);
    expect(result.json().code).toBe("unconfigured");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("requires the configured ingress token when backend protection is enabled", async () => {
    vi.stubEnv("MANIFEST_PROVIDER", "mock");
    vi.stubEnv("MIRROR_REQUIRE_INGRESS_TOKEN", "true");
    vi.stubEnv("MANIFEST_BACKEND_INGRESS_TOKEN", "test-only-ingress-token-long-enough-32");
    const { handleManifestRequest } = await import("../../server/manifest-server.mjs");
    const denied = response();
    await handleManifestRequest(request("GET", "/api/manifest/health"), denied.res);
    expect(denied.status()).toBe(403);
    expect(denied.json().code).toBe("forbidden");

    const allowed = response();
    await handleManifestRequest(request("GET", "/api/manifest/health", "", {
      "x-mirror-backend-token": "test-only-ingress-token-long-enough-32",
    }), allowed.res);
    expect(allowed.status()).toBe(200);
  });

  it("preserves the client envelope for both mock and upstream Gemini specifications", async () => {
    const createFetch = (handler: (req: ReturnType<typeof request>, res: ReturnType<typeof response>["res"]) => Promise<void>) => async (path: string, config: RequestInit) => {
      const output = response();
      await handler(request(config.method ?? "GET", path, String(config.body ?? "")), output.res);
      return Response.json(output.json(), { status: output.status() });
    };
    vi.stubEnv("MANIFEST_PROVIDER", "mock");
    const mock = await import("../../server/manifest-server.mjs");
    vi.stubGlobal("fetch", createFetch(mock.handleManifestRequest));
    const deterministic = await generateManifestFromPrompt("Wave interference", "server-ai");
    expect(deterministic).toMatchObject({ ok: true, spec: { provenance: { mode: "mock-provider", isLiveAI: false } } });
    if (!deterministic.ok) throw new Error(deterministic.error);

    vi.stubEnv("MANIFEST_PROVIDER", "gemini");
    vi.stubEnv("MANIFEST_GEMINI_API_KEY", "unused-test-credential");
    vi.resetModules();
    const gemini = await import("../../server/manifest-server.mjs");
    const local = createFetch(gemini.handleManifestRequest);
    vi.stubGlobal("fetch", (path: string, config: RequestInit) => path.startsWith("/api/") ? local(path, config) :
      Promise.resolve(Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify(deterministic.spec) }] } }],
      })));
    const generated = await generateManifestFromPrompt("Wave interference", "server-ai");
    expect(generated).toMatchObject({ ok: true, spec: { provenance: { mode: "ai-provider", isLiveAI: true } } });
  });

  it("adds authoritative provenance before validation and retries a malformed surface domain with actionable feedback", async () => {
    vi.stubEnv("MANIFEST_PROVIDER", "gemini");
    vi.stubEnv("MANIFEST_GEMINI_API_KEY", "test-only-credential");
    const { handleManifestRequest } = await import("../../server/manifest-server.mjs");
    const valid = structuredClone(FLAGSHIP_PRESETS.find(spec => spec.kind === "wave_superposition")!);
    const modelOutput = JSON.parse(JSON.stringify(valid));
    delete modelOutput.provenance;
    delete modelOutput.domain.segmentsX;
    modelOutput.domain.segmentsZ = "64";
    const fetch = vi.fn(async (_url: string, options: RequestInit) => {
      const body = JSON.parse(String(options.body));
      const schema = body.generationConfig.responseSchema;
      expect(schema.properties.provenance).toBeUndefined();
      expect(schema.properties.domain.anyOf[0].required).toEqual(["xMin", "xMax", "zMin", "zMax", "segmentsX", "segmentsZ"]);
      expect(schema.properties.domain.anyOf[0].properties.segmentsX.type).toBe("INTEGER");
      if (fetch.mock.calls.length === 1) return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(modelOutput) }] } }] });
      expect(body.contents[2].parts[0].text).toContain("integer segmentsX, segmentsZ");
      expect(body.contents[2].parts[0].text).not.toContain("provenance");
      const corrected = { ...valid, provenance: { mode: "offline-preset", isLiveAI: false } };
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(corrected) }] } }] });
    });
    vi.stubGlobal("fetch", fetch);
    const result = response();
    await handleManifestRequest(request("POST", "/api/manifest/generate", JSON.stringify({ prompt: "Wave" })), result.res);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.status()).toBe(200);
    expect(result.json().spec.provenance).toMatchObject({ mode: "ai-provider", provider: "gemini-server", isLiveAI: true });
    expect(validateManifestSpec(result.json().spec).ok).toBe(true);
  });

  it("accepts valid model output without provenance on the first attempt", async () => {
    vi.stubEnv("MANIFEST_PROVIDER", "gemini");
    vi.stubEnv("MANIFEST_GEMINI_API_KEY", "test-only-credential");
    const { handleManifestRequest } = await import("../../server/manifest-server.mjs");
    const candidate = JSON.parse(JSON.stringify(FLAGSHIP_PRESETS[0]));
    delete candidate.provenance;
    const fetch = vi.fn(async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(candidate) }] } }] }));
    vi.stubGlobal("fetch", fetch);
    const result = response();
    await handleManifestRequest(request("POST", "/api/manifest/generate", JSON.stringify({ prompt: "Wave" })), result.res);
    expect(result.status()).toBe(200);
    expect(fetch).toHaveBeenCalledOnce();
    expect(result.json().spec.provenance).toMatchObject({ mode: "ai-provider", isLiveAI: true });
  });

  it("uses validation feedback once and returns server-validated Gemini output for all four mathematical families", async () => {
    vi.stubEnv("MANIFEST_PROVIDER", "gemini");
    vi.stubEnv("MANIFEST_GEMINI_API_KEY", "test-only-credential");
    const { handleManifestRequest } = await import("../../server/manifest-server.mjs");
    const families = ["wave_superposition", "explicit_surface", "parametric_curve", "parametric_surface"];
    let familyIndex = 0;
    let callsForFamily = 0;
    const fetch = vi.fn(async (_url: string, options?: RequestInit) => {
      const body = JSON.parse(String(options?.body ?? "{}"));
      expect(body.generationConfig.responseMimeType).toBe("application/json");
      expect(body.generationConfig.responseSchema).toBeDefined();
      const candidate = structuredClone(FLAGSHIP_PRESETS.find((spec) => spec.kind === families[familyIndex])!);
      if (callsForFamily++ === 0) {
        if (candidate.kind === "explicit_surface") candidate.equations.y = `y = ${candidate.equations.y}`;
        else if (candidate.kind === "wave_superposition") candidate.equations.waves[0].expr = `y = ${candidate.equations.waves[0].expr}`;
        else if (candidate.kind === "parametric_curve" || candidate.kind === "parametric_surface") candidate.equations.x = `x = ${candidate.equations.x}`;
      } else {
        expect(body.contents).toHaveLength(3);
        expect(body.contents[1].role).toBe("model");
        expect(JSON.parse(body.contents[1].parts[0].text).kind).toBe(families[familyIndex]);
        expect(body.contents[2].parts[0].text).toContain("Disallowed character");
        familyIndex++;
        callsForFamily = 0;
      }
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(candidate) }] } }] });
    });
    vi.stubGlobal("fetch", fetch);

    for (const kind of families) {
      // Ensure the candidate source advances only after the corrected response.
      const result = response();
      await handleManifestRequest(request("POST", "/api/manifest/generate", JSON.stringify({ prompt: `Generate ${kind}` })), result.res);
      expect(result.status()).toBe(200);
      expect(result.json()).toMatchObject({ ok: true, spec: { kind, provenance: { mode: "ai-provider", isLiveAI: true } } });
      expect(validateManifestSpec(result.json().spec).ok).toBe(true);
    }
    expect(fetch).toHaveBeenCalledTimes(8);
    for (const [, options] of fetch.mock.calls) expect((options as RequestInit).signal?.aborted).toBe(false);
  });

  it("aborts the upstream fetch when the client disconnects", async () => {
    vi.stubEnv("MANIFEST_PROVIDER", "gemini");
    vi.stubEnv("MANIFEST_GEMINI_API_KEY", "unused-test-credential");
    let start!: () => void;
    const started = new Promise<void>(resolve => { start = resolve; });
    const fetch = vi.fn((_url, config) => new Promise((_, reject) => {
      config.signal.addEventListener("abort", () => reject(config.signal.reason), { once: true });
      start();
    }));
    vi.stubGlobal("fetch", fetch);
    const { handleManifestRequest } = await import("../../server/manifest-server.mjs");
    const result = response();
    const pending = handleManifestRequest(request("POST", "/api/manifest/generate",
      JSON.stringify({ prompt: "Wave interference" })), result.res);
    await started;
    result.res.destroyed = true;
    result.res.emit("close");
    await pending;
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    expect(result.res.writeHead).not.toHaveBeenCalled();
  });
});
