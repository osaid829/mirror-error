import { handleManifestRequest } from "../../server/manifest-server.mjs";
import { reserveSharedBudget } from "../../server/shared-budget.mjs";

export default function handler(req, res) {
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.end(JSON.stringify({ ok: false, error: "Method not allowed." }));
  }
  const headers = Object.fromEntries(Object.entries(req.headers || {}).map(([key, value]) => [key.toLowerCase(), value]));
  const identityRequest = { headers, socket: req.socket };
  return handleManifestRequest(req, res, {
    peer: headers["x-vercel-forwarded-for"],
    externalAdmission: () => reserveSharedBudget("MANIFEST", identityRequest),
  });
}
