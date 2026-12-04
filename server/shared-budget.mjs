import { createHash, randomUUID } from "node:crypto";
import { isIP } from "node:net";

const RESERVE_SCRIPT = `
if redis.call('GET', KEYS[1]) == 'on' then return {0, 'shutdown'} end
local now = tonumber(ARGV[5])
redis.call('ZREMRANGEBYSCORE', KEYS[5], '-inf', now)
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[1]) then return {0, 'global-minute'} end
if tonumber(redis.call('GET', KEYS[3]) or '0') >= tonumber(ARGV[2]) then return {0, 'global-day'} end
if tonumber(redis.call('GET', KEYS[4]) or '0') >= tonumber(ARGV[3]) then return {0, 'client-minute'} end
if redis.call('ZCARD', KEYS[5]) >= tonumber(ARGV[4]) then return {0, 'concurrency'} end
local function bump(key, ttl)
  redis.call('INCR', key)
  redis.call('EXPIRE', key, ttl)
end
bump(KEYS[2], 120)
bump(KEYS[3], 172800)
bump(KEYS[4], 120)
redis.call('ZADD', KEYS[5], now + tonumber(ARGV[6]), ARGV[7])
redis.call('EXPIRE', KEYS[5], math.ceil(tonumber(ARGV[6]) / 1000) * 2)
return {1, 'ok'}
`;

const RELEASE_SCRIPT = "return redis.call('ZREM', KEYS[1], ARGV[1])";
const DEFAULTS = {
  ECHO: { minute: 30, day: 500, client: 10, concurrent: 4, leaseMs: 90_000 },
  MANIFEST: { minute: 60, day: 1_000, client: 20, concurrent: 4, leaseMs: 90_000 },
};

function limit(env, name, fallback, maximum) {
  const value = Number(env[name] ?? fallback);
  return Number.isSafeInteger(value) && value >= 0 && value <= maximum ? value : fallback;
}

function trustedClientId(req, env = process.env) {
  const platformIp = req.headers?.["x-vercel-forwarded-for"];
  const localIp = env.NODE_ENV === "production" ? "" : req.socket?.remoteAddress;
  const raw = String(platformIp || localIp || "").split(",", 1)[0].trim();
  if (!raw || !isIP(raw)) return null;
  return createHash("sha256").update(raw).digest("hex");
}

function redisConfig(env) {
  const endpoint = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  if (!endpoint || !token) return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    return { url: url.toString().replace(/\/$/, ""), token };
  } catch {
    return null;
  }
}

async function redisCommand(config, command, fetchImpl = fetch) {
  const response = await fetchImpl(config.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(2_000),
  });
  if (!response.ok) throw new Error("redis-unavailable");
  const payload = await response.json();
  if (payload?.error || !("result" in payload)) throw new Error("redis-unavailable");
  return payload.result;
}

export async function reserveSharedBudget(service, req, env = process.env, fetchImpl = fetch) {
  if (env.MIRROR_EMERGENCY_STOP === "true") return { ok: false, status: 503, code: "emergency-stop" };
  const clientHash = trustedClientId(req, env);
  const config = redisConfig(env);
  if (!clientHash || !config) return { ok: false, status: 503, code: "budget-unavailable" };

  const defaults = DEFAULTS[service];
  if (!defaults) return { ok: false, status: 503, code: "budget-unavailable" };
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  const day = Math.floor(now / 86_400_000);
  const requestId = randomUUID();
  const base = `mirror:prod:${service.toLowerCase()}`;
  const keys = [
    "mirror:prod:emergency-stop",
    `${base}:minute:${minute}`,
    `${base}:day:${day}`,
    `${base}:client:${clientHash}:${minute}`,
    `${base}:concurrency`,
  ];
  const prefix = service === "ECHO" ? "ECHO" : "MANIFEST";
  const caps = [
    limit(env, `${prefix}_${service === "ECHO" ? "GLOBAL_TOKENS" : "GLOBAL_GENERATIONS"}_PER_MINUTE`, defaults.minute, 100_000),
    limit(env, `${prefix}_${service === "ECHO" ? "GLOBAL_TOKENS" : "GLOBAL_GENERATIONS"}_PER_DAY`, defaults.day, 1_000_000),
    limit(env, service === "ECHO" ? "ECHO_PEER_TOKENS_PER_MINUTE" : "MANIFEST_PEER_REQUESTS_PER_MINUTE", defaults.client, 10_000),
    limit(env, service === "ECHO" ? "ECHO_MAX_CONCURRENT_TOKEN_ISSUANCE" : "MANIFEST_MAX_CONCURRENT_GENERATIONS", defaults.concurrent, 1_000),
  ];
  try {
    const result = await redisCommand(config, ["EVAL", RESERVE_SCRIPT, String(keys.length), ...keys, ...caps.map(String), String(now), String(defaults.leaseMs), requestId], fetchImpl);
    if (!Array.isArray(result) || result.length < 2) throw new Error("redis-unavailable");
    if (Number(result[0]) !== 1) {
      const reason = String(result[1]);
      const rateLimited = ["global-minute", "global-day", "client-minute"].includes(reason);
      return { ok: false, status: rateLimited ? 429 : 503, code: reason };
    }
    return {
      ok: true,
      async release() {
        try { await redisCommand(config, ["EVAL", RELEASE_SCRIPT, "1", keys[4], requestId], fetchImpl); }
        catch { /* The expiring reservation is the recovery path. */ }
      },
    };
  } catch {
    return { ok: false, status: 503, code: "budget-unavailable" };
  }
}

export function denialPayload(admission) {
  const code = admission.code || "budget-unavailable";
  const message = code === "emergency-stop" ? "AI generation is temporarily disabled."
    : admission.status === 429 ? "Request budget exceeded."
      : "AI service is temporarily unavailable.";
  return { ok: false, code, error: message };
}

export { RESERVE_SCRIPT as sharedBudgetReserveScript };
