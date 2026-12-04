import importlib
import io
import json
import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch

APP_ROOT = os.path.dirname(os.path.dirname(__file__))
sys.path.insert(0, APP_ROOT)


class FakeClient:
    def __init__(self):
        self.calls = 0

    class Tokens:
        def __init__(self, owner):
            self.owner = owner

        def create(self, *, config):
            self.owner.calls += 1
            assert config["uses"] == 1
            return SimpleNamespace(name="mock-ephemeral-token")

    @property
    def auth_tokens(self):
        return self.Tokens(self)


class EchoVercelFunctionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.provider = FakeClient()
        with patch.dict(os.environ, {"GEMINI_API_KEY": "test-only-placeholder"}), \
                patch("google.genai.Client", return_value=cls.provider):
            cls.module = importlib.import_module("api.echo.token")
        cls.module.client = cls.provider
        cls.module.API_KEY = "test-only-placeholder"

    def setUp(self):
        self.provider.calls = 0

    def request(self, body=b"{}", admission=None):
        headers = {"Content-Length": str(len(body)), "x-vercel-forwarded-for": "203.0.113.9"}
        instance = self.module.handler.__new__(self.module.handler)
        instance.path = "/api/echo/token"
        instance.headers = headers
        instance.rfile = io.BytesIO(body)
        instance.wfile = io.BytesIO()
        instance.status = 0
        instance.response_headers = {}
        instance.send_response = lambda status: setattr(instance, "status", status)
        instance.send_header = lambda key, value: instance.response_headers.__setitem__(key, value)
        instance.end_headers = lambda: None
        with patch.object(self.module, "reserve_shared_budget", return_value=admission or {"ok": True}), \
                patch.object(self.module, "release_shared_budget"):
            instance.do_POST()
        return instance.status, json.loads(instance.wfile.getvalue())

    def test_issues_existing_token_response_through_native_function(self):
        status, body = self.request()
        self.assertEqual(status, 200)
        self.assertEqual(set(body), {"token", "expires_at"})
        self.assertEqual(body["token"], "mock-ephemeral-token")
        self.assertEqual(self.provider.calls, 1)

    def test_rejects_oversized_body_and_does_not_call_provider(self):
        status, _body = self.request(b"x" * (self.module.MAX_BODY_BYTES + 1))
        self.assertEqual(status, 413)
        self.assertEqual(self.provider.calls, 0)

    def test_fails_closed_when_shared_budget_cannot_be_reserved(self):
        status, _body = self.request(admission={
            "ok": False, "status": 503, "code": "budget-unavailable",
        })
        self.assertEqual(status, 503)
        self.assertEqual(self.provider.calls, 0)


if __name__ == "__main__":
    unittest.main()
