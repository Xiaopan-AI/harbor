# Deployment

Harbor is an experimental single-instance gateway. This guide describes deployment configuration; it is not evidence of a tested live pCloud backup or database restore. Use a dedicated hostname, for example `backups.example.com`, **not a URL subdirectory**.

## Storage layout

These are paths **inside the container**, not host paths:

| Container path | Setting | Writes / reads | Purpose | Persistent volume? |
| --- | --- | --- | --- | --- |
| `/data/tmp` | `HARBOR_TEMP_DIR` | writes / reads | Multipart staging and temporary transfers | Dedicated disk-backed working space recommended; staging is not a recoverable backup queue. |
| `/data/cache` | `HARBOR_CACHE_DIR` | writes / reads | Rclone cache files | Can share the `/data` working volume; VFS write-back is disabled. |
| `/run/harbor` | `HARBOR_RUNTIME_DIR` | writes / reads | Private decoded config, only in base64 config mode | No. Small tmpfs recommended; configuration is re-seeded on restart. |
| `/config/rclone` | `HARBOR_RCLONE_CONFIG_FILE` | reads, backend-dependent writes | Optional operator-supplied generic config | Only for mounted-config mode; keep writable if the backend needs credential refresh. |

Built-in pCloud mode has **no durable local application database or credential file**. Completed backup data lives on pCloud. A persistent `/data` volume provides working capacity, not a guarantee that interrupted uploads can resume. Do not mount `/app` or put your spool in a small memory-backed `/run` mount.

For pCloud multipart uploads the complete object is staged locally before upload to pCloud. Budget disk for the largest simultaneous objects plus headroom. The default multipart limit is four; plain PUT requests are a separate workload. A persistent volume does not automatically impose a disk-size limit or supply additional physical capacity.

## Docker Compose

1. Clone the repository and check out the release/commit you intend to run.
2. Copy `.env.example` to `.env`, restrict it to your account, and fill in the three required secrets and pCloud region. Keep JSON in single quotes in `.env`.
3. Review working-disk capacity and the resource limits in `compose.yaml`.
4. Start and inspect:

```sh
cp .env.example .env
chmod 600 .env
# Edit .env privately before continuing.
docker compose up -d --build
docker compose ps
docker compose logs --tail=50 harbor
docker compose exec harbor python /app/harbor.py healthcheck
```

The default port is published only to **127.0.0.1**. This is suitable for a host TLS proxy or local testing, not access from another server. For a containerized proxy, attach Harbor and the proxy to a shared private Docker network and route to `harbor:8080`; do not point the proxy at its own localhost.

The supplied Compose file uses a read-only root filesystem, drops Linux capabilities, enables no-new-privileges, limits resources, and mounts `/data` plus `/run`. It runs one replica. The process inside the image runs as root for volume compatibility; it does not need privileged mode, FUSE, host networking, or the Docker socket. You can use a non-root UID if all writable paths have appropriate permissions.

## Coolify: Dockerfile application

1. Create an application from the repository. While staging the initial PR, select its feature branch; do not assume `main` contains the application.
2. Choose the **Dockerfile** build pack, repository root as the build context, and `/Dockerfile` as the Dockerfile.
3. Set runtime variables `HARBOR_S3_ACCESS_KEY_ID`, `HARBOR_S3_SECRET_ACCESS_KEY`, `HARBOR_PCLOUD_TOKEN`, and the correct `HARBOR_PCLOUD_HOSTNAME`. Leave the other defaults unless needed. Do not expose them as build arguments.
4. Add persistent working storage at `/data` on a disk large enough for your backups. Optionally mount `/run` as a small tmpfs if your deployment supports it.
5. Route a dedicated HTTPS hostname to container port **8080**. Do not strip prefixes, rewrite object paths/query strings, or replace the signed Host/Authorization headers.
6. Use the image's Docker healthcheck. If you separately configure an HTTP healthcheck, unauthenticated `GET /` is expected to return **403**, not 200; configure its expected status accordingly. There is intentionally no unauthenticated `/healthz` route inside the S3 object namespace.
7. Set proxy upload/body limits and read/write/idle timeouts for your largest backup, including the final pCloud transfer. Keep one instance and avoid replacement during uploads.
8. Deploy, inspect logs/health, then run the acceptance checklist below. A green healthcheck proves the auth boundary is listening, **not** that pCloud is reachable.

No live Coolify resource is created by cloning or building this repository.

## Dokploy: Dockerfile application

1. Add an application from this repository and select the intended branch/commit.
2. Select a Dockerfile build using the repository root and `Dockerfile`.
3. Add the same required **runtime** secrets and region settings as above.
4. Add disk-backed working storage mounted at `/data`.
5. Add a dedicated domain with HTTPS routing to port **8080**. Keep the full S3 path, query string, Host and Authorization intact. Do not add a browser-login/basic-auth middleware in front of the endpoint.
6. Retain the Docker healthcheck and configure proxy size/timeouts for large transfers. If using an HTTP check instead, expect unauthenticated `GET /` to return 403.
7. Keep one replica, deploy, then verify an actual upload and download. Do not change or delete another application's existing S3 destination until Harbor has passed a restore test.

For platform-managed Compose, adapt the standalone example to your platform's environment-file handling and proxy network. The Dockerfile application path above avoids assumptions about how each platform materializes `.env`.

## Configure backup clients

Use these values in the backup tool's S3 destination:

| Field | Value |
| --- | --- |
| Endpoint | Your dedicated `https://backups.example.com` hostname |
| Access key / secret key | Harbor's S3 credentials, not the pCloud token |
| Region | `us-east-1` as the client signing region; this is unrelated to pCloud's US/EU region |
| Bucket | `database-backups` unless changed |
| Path style | Enabled |
| Prefix | Optional per-project prefix, such as `production/postgres` |

The default physical layout is `pCloud / Backups / database-backups / <object-key>`. Harbor initializes the root/bucket before serving, so clients that require a pre-existing bucket can validate it. Additional buckets share the same credential scope. Exact Coolify/Dokploy versions still need live verification.

## Acceptance checklist

- [ ] Anonymous and wrong-key requests fail.
- [ ] Destination validation and `ListObjectsV2` work from the real backup client.
- [ ] A small upload can be downloaded with the same checksum.
- [ ] A representative large backup exercises multipart uploads and fits within working disk.
- [ ] The completed file is visible through an independent pCloud read.
- [ ] An acknowledged object can be downloaded after replacing/restarting the gateway.
- [ ] A database can be restored into an isolated disposable instance.
- [ ] Failed/late/missing backup alerts and disk/quota alerts work.
- [ ] Retention deletes only the intended backups; an independent recovery copy exists.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Configuration error before startup | Required variables, credential lengths, token JSON, spelling of `HARBOR_` variables, mutually exclusive `_FILE` settings. Error output deliberately omits secret values. |
| Provider initialization failure | pCloud token validity, US/EU hostname, connectivity, provider capacity and write permissions. Startup probes suppress raw provider diagnostics to avoid leaking credentials. |
| Healthy container but failed backup | Health is liveness/auth-boundary only. Check client requests, provider connectivity/quota, disk capacity and alerting. |
| Signature mismatch | Path-style mode, region, clock synchronization and whether the proxy changed signed headers, path encoding or query parameters. |
| Container fails platform healthcheck | The S3 root returns 403 without credentials. Use Docker healthcheck or explicitly expect 403; confirm port settings. |
| Large upload times out | Proxy/body limits, both gateway timeouts, client multipart concurrency, available disk, and pCloud throughput. Increase settings based on measurements. |
| Disk fills despite caching being off | pCloud multipart staging still needs disk. Lower client concurrency, stagger jobs and provide more working capacity. No automatic filesystem quota is installed. |
| Read-only multipart request returns a server error | Upstream can accept initiation but reject the part write as read-only. Verify stored data is unchanged; read-only mode is not an IAM policy engine. |
| External changes do not immediately appear | Wait for `HARBOR_DIR_CACHE_TIME`; avoid multiple writers sharing the namespace. |
| Files with `.rclone_temp_` prefixes remain | Interrupted uploads can leave upstream temporary objects. Inspect with a trusted direct rclone connection and follow upstream's age-based cleanup guidance. Never delete possibly active uploads. |

## Updates and recovery

Pin the source commit you deploy. Rclone and Python image digests are pinned in the Dockerfile; review and test dependency updates rather than switching blindly to `latest`. Stop accepting new jobs and wait for active uploads before replacing the container. Incomplete multipart sessions are not guaranteed to survive a restart.

To rebuild the gateway elsewhere you need the chosen source revision, the provider authorization/configuration, the root path, and the client credentials. To decrypt backups you additionally need their encryption keys. Keep these independently recoverable—not only on the server whose databases you are backing up. Practice restoration without relying on the original Coolify/Dokploy panel.
