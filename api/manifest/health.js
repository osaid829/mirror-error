import { handleManifestRequest } from "../../server/manifest-server.mjs";

export default function handler(req, res) {
  if (req.method !== "GET") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    return res.end(JSON.stringify({ ok: false, error: "Method not allowed." }));
  }
  return handleManifestRequest(req, res);
}
