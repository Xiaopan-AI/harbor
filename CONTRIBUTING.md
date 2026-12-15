# Contributing to Harbor

Small, focused contributions are welcome. Open an issue for a substantial design change before implementing it. Keep provider/client credentials, real database dumps and personal backup filenames out of contributions.

## Development

Harbor's launcher and tests use Python's standard library; no pip installation is required. Production uses Python 3.13 and rclone 1.76.1. Install rclone separately for native integration tests, or test the Docker image.

```sh
python3 -m unittest discover -s tests -v
python3 tests/integration_s3.py

docker build -t harbor:test .
HARBOR_TEST_IMAGE=harbor:test python3 tests/integration_s3.py
HARBOR_TEST_IMAGE=harbor:test python3 tests/compose_smoke.py
```

Integration tests launch a real gateway on loopback, use synthetic SigV4 credentials and an isolated local rclone backend, exercise multipart transfers, and remove their test containers/processes. They do not use pCloud, a browser or production data. Use an environment where Docker is available for image checks. Python's temporary-directory API respects `TMPDIR`.

Before a pull request:

- Add a regression test before changing a behavior; run it against the old behavior to confirm it fails.
- Run unit tests and real image integration tests.
- Keep credentials out of logs, process arguments, build layers and Git.
- Document every runtime configuration change in `.env.example` and `docs/configuration.md`.
- Update storage/security instructions if writes, durability or exposure change.
- Run `git diff --check` and review the complete diff.
- State what was tested locally and what still needs live-provider verification.

Please use descriptive Conventional Commit titles such as `fix: reject malformed storage roots`. Contributions are made under the project's MIT License; upstream dependencies retain their own terms.
