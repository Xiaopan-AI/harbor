"""Configuration tests use synthetic credentials, never a cloud account."""
import base64
import csv
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def environment(**overrides):
    env = {
        "HARBOR_S3_ACCESS_KEY_ID": "synthetic-access-key",
        "HARBOR_S3_SECRET_ACCESS_KEY": "synthetic-secret-for-local-tests-only-12345",
        "HARBOR_PCLOUD_TOKEN": json.dumps({"access_token": "synthetic-token", "token_type": "bearer"}),
    }
    env.update(overrides)
    return env


class ConfigurationTests(unittest.TestCase):
    def settings(self, **overrides):
        import harbor
        return harbor.Settings.from_env(environment(**overrides))

    def test_missing_credentials_fail_closed(self):
        self.assertIsNotNone(importlib.util.find_spec("harbor"))
        import harbor
        with self.assertRaisesRegex(harbor.ConfigError, "HARBOR_S3_ACCESS_KEY_ID"):
            harbor.Settings.from_env({})

    def test_defaults_confine_pcloud_to_backups(self):
        settings = self.settings()
        self.assertEqual(settings.target, "harbor_pcloud:Backups")
        self.assertEqual(settings.buckets, ("database-backups",))
        self.assertFalse(settings.read_only)
        self.assertEqual(settings.port, 8080)

    def test_secrets_are_not_in_repr(self):
        settings = self.settings()
        self.assertNotIn("synthetic-secret", repr(settings))
        self.assertNotIn("synthetic-token", repr(settings))
        self.assertNotIn("synthetic-access-key", repr(settings))

    def test_unsafe_roots_rejected(self):
        import harbor
        for root in ("", "/", "/Backups", "../other", "a/../b", "a//b", "a\\b", "remote:foo", "a/", "a\nb"):
            with self.subTest(root=root), self.assertRaises(harbor.ConfigError):
                self.settings(HARBOR_ROOT=root)

    def test_nested_root_supported(self):
        self.assertEqual(self.settings(HARBOR_ROOT="Backups/Harbor").target, "harbor_pcloud:Backups/Harbor")

    def test_weak_or_malformed_credentials_rejected(self):
        import harbor
        for key, value in (("HARBOR_S3_ACCESS_KEY_ID", "short"),
                           ("HARBOR_S3_ACCESS_KEY_ID", "synthetic/access/key"),
                           ("HARBOR_S3_SECRET_ACCESS_KEY", "short"),
                           ("HARBOR_S3_SECRET_ACCESS_KEY", "x" * 40 + ","),
                           ("HARBOR_S3_SECRET_ACCESS_KEY", "x" * 40 + "\n")):
            with self.subTest(key=key, value=value), self.assertRaises(harbor.ConfigError):
                self.settings(**{key: value})

    def test_missing_and_malformed_token_rejected(self):
        import harbor
        for token in ("", "not-json", "[]", "{}", '{"access_token":42}', '{"access_token":"x","token_type":"other"}'):
            with self.subTest(token=token), self.assertRaises(harbor.ConfigError) as caught:
                self.settings(HARBOR_PCLOUD_TOKEN=token)
            self.assertNotIn(token or "impossible", str(caught.exception))

    def test_region_allowlist(self):
        import harbor
        self.assertEqual(self.settings(HARBOR_PCLOUD_HOSTNAME="eapi.pcloud.com").pcloud_hostname, "eapi.pcloud.com")
        for host in ("evil.example", "http://api.pcloud.com", "api.pcloud.com/path"):
            with self.subTest(host=host), self.assertRaises(harbor.ConfigError):
                self.settings(HARBOR_PCLOUD_HOSTNAME=host)

    def test_secret_files_and_conflicts(self):
        import harbor
        with tempfile.TemporaryDirectory() as directory:
            secret = Path(directory) / "secret"
            secret.write_text("test-secret-file-with-at-least-32-chars\n")
            settings = self.settings(HARBOR_S3_SECRET_ACCESS_KEY="", HARBOR_S3_SECRET_ACCESS_KEY_FILE=str(secret))
            self.assertEqual(settings.secret_key, secret.read_text().strip())
            with self.assertRaises(harbor.ConfigError):
                self.settings(HARBOR_S3_SECRET_ACCESS_KEY_FILE=str(secret))
            with self.assertRaises(harbor.ConfigError):
                self.settings(HARBOR_S3_SECRET_ACCESS_KEY="", HARBOR_S3_SECRET_ACCESS_KEY_FILE=str(secret / "missing"))

    def test_invalid_tuning_rejected(self):
        import harbor
        cases = {"HARBOR_PORT": "0", "HARBOR_BIND_ADDRESS": "example.com", "HARBOR_READ_ONLY": "maybe",
                 "HARBOR_MULTIPART_MAX_UPLOADS": "0", "HARBOR_MULTIPART_BUFFER_LIMIT": "0",
                 "HARBOR_MULTIPART_BUFFER_TOTAL": "--rc", "HARBOR_LOG_LEVEL": "DEBUG",
                 "HARBOR_SERVER_READ_TIMEOUT": "forever", "HARBOR_METADATA_MAX_OBJECTS": "0",
                 "HARBOR_BUCKETS": "../secret", "HARBOR_STORAGE_MODE": "other"}
        for key, value in cases.items():
            with self.subTest(key=key), self.assertRaises(harbor.ConfigError):
                self.settings(**{key: value})

    def test_generic_config_validates_selected_remote(self):
        import harbor
        config = "[storage]\ntype = alias\nremote = /data/backend\n"
        encoded = base64.b64encode(config.encode()).decode()
        settings = self.settings(HARBOR_STORAGE_MODE="config", HARBOR_REMOTE="storage", HARBOR_RCLONE_CONFIG_B64=encoded)
        self.assertEqual(settings.target, "storage:Backups")
        for overrides in ({"HARBOR_REMOTE": "missing"}, {"HARBOR_RCLONE_CONFIG_B64": "not-base64"}, {"HARBOR_REMOTE": ":local:"}):
            with self.subTest(overrides=overrides), self.assertRaises(harbor.ConfigError):
                self.settings(**({"HARBOR_STORAGE_MODE": "config", "HARBOR_REMOTE": "storage", "HARBOR_RCLONE_CONFIG_B64": encoded} | overrides))

    def test_mounted_config_is_supported(self):
        with tempfile.TemporaryDirectory() as directory:
            config = Path(directory) / "rclone.conf"
            config.write_text("[storage]\ntype = alias\nremote = /data/backend\n")
            settings = self.settings(HARBOR_STORAGE_MODE="config", HARBOR_REMOTE="storage", HARBOR_RCLONE_CONFIG_FILE=str(config))
            self.assertEqual(settings.config_path, str(config))

    def test_plan_has_no_secrets_in_arguments_and_ignores_ambient_rclone_flags(self):
        import harbor
        settings = self.settings()
        plan = harbor.build_plan(settings, {"PATH": "/usr/bin", "RCLONE_RC": "true", "RCLONE_AUTH_PROXY": "/evil",
                                            "RCLONE_VFS_CACHE_MODE": "writes", "HARBOR_PCLOUD_TOKEN": "secret"})
        joined = " ".join(plan.arguments)
        self.assertNotIn(settings.secret_key, joined)
        self.assertNotIn("synthetic-token", joined)
        self.assertEqual(next(csv.reader(io.StringIO(plan.environment["RCLONE_AUTH_KEY"]))), [settings.access_key + "," + settings.secret_key])
        self.assertNotIn("RCLONE_RC", plan.environment)
        self.assertNotIn("RCLONE_AUTH_PROXY", plan.environment)
        self.assertNotIn("HARBOR_PCLOUD_TOKEN", plan.environment)
        self.assertIn("--vfs-cache-mode=off", plan.arguments)
        self.assertIn("--disable-multipart-streaming=false", plan.arguments)
        self.assertIn("--force-path-style=true", plan.arguments)
        self.assertIn("--rc=false", plan.arguments)

    def test_read_only_plan(self):
        import harbor
        plan = harbor.build_plan(self.settings(HARBOR_READ_ONLY="true"), {})
        self.assertIn("--read-only=true", plan.arguments)

    def test_unknown_harbor_options_fail_instead_of_silently_weakening_config(self):
        import harbor
        with self.assertRaises(harbor.ConfigError):
            self.settings(HARBOR_S3_SECRT_ACCESS_KEY="typo")


if __name__ == "__main__":
    unittest.main()
