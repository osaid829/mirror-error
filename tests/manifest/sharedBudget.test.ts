import { afterEach, describe, expect, it, vi } from "vitest";
import { reserveSharedBudget } from "../../server/shared-budget.mjs";

afterEach(() => {
  vi.unstubAllEnvs();
});

function request(ip = "203.0.113.44") {
  return { headers: { "x-vercel-forwarded-for": ip }, socket: { remoteAddress: "127.0.0.1" } };
}

function env() {
  return {
    NODE_ENV: "production",
    UPSTASH_REDIS_REST_URL: "https://redis.example.test",
    UPSTASH_REDIS_REST_TOKEN: "test-only-redis-token",
  };
}

describe("shared atomic provider budgets", () => {
  it("reserves all quota dimensions atomically and releases concurrency", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ result: [1, "ok"] }))
      .mockResolvedValueOnce(Response.json({ result: 1 }));
    const admission = await reserveSharedBudget("ECHO", request(), env(), fetch as never);
    expect(admission.ok).toBe(true);
    const command = JSON.parse(fetch.mock.calls[0][1].body);
    expect(command.slice(0, 3)).toEqual(["EVAL", expect.any(String), "5"]);
    expect(command[3]).toBe("mirror:prod:emergency-stop");
    expect(command[4]).toMatch(/^mirror:prod:echo:minute:/);
    expect(command[6]).toMatch(/^mirror:prod:echo:client:[a-f0-9]{64}:/);
    expect(command.slice(8, 12)).toEqual(["30", "500", "10", "4"]);
    await admission.release?.();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("rejects rate, concurrency and emergency states without provider calls", async () => {
    const limitedFetch = vi.fn().mockResolvedValue(Response.json({ result: [0, "global-day"] }));
    expect(await reserveSharedBudget("MANIFEST", request(), env(), limitedFetch as never))
      .toMatchObject({ ok: false, status: 429, code: "global-day" });
    const capacityFetch = vi.fn().mockResolvedValue(Response.json({ result: [0, "concurrency"] }));
    expect(await reserveSharedBudget("MANIFEST", request(), env(), capacityFetch as never))
      .toMatchObject({ ok: false, status: 503, code: "concurrency" });
    expect(await reserveSharedBudget("ECHO", request(), { ...env(), MIRROR_EMERGENCY_STOP: "true" }, vi.fn() as never))
      .toMatchObject({ ok: false, status: 503, code: "emergency-stop" });
  });

  it("fails closed for missing trusted identity, missing Redis config and Redis errors", async () => {
    expect(await reserveSharedBudget("ECHO", { headers: { "x-forwarded-for": "198.51.100.1" } }, env()))
      .toMatchObject({ ok: false, status: 503, code: "budget-unavailable" });
    expect(await reserveSharedBudget("ECHO", request(), { NODE_ENV: "production" }))
      .toMatchObject({ ok: false, status: 503, code: "budget-unavailable" });
    const errorFetch = vi.fn().mockResolvedValue(new Response("", { status: 500 }));
    expect(await reserveSharedBudget("ECHO", request(), env(), errorFetch as never))
      .toMatchObject({ ok: false, status: 503, code: "budget-unavailable" });
  });
});
