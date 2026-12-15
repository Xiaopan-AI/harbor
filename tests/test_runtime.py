"""Runtime boundaries: private configuration, initialization and health semantics."""
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

import harbor
from test_config import environment


class RuntimeTests(unittest.TestCase):
    def test_decoded_configuration_is_private(self):
        with tempfile.TemporaryDirectory() as directory:
            text = "[storage]\ntype = alias\nremote = /data/backend\n"
            settings = harbor.Settings.from_env(environment(
                HARBOR_STORAGE_MODE="config", HARBOR_REMOTE="storage",
                HARBOR_RCLONE_CONFIG_B64=base64.b64encode(text.encode()).decode(),
                HARBOR_TEMP_DIR=directory + "/tmp", HARBOR_CACHE_DIR=directory + "/cache",
                HARBOR_RUNTIME_DIR=directory + "/runtime"))
            prepared = harbor.prepare(settings)
            config = Path(prepared.config_path)
            self.assertEqual(config.read_text(), text)
            self.assertEqual(stat.S_IMODE(config.stat().st_mode), 0o600)
            self.assertEqual(stat.S_IMODE(config.parent.stat().st_mode), 0o700)

    def test_read_only_skips_directory_initialization(self):
        settings = harbor.Settings.from_env(environment(HARBOR_READ_ONLY="true"))
        with patch("harbor.subprocess.run") as run:
            harbor.initialize(settings, harbor.build_plan(settings, {}))
        run.assert_not_called()

    def test_initialization_failure_is_sanitized(self):
        settings = harbor.Settings.from_env(environment())
        with patch("harbor.subprocess.run", return_value=subprocess.CompletedProcess([], 1)) as run:
            with self.assertRaisesRegex(harbor.ConfigError, "Storage initialization failed"):
                harbor.initialize(settings, harbor.build_plan(settings, {}))
        self.assertIs(run.call_args.kwargs["stdout"], subprocess.DEVNULL)
        self.assertIs(run.call_args.kwargs["stderr"], subprocess.DEVNULL)
        self.assertEqual(run.call_args.kwargs["timeout"], 120)

    def test_initialization_timeout_is_sanitized(self):
        settings = harbor.Settings.from_env(environment())
        with patch("harbor.subprocess.run", side_effect=subprocess.TimeoutExpired(["synthetic-secret"], 120)):
            with self.assertRaisesRegex(harbor.ConfigError, "timed out") as error:
                harbor.initialize(settings, harbor.build_plan(settings, {}))
        self.assertNotIn("synthetic-secret", str(error.exception))

    def probe(self, status, body):
        seen = []

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append(dict(self.headers))
                self.send_response(status)
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, format, *args):
                pass

        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
            thread = threading.Thread(target=server.serve_forever)
            thread.start()
            try:
                result = harbor.healthcheck({"HARBOR_PORT": str(server.server_port)})
            finally:
                server.shutdown()
                thread.join(timeout=3)
        self.assertTrue(seen)
        self.assertNotIn("Authorization", seen[0])
        return result

    def test_healthcheck_rejects_anonymous_success(self):
        self.assertEqual(self.probe(200, b"public bucket listing"), 1)

    def test_healthcheck_requires_auth_denial(self):
        self.assertEqual(self.probe(403, b"<Error><Code>AccessDenied</Code></Error>"), 0)
        self.assertEqual(self.probe(403, b"unrelated proxy error"), 1)
        self.assertEqual(self.probe(500, b"<Error>AccessDenied</Error>"), 1)

    def test_missing_credentials_cli_fails_without_traceback(self):
        env = {key: value for key, value in os.environ.items() if not key.startswith("HARBOR_")}
        result = subprocess.run([sys.executable, str(Path(harbor.__file__))], env=env, capture_output=True, timeout=5)
        self.assertEqual(result.returncode, 2)
        self.assertIn(b"HARBOR_S3_ACCESS_KEY_ID", result.stderr)
        self.assertNotIn(b"Traceback", result.stderr)


if __name__ == "__main__":
    unittest.main()
