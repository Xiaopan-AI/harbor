# Deployment

Harbor runs as three pieces: the **web** application, the **gateway** application, and a **Postgres** database. Web and gateway are each built from their own Dockerfile, so any platform that builds a Dockerfile from a Git repository works; there is no Compose file, and both applications can do rolling updates.

For a complete, tested walkthrough on Coolify, including an acceptance checklist, follow [staging-coolify.md](staging-coolify.md). This page covers what differs in production and how to run it over time. Every variable is described in [configuration.md](configuration.md).

```text
browser    ──► harbr.one     ──► web      (web/Dockerfile, port 3000) ──► Postgres
S3 client  ──► s3.harbr.one  ──► gateway  (gateway/Dockerfile, port 8080) ──► storage provider
                                  ▲  port 8090: private admin listener, web → gateway only
```

## Build settings

| | Web | Gateway |
| --- | --- | --- |
| Build context (base directory) | `/web` | `/gateway` |
| Dockerfile | `Dockerfile` in that directory | `Dockerfile` in that directory |
| Port | 3000 | 8080 |
| Volume | none | `/data` (upload working space) |
| Replicas | 1 or more | **exactly 1** |
| Stop grace period | default | at least 120 seconds |

There is no Dockerfile at the repository root; a build that fails with `open Dockerfile: no such file or directory` has the wrong base directory.

The web image build only builds. The type check and unit tests run in CI on every pull request and on pushes to `staging` and `main`, so merge only when CI passes. The web container applies database migrations before it starts serving, so a rolling update brings its schema change with it. During the rollover the old version runs against the new schema, so a migration must not remove or rename anything the previous version still uses. The migrations so far only add.

## Production checklist

Start from a working staging setup, then for production:

1. **Fresh secrets.** Generate a new gateway key pair, internal token and cookie secret. Never reuse staging's.
2. **Own storage root.** Set `HARBOR_ROOT` to a folder no other environment uses, ideally in a storage account used only by Harbor.
3. **Own database.** A separate Postgres database, not publicly reachable.
4. **Hostnames.** `APP_URL=https://harbr.one`, `S3_ENDPOINT=https://s3.harbr.one`, and matching redirect URIs in Logto (`https://harbr.one/callback`, `https://harbr.one/`). `APP_URL` is also the canonical address in page metadata and the sitemap.
5. **Search indexing and analytics.** Set `PUBLIC_INDEXING=true` and `GTM_ID` on production only. Leave it unset everywhere else, so staging stays out of search results.
6. **Billing and admin.** Run `scripts/stripe-setup.mts` with the **live** Stripe key, add the live webhook endpoint, and set the `STRIPE_*` variables and `SUPERADMIN_ACCOUNT` (see [configuration.md](configuration.md#billing-stripe)). Staging keeps sandbox keys.
7. **Proxy for the S3 hostname.** No body size limit, no request buffering, no path or header rewriting, read and write timeouts of at least one hour. On Traefik v3, raise the entry point's `respondingTimeouts.readTimeout` (60 seconds by default). Never give port 8090 a domain.
8. **Container hardening.** Run both containers with `--cap-drop=ALL --security-opt=no-new-privileges` and memory and PID limits; both images already run as an unprivileged user.
9. **Scheduled task** on the web application every 5 minutes (see [configuration.md](configuration.md#scheduled-usage-measurement)).
10. **Backups** as below, and one rehearsed restore, before inviting anyone.
11. **Acceptance.** Run the checklist from [staging-coolify.md](staging-coolify.md#7-acceptance-checklist) against production with a test account, including a real backup and restore from your backup tool.

## Backups and recovery

Two things are needed to read any stored file, and losing either one is permanent:

| What | Why | How |
| --- | --- | --- |
| Postgres database | Holds each account's wrapped storage passwords and keys | Scheduled database backups to a destination that is **not** Harbor |
| Gateway private key | Unwraps them | Stored offline (password manager or sealed storage), never on Harbor |

The stored files themselves are a single copy at the storage provider. Harbor does not replicate them; say so to users, or add a second copy at the provider level.

Recovery drill: on a fresh host, restore the database, deploy both applications with the same gateway key and `HARBOR_ROOT`, and download an existing object with an existing key.

## Updating

- **Web** rolls over cleanly.
- **Gateway:** on stop it refuses new connections and lets requests in flight finish for up to 100 seconds. rclone keeps multipart upload state in memory, so a multipart upload in progress fails and the client resends the file. Update the gateway at quiet times.
- When a change touches both applications, read its pull request for the order; by default deploy web first.

## Monitoring

Each container has a health check (`/api/health` on web; the gateway checks that rclone is up and refuses anonymous requests). Also watch:

- the scheduled task's output (`failed` above 0 means measurements are not landing),
- free space on the gateway's `/data` volume (uploads are refused below `HARBOR_MIN_FREE_DISK_MB`),
- free space and token validity at the storage provider,
- the gateway's logs for 503 responses, which mean it cannot reach web.

## Operating limits

- **One gateway replica.** Multipart state and listing caches live in one process.
- **Shared provider rate limit.** All accounts share `HARBOR_TPSLIMIT` calls per second to the storage provider.
- **Working disk.** pCloud needs an object's size before upload, so multipart uploads are spooled whole to `/data` first. Size the volume for the largest simultaneous uploads with headroom.
- **Provider plan size.** A pCloud plan caps total storage; track allocations against it.
