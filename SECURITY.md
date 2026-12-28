# Security policy

Harbor is early software with no external security audit. Report suspected vulnerabilities privately to **hello@xiaopan.ai**. Do not put credentials, database dumps, private hostnames or sensitive logs in public issues.

## What Harbor protects, and from whom

| Party | Can they read a user's files? |
| --- | --- |
| Another Harbor user | No. Each account's storage is a separate encrypted folder; keys only reach their own account. |
| The storage provider (pCloud) | No. Contents and file and folder names are encrypted with keys unique to each account. |
| Someone with a copy of the Postgres database, such as a leaked backup | No. S3 secrets and storage passwords are stored only wrapped to the gateway's key, which the database does not hold. |
| Someone who controls the running web app, or can write to the live database | **Yes, indirectly.** They cannot unwrap any existing secret, but they can create a new access key for any account (wrapping a secret of their choice to the gateway's public key) and use it through the gateway. |
| Whoever controls the gateway host | **Yes.** The gateway holds the private key and sees requests in plaintext after TLS. |

Harbor therefore promises **encryption at rest**, not end-to-end encryption. This is inherent to the S3 protocol: clients send plaintext over TLS, and S3 signatures (SigV4) require the server to hold each secret. Users who need zero-knowledge storage should encrypt before uploading.

## Design

- **Access keys.** IDs start with `HBR`; secrets are 40 random characters, shown once at creation and stored only wrapped (RSA-OAEP-SHA256 to the gateway key). A key is *read and write* (the default; its deletes and overwrites go to the trash), *read and add* (new objects only, never a delete or an overwrite) or *read only*, and can expire. The owner is emailed whenever a key is created. Up to 100 per account.
- **Signatures.** rclone verifies every request's SigV4 signature. In front of it, a deny-only edge proxy reads the access key ID (without trusting it) and only ever refuses: unknown or revoked keys, writes with a read-only key, deletes with a read-and-add key, requests to any bucket whose name starts with a dot (the trash), writes past the quota, presigned URLs valid for more than 7 days, uploads of undeclared size, server-side copies and form uploads (which would bypass quota accounting), and uploads while working disk is low.
- **Soft delete.** A read-and-write key cannot destroy stored data. The edge answers its object deletes and batch deletes itself: it checks the request's signature with the key's secret (and, for a batch, that the body is the signed one), then moves the objects into the account's trash, a `.trash` folder inside its encrypted storage, one folder per deletion. Before such a key's upload over an existing name (a whole-object upload or a multipart completion), the old object is moved there too. S3 requests can neither list nor reach the trash; only the dashboard, signed in, restores from it or deletes from it for good, and the scheduler purges deletions after 30 days. The trash counts toward the quota.
- **Read-and-add keys.** Before such a key's whole-object upload, or a multipart upload's start or completion, the edge checks the signature the same way and asks the storage itself (not a key's directory cache) whether the object exists; if it does, or the check cannot be made, the upload is refused.
- **One writer per object.** From the check until the answer, the gateway locks the object across all keys of the account: a second delete, overwrite or upload of the same name meanwhile gets 503 SlowDown, and the client retries. The secrets and passwords these checks need are fetched for each request and not kept.
- **Content security policy.** Every page carries a per-request script nonce (`strict-dynamic`); signed-in pages may not connect to other sites, and load images from other sites only from the hosts of the home page's directory badges (`web/src/lib/badges.ts`).
- **Revocation** is immediate: the web app tells the gateway to drop its cached key state, and a lookup that was in flight at that moment is discarded.
- **Isolation.** Each account's folder name is random (`u_` plus 16 characters), never derived from the user's identity. Bucket and object names are encrypted inside it.
- **Internal traffic.** Web and gateway run on separate hosts and talk over a private link with a shared token compared in constant time. The gateway's admin listener (port 8090) must never be published, and web's `/api/internal` must answer 404 on every public hostname (see [docs/deployment.md](docs/deployment.md)).
- **Sign-in** is delegated to Logto. Signing in does not create storage; redeeming a single-use invite does, and two concurrent redemptions cannot replace an account's storage.
- **Billing.** Payments run on Stripe; card details never reach harbr.one. The webhook verifies Stripe's signature, handles each event once, and re-reads the subscription from Stripe rather than trusting the event body. More storage is granted only after its charge succeeds.
- **Admin.** One account, named by `SUPERADMIN_ACCOUNT`, and only while Logto reports that email as verified. Every admin page and action checks this on the server; others get a 404.
- **Audit log.** Key creation and revocation, bucket creation and deletion, invite redemption, storage changes, refunds and every admin action are recorded.
- **Configuration** fails closed: missing, malformed or unknown settings stop the gateway, and error messages never include secret values. Ambient `RCLONE_*` variables are ignored, and rclone's remote-control API is off.

## Not built yet

Payment and deletion emails, automatic handling of lapsed accounts, rate limits on the dashboard, re-authentication before creating keys, account deletion, and a rotation procedure for the gateway key and the storage provider's token. Track these before opening sign-ups widely.

## Operator responsibilities

- Terminate HTTPS at a trusted proxy and keep the S3 hostname's requests unmodified.
- Keep the gateway private key offline and separately from the database backups; losing either makes stored data unreadable.
- Protect the web container and write access to the live database as carefully as the gateway: either one can grant access to any account's files (see the table above).
- Use a storage account dedicated to Harbor: the provider token can reach the whole account, not only `HARBOR_ROOT`.
- Treat the gateway's `/data` volume as sensitive: multipart uploads are spooled there unencrypted until they complete.
- Treat logs as sensitive and set a retention period.
- Protect the Stripe secret key like the database, and the administrator's Google account like both: whoever signs in as `SUPERADMIN_ACCOUNT` can refund customers and create invites and discount codes. Turn on two-factor sign-in for that account.
- Google Tag Manager (`GTM_ID`) runs only for signed-out visitors (no Logto session cookie), and never on Overview, Access keys or the admin panel, which are entered and left with full page loads. Code from the container runs on harbr.one itself, so a signed-in session would let it act as the visitor, for example create an access key and read its secret. One gap remains: a signed-out page left open in one tab keeps its Tag Manager running after the visitor signs in in another. Serving the marketing pages from a separate origin would close it. Limit who can publish to the container, and keep it to tags you trust.
- Run the containers unprivileged with dropped capabilities, and keep the base images' pinned digests current.

## Durability

Stored files are a single copy at the storage provider, with no replication by Harbor. A multipart upload completes only after the whole object has been sent to the provider, which can take longer than a client's timeout; if a client reports a timeout on completion, check whether the object arrived before re-sending. rclone's S3 server is experimental; test a full backup and restore with your tools.
