<div align="center">

<img src="web/public/brand/harbr-icon-192.png" alt="" width="96" height="96">

# harbr.one

**Simple S3-compatible storage for your backups. Set it up once and forget it.**

[![CI](https://github.com/Xiaopan-AI/harbor/actions/workflows/ci.yml/badge.svg)](https://github.com/Xiaopan-AI/harbor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[Hosted service](https://harbr.one) · [Self-hosting](#self-hosting) · [Docs](docs/) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

</div>

---

harbr.one is a multi-user S3 endpoint built for backups. Point Coolify, Dokploy or any app with S3 backups built in at it, and each account gets its own isolated, encrypted storage, as many access keys as it needs, and a small dashboard. Under the hood it runs [rclone](https://rclone.org/) over a cloud drive (pCloud today; the backend is swappable).

This repository is the whole service: run it yourself, or use the hosted version at [harbr.one](https://harbr.one).

> [!NOTE]
> harbr.one is young and invite-only. Test a full backup **and** a restore with your own tools before relying on it, and keep a second copy of anything you cannot afford to lose.

## Features

- **Works with what you already use.** Coolify, Dokploy, Cloudron, Dokku, TrueNAS, Synology Hyper Backup, UpdraftPlus, restic and other S3 clients.
- **Encrypted at rest.** File contents and names are encrypted with keys unique to each account before they reach the storage provider.
- **A key per server.** Create as many access keys as you need, make them expiring, and revoke them instantly. Secrets are shown once, and you get an email whenever a key is created.
- **Backups a broken-into server cannot wipe.** What a *read and write* key deletes or uploads over goes to your trash for 30 days, where only you, signed in to the dashboard, can restore it or delete it for good. A *read and add* key cannot delete or replace anything, and a *read only* one is for restores.
- **No surprise bills.** When an account's space is full, uploads are refused; reading and deleting keep working. No per-request or download fees on the hosted service.
- **Private by default.** No public buckets. Share a single file with a signed link that expires within 7 days.
- **Self-hostable.** Two Docker images and Postgres. MIT licensed.

## Quick start

1. Sign in at [harbr.one](https://harbr.one) and redeem your invite code.
2. Under **Access keys**, create a key and copy the secret. It is shown only once.
3. Paste these settings into your backup app:

| Setting | Value |
| --- | --- |
| Endpoint | `https://s3.harbr.one` |
| Region | `us-east-1` |
| Path-style addressing | On (sometimes called "force path style") |
| Access key and secret | From the dashboard |
| Bucket | Any name: 3–63 lowercase letters, digits and hyphens |

That is all. In Coolify or Dokploy, add these as an S3 destination and switch on scheduled backups. From a terminal:

```sh
export AWS_ACCESS_KEY_ID=HBR... AWS_SECRET_ACCESS_KEY=... AWS_DEFAULT_REGION=us-east-1
aws --endpoint-url https://s3.harbr.one s3 cp dump.sql.gz s3://my-backups/postgres/
```

**Pricing on the hosted service:** 1 GB free, no card. Then 500 GB for €2.99 a month and €1.49 per extra 250 GB, plus VAT.

## Good to know

harbr.one covers the part of S3 that backups need: buckets, upload, download, list, delete, multipart uploads and signed links. It does not offer versioning, Object Lock, lifecycle rules, bucket policies, ACLs or public buckets.

- **Encryption is at rest, not end-to-end.** S3 clients send plaintext over TLS and S3 signing means the server holds each secret, so whoever runs the gateway could read data passing through. For backups only you can read, encrypt before uploading (restic, Kopia, `age`, or your app's own option).
- **Deleted backups count toward your storage for 30 days.** When a backup app prunes old backups with a *read and write* key, they move to the trash and free their space when the trash purges them 30 days later, or when you empty it. A *read and add* key is refused when it deletes or overwrites, so use it only for an app that never removes old backups.
- **Every key reaches every bucket in its account.** Give each server its own key, so one can be revoked without touching the others. Projects that must not see each other belong in separate accounts.
- **Server-side copies are refused** (`aws s3 cp/mv` between two harbr.one paths). Upload the file again instead. Browser form uploads and conditional deletes (`If-Match` and the like) are refused too, and uploads must declare their size, which every common client does.
- **ETags** are returned only to the key that uploaded an object, until the gateway restarts.
- **Multipart uploads** must finish with the key that started them, and one in progress during a gateway update has to be resent.
- **Browsing buckets** in the dashboard (click a bucket's name on Overview) is read-only and shows the first 1,000 entries of a folder. A folder's size counts everything inside it, and its modified time is that of its newest file. Use an S3 client to download, upload or delete.
- **Usage** in the dashboard is re-measured a few minutes after a write, and two keys of one account can disagree for up to 15 seconds after a change.
- **One copy.** Data is stored once at the storage provider, with no replication.

## How it works

```text
browser ──► harbr.one      web (Next.js) ──► Postgres
                              │  Logto sign-in · Stripe billing
                              │  private network
S3 client ─► s3.harbr.one ─► gateway: edge proxy ─► rclone serve s3 ─► crypt ─► pCloud
```

| Part | What it does |
| --- | --- |
| [`web/`](web/) | Next.js dashboard, landing and comparison pages, billing, and an internal API: accounts, invites, keys, buckets, usage. S3 secrets and per-account encryption passwords are stored only wrapped (RSA-OAEP) to the gateway's public key, so a copy of the database reveals none of them. |
| [`gateway/`](gateway/) | One container with rclone and a small Node process. A deny-only edge proxy enforces revocation, key access (read only, read and add, read and write with deletes and overwrites moved to a trash S3 cannot reach), quotas, size limits and link expiry; rclone verifies every signature it serves (the edge checks one itself only before reporting a refused upload as "storage full"); an auth proxy unwraps a key and points rclone at that account's encrypted folder. |
| Postgres | Users, invites, keys, usage, subscriptions and an audit log. |

Each account lives in a random folder (`u_…`) under one root folder in the storage account, and bucket and object names inside it are encrypted. The code and environment variables still use the project's working name, Harbor (`HARBOR_*`).

## Self-hosting

harbr.one deploys as two Dockerfile applications plus Postgres, with no Compose file, so both can do rolling updates.

You need:

- a [Logto](https://logto.io) tenant (or another OIDC provider, by adapting [`web/src/lib/session.ts`](web/src/lib/session.ts));
- a pCloud account and its rclone OAuth token (or any rclone remote);
- a host with spare disk for multipart uploads;
- optionally, a Stripe account for paid storage.

| Guide | Covers |
| --- | --- |
| [docs/deployment.md](docs/deployment.md) | Production deployment, backups and upgrades |
| [docs/staging.md](docs/staging.md) | Step-by-step staging setup on any Dockerfile platform, with web and gateway on separate hosts, and an acceptance checklist |
| [docs/configuration.md](docs/configuration.md) | Every environment variable, billing, the admin panel, scheduled tasks and invites |
| [SECURITY.md](SECURITY.md) | Threat model and operating boundaries |

> [!IMPORTANT]
> Back up two things, separately and off-platform: **the Postgres database** and **the gateway private key**. Losing either one makes every stored file permanently unreadable.

## Development

Node 24 for both packages; Docker for the gateway's end-to-end tests.

```sh
# gateway: unit tests (no dependencies), then end-to-end against the real image
cd gateway && npm test
docker build -t harbor-gateway:test . && \
  HARBOR_TEST_IMAGE=harbor-gateway:test node --test --test-timeout=300000 test/integration.test.mjs

# web: type-check and tests, then run it locally
cd web && npm ci && npm run typecheck && npm test
cp .env.example .env.local   # fill in, then:
npm run db:migrate && npm run dev
```

The end-to-end tests run the real gateway image against a local folder and a stub web app; they never touch pCloud.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; it covers the layout, the checks to run and the rules for the comparison pages. Never put tokens, secrets, database dumps or private file names in issues or commits.

## Security

Please report vulnerabilities privately to **hello@xiaopan.ai**, not in a public issue. See [SECURITY.md](SECURITY.md) for what the service protects against and what it does not.

## License

[MIT](LICENSE) © [Xiaopan AI](https://www.xiaopan.ai)

Built on [rclone](https://rclone.org/); see the [third-party notices](THIRD_PARTY_NOTICES.md). harbr.one is an independent project, not affiliated with pCloud, Amazon Web Services, Coolify or Dokploy.
