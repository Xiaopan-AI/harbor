# Harbor

**Your cloud storage. One S3-compatible endpoint.**

Harbor is an open-source, self-hosted gateway for sending backups to the cloud storage you already own. It wraps [rclone](https://rclone.org/)'s S3 server with explicit configuration, required credentials, and deployment defaults for pCloud.

A project by [Xiaopan AI](https://www.xiaopan.ai). Licensed under [MIT](LICENSE).

> **Rewrite in progress.** Harbor is being rebuilt as a multi-user service (per-user access keys, isolated and encrypted storage, a web dashboard). The single-tenant launcher described below has been replaced by `gateway/`; the rest of this page and `docs/` still describe the old launcher and will be rewritten before the next release.

> **Experimental.** Rclone labels `serve s3` experimental, and Harbor inherits its limitations. Local S3/image integration tests do not prove live pCloud connectivity, compatibility with your installed backup clients, or a successful database restore. Pilot it before trusting it with important data; keep an independent recovery copy.

## Why Harbor?

Many backup tools can write to an S3-compatible destination. Your existing cloud storage may not offer one. Harbor connects the two without requiring each tool to support pCloud directly.

```text
Coolify / Dokploy / backup clients
                │
        S3 API over HTTPS
                │
       Your TLS reverse proxy
                │
       Harbor → rclone serve s3
                │
      pCloud / Backups / <bucket>
```

Harbor is a gateway—not a database backup engine, a storage provider, or a complete implementation of Amazon S3. It has no admin UI and needs no FUSE mount or privileged container.

## What's included

- Required S3 Signature V4 credentials, separate from pCloud authorization.
- A pCloud-backed endpoint under `Backups` by default, with a configurable root.
- A pre-created `database-backups` bucket by default; configurable bucket initialization.
- US/EU pCloud API selection and mounted-secret alternatives.
- Generic rclone configuration mode for other backends, including `crypt`.
- Dockerfile and hardened standalone Docker Compose example.
- Configurable transfer timeouts, multipart resource budgets, logging and bandwidth.
- VFS write-back disabled so success is not merely acknowledgement of a local write-back cache.
- Configuration tests and real local S3 integration tests against the built image.

The runtime uses Python's standard library and a pinned rclone binary. The launcher replaces itself with rclone, so the gateway receives container signals directly.

## Quick start

You need Docker/Compose, a pCloud account, its rclone OAuth token, and enough local working disk for uploads.

1. Clone this repository and choose the source revision you want to run.
2. Copy `.env.example` to `.env` and restrict access with `chmod 600 .env`.
3. Set `HARBOR_S3_ACCESS_KEY_ID`, `HARBOR_S3_SECRET_ACCESS_KEY`, and `HARBOR_PCLOUD_TOKEN`. Use randomly generated gateway credentials, not your pCloud password. The token must be the full JSON from rclone's authorization flow.
4. Set `HARBOR_PCLOUD_HOSTNAME=eapi.pcloud.com` for EU accounts; US accounts use the default `api.pcloud.com`.
5. Run:

```sh
docker compose up -d --build
docker compose ps
docker compose exec harbor python /app/harbor.py healthcheck
```

The example publishes **127.0.0.1:8080 only**. For remote backup clients, configure a trusted HTTPS reverse proxy and restrict access where practical. Never expose the internal HTTP port directly to the internet. There is no native TLS listener or automatic certificate management in Harbor.

Start with the [deployment guide](docs/deployment.md) for full Docker, Coolify and Dokploy instructions, storage mounts, proxy settings and the acceptance checklist. See [configuration](docs/configuration.md) for authorization, every variable, mounted secrets and generic backends.

## Backup client settings

| Setting | Default / example |
| --- | --- |
| Endpoint | Your dedicated HTTPS hostname, e.g. `https://backups.example.com` |
| Access key / secret | Your Harbor S3 credentials |
| Region | `us-east-1` for S3 signing; separate from pCloud's region |
| Bucket | `database-backups` |
| Path-style addressing | Enabled |
| Optional prefix | `production/postgres` |

An object stored as `database-backups/production/postgres/dump.sql.gz` lands under `Backups/database-backups/production/postgres/dump.sql.gz` in the built-in pCloud mode.

Use a dedicated hostname at the URL root. Do not put a browser-login gateway in front of S3 or let a proxy rewrite signed paths/headers. Test your actual Coolify/Dokploy version before changing production backup destinations.

## Before you rely on it

**Working disk matters.** PCloud requires an upload's size in advance. Rclone spools multipart uploads to local disk before completing the transfer to pCloud, even with VFS caching off. Size the working disk for the largest simultaneous uploads, plus headroom—not for your entire historical archive. The `/data` volume is working space, not a guaranteed resumable queue.

**Compatibility has boundaries.** Do not assume versioning, Object Lock, lifecycle policies, persistent object metadata, AWS-style multipart ETags, per-client bucket policies or multi-replica coordination. The configured root confines the exported namespace, not the permissions of a stolen pCloud token.

**Health is not backup success.** The built-in healthcheck verifies that the endpoint is listening and rejects anonymous access. It does not continuously test pCloud. Monitor backup freshness, failures, disk capacity and provider quota separately.

**Prove recovery.** Upload a representative large backup, independently verify it in pCloud, download it after a gateway replacement, compare checksums, and restore the database into an isolated instance. Encrypt sensitive backups and keep encryption keys independently accessible.

Read [SECURITY.md](SECURITY.md) for the threat model and operating boundaries. No retention scheduler, monitoring service, or guarantee of recovery is bundled.

## Development and contributions

```sh
python3 -m unittest discover -s tests -v
# Requires the pinned rclone on PATH; uses an isolated local backend.
python3 tests/integration_s3.py

# Exercise the real production image, not just the launcher source.
docker build -t harbor:test .
HARBOR_TEST_IMAGE=harbor:test python3 tests/integration_s3.py
```

The tests use synthetic data and credentials. They do not connect to pCloud or launch a browser. See [CONTRIBUTING.md](CONTRIBUTING.md).

Issues and focused PRs are welcome. Never include tokens, S3 secrets, database dumps or private backup filenames. Report suspected vulnerabilities privately to **hello@xiaopan.ai**.

## Acknowledgements

Harbor builds on the [rclone](https://rclone.org/) community's work. See [third-party notices](THIRD_PARTY_NOTICES.md). Dependencies retain their own licenses. Harbor is an independent Xiaopan AI project, not an official pCloud product.
