import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";

function response() {
  const res = Object.assign(new EventEmitter(), { destroyed: false, statusCode: 0, writeHead: vi.fn(), end: vi.fn() });
  return { res, status: () => res.writeHead.mock.calls[0]?.[0], body: () => JSON.parse(res.end.mock.calls.at(-1)?.[0] ?? "{}") };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("native Vercel MANIFEST function", () => {
  it("uses the shared reservation only after MANIFEST validation and releases it", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MANIFEST_PROVIDER", "mock");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.test");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-only-token");
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ result: [1, "ok"] }))
      .mockResolvedValueOnce(Response.json({ result: 1 }));
    vi.stubGlobal("fetch", fetch);
    const { default: handler } = await import("../../api/manifest/generate.js");
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ prompt: "Wave interference" }))]), {
      method: "POST", url: "/api/manifest/generate", headers: { "x-vercel-forwarded-for": "203.0.113.8" },
      socket: { remoteAddress: "127.0.0.1" },
    });
    const result = response();
    await handler(req, result.res as never);
    expect(result.status()).toBe(200);
    expect(result.body()).toMatchObject({ ok: true, spec: { provenance: { mode: "mock-provider" } } });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("rejects invalid input before contacting Redis", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MANIFEST_PROVIDER", "gemini");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { default: handler } = await import("../../api/manifest/generate.js");
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ prompt: " " }))]), {
      method: "POST", url: "/api/manifest/generate", headers: { "x-vercel-forwarded-for": "203.0.113.8" },
      socket: { remoteAddress: "127.0.0.1" },
    });
    const result = response();
    await handler(req, result.res as never);
    expect(result.status()).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
});
