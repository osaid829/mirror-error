import os
import pathlib
import re
import sys
import unittest
from unittest.mock import patch

APP_ROOT = os.path.dirname(os.path.dirname(__file__))
sys.path.insert(0, APP_ROOT)
from shared_budget import client_hash, reserve_shared_budget, release_shared_budget


class SharedBudgetTests(unittest.TestCase):
    def test_python_and_node_reservation_scripts_are_identical(self):
        app = pathlib.Path(APP_ROOT)
        py_source = (app / "shared_budget.py").read_text()
        js_source = (app / "server" / "shared-budget.mjs").read_text()
        py_lua = re.search(r'RESERVE_SCRIPT = r"""(.*?)"""', py_source, re.S).group(1).strip()
        js_lua = re.search(r"const RESERVE_SCRIPT = `(.*?)`;", js_source, re.S).group(1).strip()
        self.assertEqual(py_lua, js_lua)

    def test_platform_identity_is_validated_and_hashed(self):
        digest = client_hash("203.0.113.8", production=True)
        self.assertEqual(len(digest), 64)
        self.assertNotEqual(digest, "203.0.113.8")
        self.assertIsNone(client_hash("user-supplied", production=True))
        self.assertIsNone(client_hash("", production=True))

    def test_reservation_uses_atomic_counters_and_releases_concurrency(self):
        calls = []

        def mock_command(command):
            calls.append(command)
            return [1, "ok"] if len(calls) == 1 else 1

        with patch.dict("os.environ", {}, clear=False):
            admission = reserve_shared_budget("ECHO", "a" * 64, now_ms=86_400_001,
                                               request_id="test-id", command_fn=mock_command)
        self.assertTrue(admission["ok"])
        reserve = calls[0]
        self.assertEqual(reserve[:3], ["EVAL", reserve[1], "5"])
        self.assertEqual(reserve[3], "mirror:prod:emergency-stop")
        self.assertIn("mirror:prod:echo:day:1", reserve)
        self.assertEqual(reserve[-3:], ["86400001", "90000", "test-id"])
        release_shared_budget(admission)
        self.assertEqual(calls[1][:3], ["EVAL", "return redis.call('ZREM', KEYS[1], ARGV[1])", "1"])

    def test_refuses_missing_identity_redis_failures_and_exhausted_budgets(self):
        self.assertEqual(reserve_shared_budget("ECHO", None)["status"], 503)
        failed = reserve_shared_budget("ECHO", "a" * 64, command_fn=lambda _command: (_ for _ in ()).throw(OSError()))
        self.assertEqual(failed, {"ok": False, "status": 503, "code": "budget-unavailable"})
        limited = reserve_shared_budget("MANIFEST", "a" * 64,
                                        command_fn=lambda _command: [0, "client-minute"])
        self.assertEqual(limited, {"ok": False, "status": 429, "code": "client-minute"})

    def test_emergency_stop_denies_without_redis_call(self):
        with patch.dict("os.environ", {"MIRROR_EMERGENCY_STOP": "true"}):
            denied = reserve_shared_budget("ECHO", "a" * 64, command_fn=lambda _command: self.fail("Redis called"))
        self.assertEqual(denied, {"ok": False, "status": 503, "code": "emergency-stop"})


if __name__ == "__main__":
    unittest.main()
