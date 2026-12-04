/** Process-local quotas and bounded peer rate state for MANIFEST. */
export function createRequestGovernor({
  peerLimit,
  windowMs = 60_000,
  maxPeers,
  globalPerMinute,
  globalPerDay,
  maxConcurrent,
  now = () => Date.now(),
}) {
  const peers = new Map();
  let minuteBucket = -1;
  let dayBucket = -1;
  let minuteCount = 0;
  let dayCount = 0;
  let active = 0;

  function cleanPeers(time) {
    for (const [key, entry] of peers) {
      if (time - entry.lastSeen >= windowMs) peers.delete(key);
    }
  }

  return {
    admit(peer) {
      const time = now();
      cleanPeers(time);
      const minute = Math.floor(time / 60_000);
      const day = Math.floor(time / 86_400_000);
      if (minute !== minuteBucket) { minuteBucket = minute; minuteCount = 0; }
      if (day !== dayBucket) { dayBucket = day; dayCount = 0; }

      let entry = peers.get(peer);
      if (!entry && peers.size >= maxPeers) return { ok: false, code: "peer-capacity" };
      if (!entry) entry = { stamps: [], lastSeen: time };
      entry.stamps = entry.stamps.filter(stamp => time - stamp < windowMs);
      entry.lastSeen = time;
      if (entry.stamps.length >= peerLimit) {
        peers.set(peer, entry);
        return { ok: false, code: "rate-limit" };
      }
      if (minuteCount >= globalPerMinute || dayCount >= globalPerDay) {
        peers.set(peer, entry);
        return { ok: false, code: "global-budget" };
      }
      entry.stamps.push(time);
      peers.set(peer, entry);
      minuteCount++;
      dayCount++;
      return { ok: true };
    },
    acquire() {
      if (active >= maxConcurrent) return null;
      active++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active--;
      };
    },
    snapshot() { return { peers: peers.size, active, minuteCount, dayCount }; },
  };
}

export function readLimit(env, name, fallback, { min = 1, max = 1_000_000 } = {}) {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback;
}
