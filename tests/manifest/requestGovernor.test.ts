import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createRequestGovernor } from "../../server/request-governor.mjs";
import { afterEach, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("MANIFEST process-local request governor", () => {
  it("expires inactive peers and enforces bounded peer storage", () => {
    let now = 1_000;
    const governor = createRequestGovernor({
      peerLimit: 10, windowMs: 60_000, maxPeers: 1,
      globalPerMinute: 10, globalPerDay: 10, maxConcurrent: 1, now: () => now,
    });
    expect(governor.admit("a").ok).toBe(true);
    expect(governor.admit("b")).toEqual({ ok: false, code: "peer-capacity" });
    now += 60_001;
    expect(governor.admit("b").ok).toBe(true);
    expect(governor.snapshot().peers).toBe(1);
  });

  it("enforces global generation budgets across peers and rolls minute buckets", () => {
    let now = 0;
    const governor = createRequestGovernor({
      peerLimit: 10, maxPeers: 5, globalPerMinute: 1, globalPerDay: 2,
      maxConcurrent: 1, now: () => now,
    });
    expect(governor.admit("a").ok).toBe(true);
    expect(governor.admit("b")).toEqual({ ok: false, code: "global-budget" });
    now = 60_001;
    expect(governor.admit("b").ok).toBe(true);
    expect(governor.admit("c")).toEqual({ ok: false, code: "global-budget" });
  });

  it("supports a zero global budget as a fail-closed switch", () => {
    const governor = createRequestGovernor({
      peerLimit: 10, maxPeers: 5, globalPerMinute: 0, globalPerDay: 0, maxConcurrent: 1,
    });
    expect(governor.admit("a")).toEqual({ ok: false, code: "global-budget" });
  });

  it("rejects excess concurrent work and releases a slot once", () => {
    const governor = createRequestGovernor({
      peerLimit: 10, maxPeers: 5, globalPerMinute: 5, globalPerDay: 5,
      maxConcurrent: 1,
    });
    const release = governor.acquire();
    expect(release).toBeTypeOf("function");
    expect(governor.acquire()).toBeNull();
    release?.();
    release?.();
    expect(governor.acquire()).toBeTypeOf("function");
  });

  it("rejects mock generation when the process-wide budget is exhausted", async () => {
    vi.stubEnv("MANIFEST_PROVIDER", "mock");
    vi.stubEnv("MANIFEST_GLOBAL_GENERATIONS_PER_MINUTE", "1");
    const { handleManifestRequest } = await import("../../server/manifest-server.mjs");
    const makeRequest = (peer: string) => Object.assign(Readable.from([Buffer.from(JSON.stringify({ prompt: "Wave interference" }))]), {
      method: "POST", url: "/api/manifest/generate", socket: { remoteAddress: peer }, headers: {},
    });
    const makeResponse = () => {
      const res = Object.assign(new EventEmitter(), { destroyed: false, writeHead: vi.fn(), end: vi.fn() });
      return { res, status: () => res.writeHead.mock.calls[0]?.[0], body: () => JSON.parse(res.end.mock.calls[0][0]) };
    };
    const first = makeResponse();
    await handleManifestRequest(makeRequest("one"), first.res);
    expect(first.status()).toBe(200);
    const second = makeResponse();
    await handleManifestRequest(makeRequest("two"), second.res);
    expect(second.status()).toBe(429);
    expect(second.body().code).toBe("global-budget");
  });
});
