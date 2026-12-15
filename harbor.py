"""Harbor: a fail-closed, dependency-free launcher for rclone serve s3."""
from __future__ import annotations

import base64
import binascii
import configparser
import csv
from dataclasses import dataclass, field
import io
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request

VERSION = "0.1.0"
SECRET_LIMIT = 1024 * 1024
DEFAULTS = {
    "STORAGE_MODE": "pcloud", "ROOT": "Backups", "REMOTE": "storage",
    "PCLOUD_HOSTNAME": "api.pcloud.com", "BIND_ADDRESS": "0.0.0.0", "PORT": "8080",
    "BUCKETS": "database-backups", "READ_ONLY": "false", "TEMP_DIR": "/data/tmp",
    "CACHE_DIR": "/data/cache", "RUNTIME_DIR": "/run/harbor", "LOG_LEVEL": "NOTICE",
    "DIR_CACHE_TIME": "1m", "SERVER_READ_TIMEOUT": "1h", "SERVER_WRITE_TIMEOUT": "1h",
    "MULTIPART_EXPIRY": "1h", "MULTIPART_MAX_UPLOADS": "4",
    "MULTIPART_BUFFER_LIMIT": "32M", "MULTIPART_BUFFER_TOTAL": "128M",
    "METADATA_MAX_OBJECTS": "10000", "BUFFER_SIZE": "8M", "TPSLIMIT": "10", "BWLIMIT": "",
    "RCLONE_CONFIG_FILE": "/config/rclone/rclone.conf",
}
SECRETS = ("S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY", "PCLOUD_TOKEN", "RCLONE_CONFIG_B64")


class ConfigError(ValueError):
    """Operator error whose message never contains a supplied secret value."""


def secret(env: dict[str, str], name: str) -> str:
    key = "HARBOR_" + name
    value, filename = env.get(key, ""), env.get(key + "_FILE", "")
    if value and filename:
        raise ConfigError(f"Set only one of {key} and {key}_FILE")
    if filename:
        try:
            with open(filename, "rb") as handle:
                data = handle.read(SECRET_LIMIT + 1)
            value = data.decode("utf-8").rstrip("\r\n")
        except (OSError, UnicodeError):
            raise ConfigError(f"Cannot read {key}_FILE") from None
    if len(value.encode("utf-8")) > SECRET_LIMIT:
        raise ConfigError(f"{key} exceeds the size limit")
    return value


def checked(value: str, pattern: str, name: str) -> str:
    if not re.fullmatch(pattern, value):
        raise ConfigError(f"Invalid HARBOR_{name}; see docs/configuration.md")
    return value


@dataclass(frozen=True)
class Settings:
    access_key: str = field(repr=False)
    secret_key: str = field(repr=False)
    token: str = field(repr=False)
    config_text: str = field(repr=False)
    config_path: str
    mode: str
    target: str
    pcloud_hostname: str
    port: int
    bind: str
    buckets: tuple[str, ...]
    read_only: bool
    options: dict[str, str]

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> Settings:
        env = dict(os.environ if env is None else env)
        known = {"HARBOR_" + key for key in DEFAULTS}
        known |= {"HARBOR_" + key + suffix for key in SECRETS for suffix in ("", "_FILE")}
        if any(key.startswith("HARBOR_") and key not in known for key in env):
            raise ConfigError("Unknown HARBOR_ option; see docs/configuration.md")
        values = {key: env.get("HARBOR_" + key, default) for key, default in DEFAULTS.items()}
        credentials = [secret(env, key) for key in SECRETS[:2]]
        for key, value, minimum in zip(SECRETS[:2], credentials, (16, 32)):
            if not value:
                raise ConfigError(f"HARBOR_{key} is required")
            alphabet = r"[A-Za-z0-9_-]" if key == "S3_ACCESS_KEY_ID" else r"[A-Za-z0-9_+=/-]"
            checked(value, alphabet + rf"{{{minimum},128}}", key)
        root = values["ROOT"]
        if (not root or root.startswith("/") or any(part in ("", ".", "..") for part in root.split("/"))
                or any(ord(char) < 32 or ord(char) == 127 for char in root) or ":" in root or "\\" in root):
            raise ConfigError("HARBOR_ROOT must be a nonempty relative folder without traversal")
        mode = checked(values["STORAGE_MODE"], r"pcloud|config", "STORAGE_MODE")
        hostname = checked(values["PCLOUD_HOSTNAME"], r"api\.pcloud\.com|eapi\.pcloud\.com", "PCLOUD_HOSTNAME")
        token, config_text, config_path = "", "", "/dev/null"
        if mode == "pcloud":
            raw_token = secret(env, "PCLOUD_TOKEN")
            try:
                parsed = json.loads(raw_token)
                if not isinstance(parsed, dict) or not isinstance(parsed.get("access_token"), str) or not parsed["access_token"].strip():
                    raise ValueError
                if parsed.get("token_type", "bearer").lower() != "bearer":
                    raise ValueError
                token = json.dumps(parsed, separators=(",", ":"))
            except (ValueError, AttributeError):
                raise ConfigError("HARBOR_PCLOUD_TOKEN must be rclone's OAuth token JSON with an access_token") from None
            remote = "harbor_pcloud"
            if secret(env, "RCLONE_CONFIG_B64"):
                raise ConfigError("HARBOR_RCLONE_CONFIG_B64 requires HARBOR_STORAGE_MODE=config")
        else:
            remote = checked(values["REMOTE"], r"[A-Za-z][A-Za-z0-9_]{0,62}", "REMOTE")
            encoded = secret(env, "RCLONE_CONFIG_B64")
            explicit_path = env.get("HARBOR_RCLONE_CONFIG_FILE", "")
            if encoded and explicit_path:
                raise ConfigError("Choose HARBOR_RCLONE_CONFIG_B64 or HARBOR_RCLONE_CONFIG_FILE, not both")
            try:
                if encoded:
                    config_text = base64.b64decode(encoded, validate=True).decode("utf-8")
                    text = config_text
                else:
                    config_path = values["RCLONE_CONFIG_FILE"]
                    with open(config_path, "rb") as handle:
                        data = handle.read(SECRET_LIMIT + 1)
                    if len(data) > SECRET_LIMIT:
                        raise ValueError
                    text = data.decode("utf-8")
                config = configparser.ConfigParser(interpolation=None)
                config.read_string(text)
                if not config.has_section(remote) or not config.get(remote, "type", fallback="").strip():
                    raise ValueError
            except (OSError, ValueError, UnicodeError, binascii.Error, configparser.Error):
                raise ConfigError("Cannot load rclone configuration or selected HARBOR_REMOTE") from None
        port = int(checked(values["PORT"], r"[0-9]{1,5}", "PORT"))
        if not 1 <= port <= 65535:
            raise ConfigError("HARBOR_PORT must be between 1 and 65535")
        try:
            ipaddress.IPv4Address(values["BIND_ADDRESS"])
        except ipaddress.AddressValueError:
            raise ConfigError("HARBOR_BIND_ADDRESS must be an IPv4 address") from None
        checked(values["READ_ONLY"], r"true|false", "READ_ONLY")
        buckets = tuple(part.strip() for part in values["BUCKETS"].split(",") if part.strip())
        if len(buckets) > 16 or len(set(buckets)) != len(buckets):
            raise ConfigError("HARBOR_BUCKETS must contain at most 16 distinct names")
        for bucket in buckets:
            checked(bucket, r"[a-z0-9][a-z0-9-]{1,61}[a-z0-9]", "BUCKETS")
            if bucket.startswith(("xn--", "sthree-", "amzn-s3-demo-")) or bucket.endswith(("-s3alias", "--ol-s3", "--x-s3", "--table-s3")):
                raise ConfigError("HARBOR_BUCKETS contains a reserved bucket name")
        checked(values["LOG_LEVEL"], r"ERROR|NOTICE|INFO", "LOG_LEVEL")
        for name in ("DIR_CACHE_TIME", "SERVER_READ_TIMEOUT", "SERVER_WRITE_TIMEOUT", "MULTIPART_EXPIRY"):
            checked(values[name], r"[1-9][0-9]*(ms|s|m|h)", name)
        for name in ("MULTIPART_MAX_UPLOADS", "METADATA_MAX_OBJECTS", "TPSLIMIT"):
            checked(values[name], r"[1-9][0-9]{0,6}", name)
        for name in ("MULTIPART_BUFFER_LIMIT", "MULTIPART_BUFFER_TOTAL", "BUFFER_SIZE"):
            checked(values[name], r"[1-9][0-9]*[KMG]?", name)
        if values["BWLIMIT"]:
            checked(values["BWLIMIT"], r"[1-9][0-9]*[KMG]?", "BWLIMIT")
        for name in ("TEMP_DIR", "CACHE_DIR", "RUNTIME_DIR"):
            if not Path(values[name]).is_absolute() or any(ord(char) < 32 for char in values[name]):
                raise ConfigError(f"HARBOR_{name} must be an absolute filesystem path")
        return cls(access_key=credentials[0], secret_key=credentials[1], token=token,
                   config_text=config_text, config_path=config_path, mode=mode,
                   target=f"{remote}:{root}", pcloud_hostname=hostname, port=port,
                   bind=values["BIND_ADDRESS"], buckets=buckets,
                   read_only=values["READ_ONLY"] == "true", options=values)


@dataclass(frozen=True)
class Plan:
    arguments: tuple[str, ...]
    environment: dict[str, str] = field(repr=False)


def build_plan(settings: Settings, inherited: dict[str, str] | None = None) -> Plan:
    inherited = dict(os.environ) if inherited is None else inherited
    # Ambient rclone flags can enable anonymous/auth-proxy access, RC, or write-back.
    env = {key: value for key, value in inherited.items() if not key.startswith(("RCLONE_", "HARBOR_"))}
    output = io.StringIO()
    csv.writer(output, lineterminator="").writerow([settings.access_key + "," + settings.secret_key])
    env["RCLONE_AUTH_KEY"] = output.getvalue()
    env["TMPDIR"] = settings.options["TEMP_DIR"]
    if settings.mode == "pcloud":
        env.update(RCLONE_CONFIG_HARBOR_PCLOUD_TYPE="pcloud", RCLONE_CONFIG_HARBOR_PCLOUD_TOKEN=settings.token,
                   RCLONE_CONFIG_HARBOR_PCLOUD_HOSTNAME=settings.pcloud_hostname)
    arguments = ["rclone", "serve", "s3", settings.target, "--config", settings.config_path,
                 f"--addr={settings.bind}:{settings.port}", "--vfs-cache-mode=off",
                 "--disable-multipart-streaming=false", "--force-path-style=true", "--rc=false",
                 "--stats=0", "--use-json-log", f"--read-only={str(settings.read_only).lower()}",
                 "--max-header-bytes=16384"]
    flags = {"TEMP_DIR": "temp-dir", "CACHE_DIR": "cache-dir", "LOG_LEVEL": "log-level",
             "DIR_CACHE_TIME": "dir-cache-time", "SERVER_READ_TIMEOUT": "server-read-timeout",
             "SERVER_WRITE_TIMEOUT": "server-write-timeout", "MULTIPART_EXPIRY": "multipart-expiry",
             "MULTIPART_MAX_UPLOADS": "multipart-max-uploads", "MULTIPART_BUFFER_LIMIT": "multipart-streaming-buffer-limit",
             "MULTIPART_BUFFER_TOTAL": "multipart-streaming-buffer-total", "METADATA_MAX_OBJECTS": "metadata-max-objects",
             "BUFFER_SIZE": "buffer-size", "TPSLIMIT": "tpslimit", "BWLIMIT": "bwlimit"}
    arguments += [f"--{flag}={settings.options[key]}" for key, flag in flags.items() if settings.options[key]]
    return Plan(tuple(arguments), env)


def prepare(settings: Settings) -> Settings:
    """Prepare private working directories and optional decoded configuration."""
    for name in ("TEMP_DIR", "CACHE_DIR", "RUNTIME_DIR"):
        Path(settings.options[name]).mkdir(parents=True, exist_ok=True, mode=0o700)
    if settings.config_text:
        from dataclasses import replace
        descriptor, path = tempfile.mkstemp(prefix="rclone-", suffix=".conf", dir=settings.options["RUNTIME_DIR"])
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(settings.config_text)
        settings = replace(settings, config_path=path)
    return settings


def initialize(settings: Settings, plan: Plan) -> None:
    """Create configured buckets before serving; never mutate in read-only mode."""
    if settings.read_only:
        return
    for target in (settings.target, *(settings.target + "/" + bucket for bucket in settings.buckets)):
        try:
            result = subprocess.run(["rclone", "mkdir", target, "--config", settings.config_path,
                                     "--retries=1", "--low-level-retries=1", "--log-level=ERROR"],
                                    env=plan.environment, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                    stderr=subprocess.DEVNULL, timeout=120, check=False)
            if result.returncode:
                raise ConfigError("Storage initialization failed; check provider credentials, region, permissions and connectivity")
        except subprocess.TimeoutExpired:
            raise ConfigError("Storage initialization timed out") from None


def healthcheck(env: dict[str, str] | None = None) -> int:
    """Probe the auth boundary, not provider health; never send any credentials."""
    env = dict(os.environ) if env is None else env
    try:
        port = int(env.get("HARBOR_PORT", "8080"))
        bind = env.get("HARBOR_BIND_ADDRESS", "0.0.0.0")
        host = "127.0.0.1" if bind == "0.0.0.0" else str(ipaddress.IPv4Address(bind))
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(f"http://{host}:{port}/", timeout=3):
            return 1  # Anonymous success is unhealthy.
    except urllib.error.HTTPError as error:
        with error:
            return 0 if error.code == 403 and b"AccessDenied" in error.read(16384) else 1
    except (OSError, ValueError):
        return 1


def main() -> int:
    os.umask(0o077)
    command = sys.argv[1:] or ["serve"]
    if command == ["healthcheck"]:
        return healthcheck()
    if command == ["version"]:
        print(f"Harbor {VERSION}")
        return 0
    if command != ["serve"]:
        print("Usage: python harbor.py [serve|healthcheck|version]", file=sys.stderr)
        return 2
    try:
        settings = Settings.from_env()
        if not shutil.which("rclone"):
            raise ConfigError("rclone is not installed or not on PATH")
        settings = prepare(settings)
        plan = build_plan(settings)
        initialize(settings, plan)
        print(f"Harbor {VERSION}: starting authenticated S3 gateway; VFS write-back disabled", file=sys.stderr, flush=True)
        # Replace Python: rclone receives container termination signals directly.
        os.execvpe(plan.arguments[0], plan.arguments, plan.environment)
    except ConfigError as error:
        print(f"Harbor configuration error: {error}", file=sys.stderr)
        return 2
    except OSError:
        print("Harbor startup failed: check executable, volume paths and permissions", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
