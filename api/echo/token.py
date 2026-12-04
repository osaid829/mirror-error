import json
import os
import sys
from http.server import BaseHTTPRequestHandler
from pathlib import Path

from google import genai

# Keep local imports rooted at the Vercel project directory in function builds.
APP_ROOT = str(Path(__file__).resolve().parents[2])
if APP_ROOT not in sys.path:
    sys.path.insert(0, APP_ROOT)

from echo_service import create_ephemeral_token
from shared_budget import client_hash, release_shared_budget, reserve_shared_budget

MAX_BODY_BYTES = 16_384
API_KEY = os.environ.get("GEMINI_API_KEY")
client = genai.Client(api_key=API_KEY) if API_KEY else None


class handler(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        return

    def _reply(self, status, body):
        raw = json.dumps(body, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self):
        if self.path not in ("/api/echo/token", "/api/echo/token/"):
            return self._reply(404, {"error": "Not found"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except (TypeError, ValueError):
            return self._reply(400, {"error": "Invalid request body."})
        if length < 0:
            return self._reply(400, {"error": "Invalid request body."})
        if length > MAX_BODY_BYTES:
            return self._reply(413, {"error": "Invalid or oversized request body."})
        if length:
            self.rfile.read(length)
        if not API_KEY or client is None:
            return self._reply(503, {"error": "ECHO token service is not configured."})

        identity = client_hash(self.headers.get("x-vercel-forwarded-for", ""))
        admission = reserve_shared_budget("ECHO", identity)
        if not admission["ok"]:
            message = "token issuance budget exceeded" if admission["status"] == 429 else "token service temporarily unavailable"
            return self._reply(admission["status"], {"error": message, "code": admission["code"]})
        try:
            return self._reply(200, create_ephemeral_token(client))
        except Exception as exc:
            print(f"ECHO token failure: {type(exc).__name__}")
            return self._reply(502, {"error": "Token generation failed"})
        finally:
            release_shared_budget(admission)

    def do_GET(self):
        return self._reply(405, {"error": "Method not allowed."})
