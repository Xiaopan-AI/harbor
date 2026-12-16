# Harbor

**S3-compatible storage for backups. One endpoint, your own access keys, encrypted at rest.**

Harbor is the open-source service behind [harbr.one](https://harbr.one): a multi-user S3 endpoint for database dumps and server backups. Point Coolify, Dokploy, restic, rclone or the AWS CLI at it. Each account gets its own isolated, encrypted storage, as many access keys as it needs, and a small web dashboard. Storage is provided by [rclone](https://rclone.org/) over a cloud drive (pCloud today; the backend is swappable).

A project by [Xiaopan AI](https://www.xiaopan.ai). Licensed under [MIT](LICENSE).

> **Early and invite-only.** rclone labels `serve s3` experimental and Harbor inherits its limits (see [Compatibility](#compatibility)). Test a full backup and restore with your own tools before relying on it, and keep an independent copy of anything important.

## Using harbr.one

1. Sign in at [harbr.one](https://harbr.one) with Google and redeem your invite code.
2. On **Access keys**, create a key. The secret is shown once: copy it into your backup tool or password manager straight away.
3. On **Storage**, create a bucket, or let your backup tool create it.

Every account starts with 256 MB free. Paid storage comes in 250 GB blocks: the first block raises the total to 250 GB, each further block adds 250 GB. (Blocks are not on sale yet.)

### Client settings

| Setting | Value |
| --- | --- |
| Endpoint | `https://s3.harbr.one` |
| Region | `us-east-1` |
| Addressing | Path-style (`force path style` / `use path style endpoint`: on) |
| Access key ID / secret | A key from the dashboard |
| Bucket | Any name you created, 3–63 lowercase letters, digits and hyphens |

```sh
export AWS_ACCESS_KEY_ID=HBR... AWS_SECRET_ACCESS_KEY=... AWS_DEFAULT_REGION=us-east-1
aws --endpoint-url https://s3.harbr.one s3 cp dump.sql.gz s3://my-bucket/postgres/
```

- **Keys.** Every key reaches all of the account's buckets. Give each server its own key, so one can be revoked without touching the others. A key can be read-only and can expire; revoking takes effect on the next request.
- **Sharing.** Everything is private. A presigned URL (`aws s3 presign`) shares one object for up to 7 days.
- **Usage.** The dashboard's sizes are re-measured a few minutes after a write. Uploads that would exceed the allowance are refused with `QuotaExceeded`; reading and deleting always work.

### Encryption

Each account's files are encrypted with keys unique to that account (rclone `crypt`: XSalsa20-Poly1305 contents, encrypted file and folder names) before they reach the storage provider, so the provider sees only ciphertext.

This is **encryption at rest, not end-to-end encryption.** S3 clients send plaintext over TLS, and S3 request signing requires the server to hold each secret, so whoever runs the gateway could read data passing through it. For zero-knowledge backups, encrypt before uploading (restic, Kopia, `age`, or your tool's own encryption).

### Compatibility

Harbor speaks the S3 subset that backup tools use: buckets, put/get/list/delete, multipart uploads, presigned URLs. It does **not** offer versioning, Object Lock, lifecycle rules, bucket policies, ACLs, public buckets, or persistent object metadata. In particular:

- Server-side copy (`CopyObject`, so `aws s3 cp/mv` between two Harbor paths) and browser form uploads are refused. Upload the object again instead.
- Uploads must declare their size (every common client does).
- An object's `ETag` is only returned to the key that uploaded it, until the gateway restarts; otherwise it is empty.
- A multipart upload must be finished with the key that started it, and an upload in progress during a gateway update fails and has to be resent.
- Two keys of one account can disagree for up to 15 seconds after a change, because each key has its own short listing cache.

## How it works

```text
browser ──► harbr.one      web (Next.js) ──► Postgres
                              │  Logto sign-in
                              │  private network
S3 client ─► s3.harbr.one ─► gateway: edge proxy ─► rclone serve s3 ─► crypt ─► pCloud
```

- **`web/`** — Next.js dashboard and internal API: accounts, invites, access keys, buckets, usage. It stores S3 secrets and per-account encryption passwords only **wrapped** (RSA-OAEP) to the gateway's public key, so a copy of the database reveals none of them. (Control of the running web app or the live database is still enough to issue a new key; see [SECURITY.md](SECURITY.md).)
- **`gateway/`** — one container with rclone and a small Node process. A deny-only edge proxy in front of `rclone serve s3` enforces revocation, read-only keys, quotas, size limits and presign expiry; rclone verifies every signature. An auth proxy unwraps a key's material and points rclone at that account's encrypted folder. A private admin listener lets web create and delete buckets and measure usage.
- **Postgres** — users, invites, keys, usage and an audit log.

The web app also serves the public landing page and the comparison pages at `/resources`. Search engines may index them only when `PUBLIC_INDEXING=true` is set, and Google Tag Manager loads only when `GTM_ID` is set; production sets both and staging neither.

Each account's storage lives in a random folder (`u_…`) under one root folder in the storage account; bucket and object names inside it are encrypted.

## Self-hosting

Harbor deploys as two Dockerfile applications plus Postgres; there is no Compose file, so both can do rolling updates.

- [docs/deployment.md](docs/deployment.md) — production deployment, backups and upgrades.
- [docs/staging-coolify.md](docs/staging-coolify.md) — step-by-step Coolify setup with an acceptance checklist.
- [docs/configuration.md](docs/configuration.md) — every environment variable, the scheduled task and invites.
- [SECURITY.md](SECURITY.md) — threat model and operating boundaries.

You need: a Logto tenant (or any OIDC setup you adapt `web/src/lib/session.ts` to), a pCloud account and its rclone OAuth token (or any rclone remote), and a host with working disk for multipart uploads.

**Back up two things, separately and off-platform: the Postgres database and the gateway private key.** Losing either one makes every stored file permanently unreadable.

## Development

Node 24 for both packages; Docker for the gateway's end-to-end tests.

```sh
cd gateway && npm test                          # unit tests, no dependencies
docker build -t harbor-gateway:test . && \
  HARBOR_TEST_IMAGE=harbor-gateway:test node --test --test-timeout=300000 test/integration.test.mjs

cd web && npm ci && npm run typecheck && npm test
cp .env.example .env.local                      # fill in, then: npm run db:migrate && npm run dev
```

The end-to-end tests run the real gateway image against a local folder and a stub web app; they never touch pCloud. See [CONTRIBUTING.md](CONTRIBUTING.md).

Changes go through pull requests. Never include tokens, secrets, database dumps or private file names in issues or commits. Report vulnerabilities privately to **hello@xiaopan.ai**.

## Acknowledgements

Harbor builds on [rclone](https://rclone.org/); see [third-party notices](THIRD_PARTY_NOTICES.md). It is an independent Xiaopan AI project, not affiliated with pCloud, Amazon Web Services, Coolify or Dokploy.
