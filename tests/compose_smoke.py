"""Exercise the standalone Compose hardening and default-root volume layout.

Uses only synthetic data and a local alias backend. Reuses an already-built image;
the build declaration is replaced by that image in a temporary Compose copy.
"""
import base64
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
from uuid import uuid4

from integration_s3 import ACCESS, SECRET, ROOT, request


def main():
    image = os.environ.get("HARBOR_TEST_IMAGE", "harbor:test")
    project = "harbor-smoke-" + uuid4().hex[:10]
    with tempfile.TemporaryDirectory(prefix="harbor-compose-") as directory:
        path = Path(directory)
        source = (ROOT / "compose.yaml").read_text()
        assert "    build: .\n" in source
        (path / "compose.yaml").write_text(source.replace("    build: .\n", "    image: " + image + "\n", 1))
        encoded = base64.b64encode(b"[storage]\ntype = alias\nremote = /data/backend\n").decode()
        (path / ".env").write_text("\n".join(("HARBOR_STORAGE_MODE=config", "HARBOR_REMOTE=storage",
                                               "HARBOR_RCLONE_CONFIG_B64=" + encoded,
                                               "HARBOR_S3_ACCESS_KEY_ID=" + ACCESS,
                                               "HARBOR_S3_SECRET_ACCESS_KEY=" + SECRET)) + "\n")
        (path / ".env").chmod(0o600)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        env = dict(os.environ, HOST_PORT=str(port))
        command = ["docker", "compose", "-p", project, "-f", str(path / "compose.yaml")]
        endpoint = f"http://127.0.0.1:{port}"
        try:
            subprocess.run(command + ["up", "-d", "--no-build"], env=env, check=True)
            wait_ready(endpoint)
            assert request(endpoint, "PUT", "/database-backups/persistent.sql", body=b"synthetic persistent backup")[0] == 200
            subprocess.run(command + ["exec", "-T", "harbor", "python", "/app/harbor.py", "healthcheck"], env=env, check=True)
            subprocess.run(command + ["up", "-d", "--no-build", "--force-recreate"], env=env, check=True)
            wait_ready(endpoint)
            assert request(endpoint, "GET", "/database-backups/persistent.sql")[2] == b"synthetic persistent backup"
            print("Compose smoke passed: default root, restricted container, healthcheck, named-volume replacement persistence")
        finally:
            subprocess.run(command + ["down", "--volumes", "--remove-orphans"], env=env, check=True)
            remaining = subprocess.check_output(["docker", "ps", "-aq", "--filter", "label=com.docker.compose.project=" + project], text=True)
            volumes = subprocess.check_output(["docker", "volume", "ls", "-q", "--filter", "label=com.docker.compose.project=" + project], text=True)
            assert not remaining.strip() and not volumes.strip(), "Compose test resources were not cleaned up"


def wait_ready(endpoint):
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        try:
            if request(endpoint, "GET", signed=False)[0] == 403:
                return
        except OSError:
            pass
        time.sleep(0.1)
    raise AssertionError("Compose gateway did not become ready")


if __name__ == "__main__":
    main()
