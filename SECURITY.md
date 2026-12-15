# Security policy and operating boundaries

Harbor is experimental. There is no security audit or production support guarantee. Report suspected vulnerabilities privately to **hello@xiaopan.ai**. Do not attach credentials, database dumps, private endpoint details, or sensitive logs to public reports.

## Threat model

Harbor is for an operator's trusted backup clients, not a public multi-tenant storage service. S3 credentials grant read, write and delete access to the entire exported namespace unless the instance is configured read-only. There is one shared credential pair; there are no per-bucket policies, per-user isolation, immutable retention, or Object Lock guarantees.

The configured backup root limits the namespace served by the gateway. **It does not scope the underlying pCloud OAuth token.** A compromised gateway, host administrator, or leaked provider token may access more of the pCloud account. Use a dedicated storage account where that risk is unacceptable. In generic mode, the operator's rclone configuration is trusted and can reference other storage, local paths and credential helpers.

## Defaults and safeguards

- Startup requires explicit credentials and validates their shape; it never intentionally falls back to anonymous mode.
- S3 secrets are supplied to rclone through its process environment rather than command-line arguments. Host administrators and container-inspection permissions can still read environment variables.
- Provider tokens are separate from client keys. Built-in pCloud mode restricts the API hostname to the documented US/EU hosts.
- The runtime does not expose an administration UI, OAuth callback, rclone RC service, arbitrary extra flags, or public configuration endpoint.
- Ambient `RCLONE_*` variables are discarded. VFS cache mode is fixed to `off`, and whole-object multipart buffering in memory is disabled.
- Multipart sessions, out-of-order buffering and in-memory metadata have finite defaults. These are not a global HTTP concurrency cap, filesystem quota, or complete denial-of-service defense.
- The Compose example binds host access to loopback and uses a read-only filesystem, dropped capabilities, no-new-privileges, resource limits and log rotation. Dockerfile-only deployments must configure equivalent controls on their platform.
- Decoded generic configs are private mode-0600 files. Do not persist the runtime directory or use it as a public file mount.

## Operator responsibilities

Terminate HTTPS at a trusted reverse proxy; Harbor's internal listener is HTTP. Restrict access by firewall/private network where practical, protect the proxy-to-container network, keep clocks synchronized, and do not expose the raw port publicly. Preserve S3 signatures by forwarding signed headers and URLs unchanged. Do not assume every upstream S3 browser/CORS behavior is configurable through Harbor.

Use random credentials, secret settings or mounted files, restrictive filesystem permissions, and encrypted host disks where needed. Rotate gateway keys by updating the deployment and clients during an upload-free maintenance window. Provider-token revocation and client-key rotation are separate operations. Do not publish `docker inspect`, environment dumps, or `rclone config show` output.

NOTICE/INFO logs can contain object names and paths. Treat logs as sensitive and configure retention. Debug/HTTP-dump flags are intentionally not offered. Protect the temporary disk: it may contain complete unencrypted database backups. Provider-side account encryption or HTTPS does not substitute for encrypting sensitive backup contents before storage.

Use one gateway replica per exported namespace. Do not place unrelated files beneath its root. Monitor gateway uptime, backup freshness, failed uploads, local free space, pCloud quota, token revocation and restoration success. No automatic retention scheduler or alerting service is bundled. Upstream pCloud trash behavior may affect retention and storage accounting; do not treat trash as an immutable recovery mechanism.

## Durability and compatibility

With VFS write-back disabled, Harbor does not intentionally acknowledge successful uploads solely because data reached a local write-back cache. For pCloud multipart uploads, the complete object is staged locally and then transferred remotely during completion. A client/proxy timeout can leave an **uncertain outcome**; reconcile remote state before blindly overwriting or replaying a backup job.

Rclone's S3 server is experimental and is not a full Amazon S3 implementation. Its behavior includes non-AWS multipart ETags and limited in-memory metadata. Do not assume bucket versioning, lifecycle policies, Object Lock, persistent metadata, or object-store-specific database tooling work without testing. Read-only mode uses upstream VFS controls, not IAM: multipart initiation can succeed while the write is rejected later.

A successful local integration suite is not proof of pCloud durability, your network's availability, a specific Coolify/Dokploy client's compatibility, or a successful database restore. Keep an independent copy of critical data and a separately recoverable encryption/configuration bundle.
