"""Real SigV4 requests against Harbor + rclone, using an isolated local backend.

Run natively with rclone on PATH, or set HARBOR_TEST_IMAGE to test the built image.
No cloud credentials, production files, external service, or browser is used.
"""
import base64
from datetime import datetime, timezone
import hashlib
import hmac
import http.client
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from urllib.parse import quote, urlencode, urlsplit
from uuid import uuid4
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
ACCESS = "synthetic-access-key"
SECRET = "synthetic-secret-for-local-tests-only-12345"


def request(endpoint, method, path="/", query=None, body=b"", signed=True, secret=SECRET, extra_headers=None):
    url = urlsplit(endpoint)
    canonical_path = quote(path, safe="/-_.~")
    query_string = urlencode(sorted((query or {}).items()), quote_via=quote)
    headers = {"host": url.netloc}
    headers.update(extra_headers or {})
    if signed:
        date = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        digest = hashlib.sha256(body).hexdigest()
        headers.update({"x-amz-date": date, "x-amz-content-sha256": digest})
        names = ";".join(sorted(headers))
        canonical_headers = "".join(key + ":" + headers[key].strip() + "\n" for key in sorted(headers))
        canonical = "\n".join((method, canonical_path, query_string, canonical_headers, names, digest))
        scope = date[:8] + "/us-east-1/s3/aws4_request"
        text = "AWS4-HMAC-SHA256\n" + date + "\n" + scope + "\n" + hashlib.sha256(canonical.encode()).hexdigest()
        key = ("AWS4" + secret).encode()
        for value in (date[:8], "us-east-1", "s3", "aws4_request"):
            key = hmac.new(key, value.encode(), hashlib.sha256).digest()
        signature = hmac.new(key, text.encode(), hashlib.sha256).hexdigest()
        headers["authorization"] = f"AWS4-HMAC-SHA256 Credential={ACCESS}/{scope}, SignedHeaders={names}, Signature={signature}"
    connection = http.client.HTTPConnection(url.hostname, url.port, timeout=30)
    try:
        connection.request(method, canonical_path + ("?" + query_string if query_string else ""), body, headers)
        response = connection.getresponse()
        return response.status, {key.lower(): value for key, value in response.getheaders()}, response.read()
    finally:
        connection.close()


def xml_value(data, name):
    for node in ET.fromstring(data).iter():
        if node.tag.split("}")[-1] == name:
            return node.text
    raise AssertionError(f"Missing XML element {name}")


class Gateway:
    def __init__(self, directory, read_only=False):
        self.directory = Path(directory)
        self.image = os.environ.get("HARBOR_TEST_IMAGE")
        self.name = "harbor-test-" + uuid4().hex[:12]
        self.process = None
        self.log = None
        base = "/test" if self.image else str(self.directory)
        self.env = {key: value for key, value in os.environ.items() if not key.startswith(("HARBOR_", "RCLONE_"))}
        self.env.update(HARBOR_STORAGE_MODE="config", HARBOR_REMOTE="storage", HARBOR_READ_ONLY=str(read_only).lower(),
                        HARBOR_S3_ACCESS_KEY_ID=ACCESS, HARBOR_S3_SECRET_ACCESS_KEY=SECRET,
                        HARBOR_RCLONE_CONFIG_B64=base64.b64encode(f"[storage]\ntype = alias\nremote = {base}/backend\n".encode()).decode(),
                        HARBOR_TEMP_DIR=base + "/spool", HARBOR_CACHE_DIR=base + "/cache",
                        HARBOR_RUNTIME_DIR="/run/harbor" if self.image else base + "/runtime",
                        HARBOR_TPSLIMIT="1000")
        # Seed explicitly synthetic data outside the exported root to check scoping.
        (self.directory / "backend" / "Backups" / "database-backups").mkdir(parents=True, exist_ok=True)
        (self.directory / "backend" / "private.txt").write_text("outside exported root")

    def start(self):
        if self.image:
            arguments = ["docker", "run", "--detach", "--name", self.name,
                         "--user", f"{os.getuid()}:{os.getgid()}", "--read-only", "--cap-drop=ALL",
                         "--security-opt=no-new-privileges:true", "--tmpfs",
                         f"/run:rw,nosuid,nodev,noexec,size=8m,uid={os.getuid()},gid={os.getgid()},mode=0700",
                         "--mount", f"type=bind,source={self.directory},target=/test", "-p", "127.0.0.1::8080"]
            for key in self.env:
                if key.startswith("HARBOR_"):
                    arguments += ["-e", key]
            subprocess.run(arguments + [self.image], env=self.env, capture_output=True, check=True)
            mapped = subprocess.check_output(["docker", "port", self.name, "8080/tcp"], text=True).strip()
            self.endpoint = "http://" + mapped
        else:
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            self.env.update(HARBOR_BIND_ADDRESS="127.0.0.1", HARBOR_PORT=str(port))
            self.endpoint = f"http://127.0.0.1:{port}"
            self.log = open(self.directory / "gateway.log", "ab")
            self.process = subprocess.Popen([sys.executable, str(ROOT / "harbor.py")], env=self.env,
                                            stdin=subprocess.DEVNULL, stdout=self.log, stderr=self.log)
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            try:
                status, _, _ = request(self.endpoint, "GET", signed=False)
                if status == 403:
                    return self
            except (OSError, http.client.HTTPException):
                pass
            if self.process is not None and self.process.poll() is not None:
                break
            time.sleep(0.1)
        logs = self.logs()
        self.stop()
        raise AssertionError("Gateway did not reach authenticated readiness:\n" + logs)

    def logs(self):
        if self.image:
            return subprocess.check_output(["docker", "logs", self.name], stderr=subprocess.STDOUT, text=True)
        return (self.directory / "gateway.log").read_text()

    def stop(self):
        if self.image:
            subprocess.run(["docker", "rm", "-f", self.name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        if self.process is not None:
            if self.process.poll() is None:
                self.process.terminate()
            try:
                self.process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=5)
            self.process = None
        if self.log is not None:
            self.log.close()
            self.log = None

    def health(self):
        if self.image:
            return subprocess.run(["docker", "exec", self.name, "python", "/app/harbor.py", "healthcheck"], check=False).returncode
        return subprocess.run([sys.executable, str(ROOT / "harbor.py"), "healthcheck"], env=self.env, check=False).returncode


class IntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(prefix="harbor-integration-")
        cls.addClassCleanup(cls.temporary.cleanup)
        cls.gateway = Gateway(cls.temporary.name)
        cls.addClassCleanup(cls.gateway.stop)
        cls.gateway.start()

    def path(self):
        return "/database-backups/" + uuid4().hex + ".sql.gz"

    def test_signed_bucket_listing_and_root_scope(self):
        status, _, data = request(self.gateway.endpoint, "GET")
        self.assertEqual(status, 200, data)
        self.assertIn(b"database-backups", data)
        self.assertNotIn(b"private.txt", data)

    def test_unsigned_and_bad_signature_requests_cannot_write(self):
        path = self.path()
        for signed, key in ((False, SECRET), (True, "wrong-secret")):
            for method in ("GET", "PUT", "DELETE"):
                status, _, _ = request(self.gateway.endpoint, method, path, body=b"denied" if method == "PUT" else b"", signed=signed, secret=key)
                self.assertEqual(status, 403)
        self.assertEqual(request(self.gateway.endpoint, "HEAD", path)[0], 404)

    def test_put_get_head_range_list_v2_delete(self):
        path = self.path()
        payload = b"synthetic database backup, not production data\n" * 100
        self.assertEqual(request(self.gateway.endpoint, "PUT", path, body=payload)[0], 200)
        status, headers, data = request(self.gateway.endpoint, "HEAD", path)
        self.assertEqual(status, 200)
        self.assertEqual(int(headers["content-length"]), len(payload))
        self.assertEqual(request(self.gateway.endpoint, "GET", path)[2], payload)
        status, _, data = request(self.gateway.endpoint, "GET", path, extra_headers={"range": "bytes=10-19"})
        self.assertEqual(status, 206)
        self.assertEqual(data, payload[10:20])
        status, _, data = request(self.gateway.endpoint, "GET", "/database-backups", {"list-type": "2", "prefix": path.split("/")[-1]})
        self.assertEqual(status, 200, data)
        self.assertIn(path.split("/")[-1].encode(), data)
        self.assertEqual(request(self.gateway.endpoint, "DELETE", path)[0], 204)
        self.assertEqual(request(self.gateway.endpoint, "GET", path)[0], 404)

    def test_multipart_roundtrip(self):
        path = self.path()
        status, _, data = request(self.gateway.endpoint, "POST", path, {"uploads": ""})
        self.assertEqual(status, 200, data)
        upload = xml_value(data, "UploadId")
        parts = [b"A" * (5 * 1024 * 1024), b"B" * 65537]
        etags = []
        for number, part in enumerate(parts, 1):
            status, headers, data = request(self.gateway.endpoint, "PUT", path, {"partNumber": str(number), "uploadId": upload}, part)
            self.assertEqual(status, 200, data)
            etags.append(headers["etag"])
        complete = ET.Element("CompleteMultipartUpload")
        for number, etag in enumerate(etags, 1):
            node = ET.SubElement(complete, "Part")
            ET.SubElement(node, "PartNumber").text = str(number)
            ET.SubElement(node, "ETag").text = etag
        status, _, data = request(self.gateway.endpoint, "POST", path, {"uploadId": upload}, ET.tostring(complete))
        self.assertEqual(status, 200, data)
        self.assertNotIn(b"<Error>", data)
        downloaded = request(self.gateway.endpoint, "GET", path)[2]
        self.assertEqual(hashlib.sha256(downloaded).digest(), hashlib.sha256(b"".join(parts)).digest())

    def test_aborted_multipart_preserves_previous_object(self):
        path = self.path()
        original = b"previous complete backup"
        self.assertEqual(request(self.gateway.endpoint, "PUT", path, body=original)[0], 200)
        status, _, data = request(self.gateway.endpoint, "POST", path, {"uploads": ""})
        self.assertEqual(status, 200, data)
        upload = xml_value(data, "UploadId")
        self.assertEqual(request(self.gateway.endpoint, "PUT", path, {"partNumber": "1", "uploadId": upload}, b"incomplete")[0], 200)
        self.assertEqual(request(self.gateway.endpoint, "DELETE", path, {"uploadId": upload})[0], 204)
        self.assertEqual(request(self.gateway.endpoint, "GET", path)[2], original)

    def test_healthcheck_and_secret_free_logs(self):
        self.assertEqual(self.gateway.health(), 0)
        logs = self.gateway.logs()
        self.assertNotIn(SECRET, logs)
        self.assertNotIn(self.gateway.env["HARBOR_RCLONE_CONFIG_B64"], logs)

    def test_restart_preserves_completed_objects(self):
        path = self.path()
        original = b"survives a gateway replacement"
        self.assertEqual(request(self.gateway.endpoint, "PUT", path, body=original)[0], 200)
        self.gateway.stop()
        self.gateway.start()
        self.assertEqual(request(self.gateway.endpoint, "GET", path)[2], original)

    def test_rclone_client_put_get(self):
        path = "database-backups/cli-" + uuid4().hex + ".sql"
        payload = b"synthetic backup from an independent rclone S3 client\n"
        env = {key: value for key, value in os.environ.items() if not key.startswith(("HARBOR_", "RCLONE_"))}
        env.update(RCLONE_CONFIG_CLIENT_TYPE="s3", RCLONE_CONFIG_CLIENT_PROVIDER="Rclone",
                   RCLONE_CONFIG_CLIENT_ACCESS_KEY_ID=ACCESS, RCLONE_CONFIG_CLIENT_SECRET_ACCESS_KEY=SECRET,
                   RCLONE_CONFIG_CLIENT_ENDPOINT="http://127.0.0.1:8080" if self.gateway.image else self.gateway.endpoint,
                   RCLONE_CONFIG_CLIENT_REGION="us-east-1", RCLONE_CONFIG_CLIENT_FORCE_PATH_STYLE="true")
        prefix = ["rclone"]
        if self.gateway.image:
            prefix = ["docker", "run", "--rm", "-i", "--network", "container:" + self.gateway.name, "--entrypoint", "rclone"]
            for key in env:
                if key.startswith("RCLONE_CONFIG_CLIENT_"):
                    prefix += ["-e", key]
            prefix.append(self.gateway.image)
        uploaded = subprocess.run(prefix + ["rcat", "client:" + path, "--size", str(len(payload)), "--config", "/dev/null"],
                                  input=payload, capture_output=True, env=env, timeout=30, check=False)
        self.assertEqual(uploaded.returncode, 0, uploaded.stderr.decode())
        downloaded = subprocess.run(prefix + ["cat", "client:" + path, "--config", "/dev/null"],
                                    capture_output=True, env=env, timeout=30, check=False)
        self.assertEqual(downloaded.returncode, 0, downloaded.stderr.decode())
        self.assertEqual(downloaded.stdout, payload)

    def test_read_only_denies_mutations(self):
        with tempfile.TemporaryDirectory(prefix="harbor-readonly-") as directory:
            gateway = Gateway(directory, read_only=True)
            existing = Path(directory) / "backend/Backups/database-backups/existing.sql"
            existing.write_bytes(b"existing backup")
            try:
                gateway.start()
                self.assertEqual(request(gateway.endpoint, "GET", "/database-backups/existing.sql")[2], b"existing backup")
                for method in ("PUT", "DELETE"):
                    status, _, _ = request(gateway.endpoint, method, "/database-backups/existing.sql", body=b"changed" if method == "PUT" else b"")
                    self.assertGreaterEqual(status, 400)
                status, _, data = request(gateway.endpoint, "POST", "/database-backups/existing.sql", {"uploads": ""})
                # Rclone can admit initiation in read-only mode, but part writes fail.
                if status == 200:
                    upload = xml_value(data, "UploadId")
                    status, _, _ = request(gateway.endpoint, "PUT", "/database-backups/existing.sql",
                                           {"partNumber": "1", "uploadId": upload}, b"changed")
                    self.assertGreaterEqual(status, 400)
                    request(gateway.endpoint, "DELETE", "/database-backups/existing.sql", {"uploadId": upload})
                self.assertEqual(existing.read_bytes(), b"existing backup")
            finally:
                gateway.stop()


if __name__ == "__main__":
    unittest.main(verbosity=2)
