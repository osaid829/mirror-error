"""Fail-closed atomic request budgets shared by the Python and Node functions."""
import hashlib
import ipaddress
import json
import os
import time
import urllib.parse
import urllib.request
import uuid

RESERVE_SCRIPT = r"""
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
"""
RELEASE_SCRIPT = "return redis.call('ZREM', KEYS[1], ARGV[1])"
DEFAULTS = {
    "ECHO": ("ECHO_GLOBAL_TOKENS_PER_MINUTE", 30, "ECHO_GLOBAL_TOKENS_PER_DAY", 500,
             "ECHO_PEER_TOKENS_PER_MINUTE", 10, "ECHO_MAX_CONCURRENT_TOKEN_ISSUANCE", 4),
    "MANIFEST": ("MANIFEST_GLOBAL_GENERATIONS_PER_MINUTE", 60, "MANIFEST_GLOBAL_GENERATIONS_PER_DAY", 1000,
                 "MANIFEST_PEER_REQUESTS_PER_MINUTE", 20, "MANIFEST_MAX_CONCURRENT_GENERATIONS", 4),
}


def client_hash(platform_ip, *, production=None):
    production = os.environ.get("NODE_ENV") == "production" if production is None else production
    raw = (platform_ip or "").split(",", 1)[0].strip()
    if not raw:
        return None
    try:
        address = str(ipaddress.ip_address(raw))
    except ValueError:
        return None
    if not production:
        return hashlib.sha256(address.encode()).hexdigest()
    return hashlib.sha256(address.encode()).hexdigest()


def _limit(name, fallback, maximum):
    try:
        value = int(os.environ.get(name, fallback))
    except (TypeError, ValueError):
        return fallback
    return value if 0 <= value <= maximum else fallback


def _redis_request(command):
    endpoint = os.environ.get("UPSTASH_REDIS_REST_URL", "")
    token = os.environ.get("UPSTASH_REDIS_REST_TOKEN", "")
    parsed = urllib.parse.urlsplit(endpoint)
    if parsed.scheme != "https" or not parsed.netloc or parsed.username or parsed.password or parsed.query or parsed.fragment or not token:
        raise RuntimeError("budget unavailable")
    request = urllib.request.Request(
        endpoint.rstrip("/"),
        data=json.dumps(command, separators=(",", ":")).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=2) as response:
        payload = json.loads(response.read(16_384))
    if not isinstance(payload, dict) or payload.get("error") or "result" not in payload:
        raise RuntimeError("budget unavailable")
    return payload["result"]


def reserve_shared_budget(service, ip_hash, *, now_ms=None, request_id=None, command_fn=None):
    if os.environ.get("MIRROR_EMERGENCY_STOP") == "true":
        return {"ok": False, "status": 503, "code": "emergency-stop"}
    if not ip_hash or service not in DEFAULTS:
        return {"ok": False, "status": 503, "code": "budget-unavailable"}
    now_ms = int(time.time() * 1000) if now_ms is None else now_ms
    request_id = request_id or str(uuid.uuid4())
    minute, day = now_ms // 60_000, now_ms // 86_400_000
    base = f"mirror:prod:{service.lower()}"
    keys = ["mirror:prod:emergency-stop", f"{base}:minute:{minute}", f"{base}:day:{day}",
            f"{base}:client:{ip_hash}:{minute}", f"{base}:concurrency"]
    cfg = DEFAULTS[service]
    caps = [
        _limit(cfg[0], cfg[1], 100_000), _limit(cfg[2], cfg[3], 1_000_000),
        _limit(cfg[4], cfg[5], 10_000), _limit(cfg[6], cfg[7], 1_000),
    ]
    command_fn = command_fn or _redis_request
    try:
        result = command_fn(["EVAL", RESERVE_SCRIPT, str(len(keys)), *keys,
                             *map(str, caps), str(now_ms), "90000", request_id])
        if not isinstance(result, list) or len(result) < 2:
            raise RuntimeError("budget unavailable")
        if int(result[0]) != 1:
            reason = str(result[1])
            limited = reason in ("global-minute", "global-day", "client-minute")
            return {"ok": False, "status": 429 if limited else 503, "code": reason}
        return {"ok": True, "reservation": request_id, "key": keys[4], "command_fn": command_fn}
    except Exception:
        return {"ok": False, "status": 503, "code": "budget-unavailable"}


def release_shared_budget(admission):
    if admission.get("ok"):
        try:
            admission["command_fn"](["EVAL", RELEASE_SCRIPT, "1", admission["key"], admission["reservation"]])
        except Exception:
            pass  # The reservation expires automatically after 70 seconds.
