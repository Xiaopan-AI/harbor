# Configuration

All Harbor settings are **runtime** environment variables. Do not put credentials in Docker build arguments. Missing credentials or invalid settings stop the process before the endpoint starts. Unknown `HARBOR_` names are rejected so spelling mistakes are not silently ignored.

## Required secrets

| Variable | Purpose |
| --- | --- |
| `HARBOR_S3_ACCESS_KEY_ID` | Gateway client ID, 16–128 supported ASCII characters. Generate randomly. |
| `HARBOR_S3_SECRET_ACCESS_KEY` | Gateway signing secret, 32–128 supported ASCII characters. Generate independently from pCloud credentials. |
| `HARBOR_PCLOUD_TOKEN` | In the default pCloud mode: full rclone OAuth token JSON, not just the access-token string. |

Each secret also accepts a `_FILE` alternative, for example `HARBOR_PCLOUD_TOKEN_FILE=/run/secrets/pcloud-token`. Mount the file in the container. Set the value **or** the file path, not both. Secret files are bounded to 1 MiB; one terminal newline is not required. Do not add whitespace to S3 credentials.

S3 access-key IDs accept ASCII letters, digits, `_` and `-`. Secrets additionally accept `+`, `=` and `/`. The server has one credential pair. Different clients using that pair share the same permissions and namespace.

Generate credentials locally, then store the results in your deployment platform's secret settings:

```sh
python3 -c 'import secrets; print(secrets.token_urlsafe(24)); print(secrets.token_urlsafe(48))'
```

### Authorize pCloud

1. Install the pinned rclone version (currently **1.76.1**) on a trusted local computer.
2. Run `rclone config`, add a remote, and choose `pcloud`.
3. Complete pCloud's authorization flow yourself. For a headless machine follow [rclone's remote setup guide](https://rclone.org/remote_setup/).
4. Get the remote's full `token` JSON from your local rclone configuration and put it in `HARBOR_PCLOUD_TOKEN`, or a private mounted file. Never paste it into an issue, PR, or shared terminal transcript.
5. Set `HARBOR_PCLOUD_HOSTNAME` to your account's region: US `api.pcloud.com`, EU `eapi.pcloud.com`. For headless EU authorization, rclone may require setting the hostname in the remote's advanced configuration as well.

A token typically contains `access_token`, `token_type`, and `expiry`. Preserve the actual JSON from rclone; do not invent an expiry or substitute your pCloud password. The built-in mode supplies this JSON to rclone through its environment and does not write it to a configuration volume. Re-authorize and replace the secret if pCloud revokes the token.

## Storage and network

| Variable | Default | Meaning |
| --- | --- | --- |
| `HARBOR_STORAGE_MODE` | `pcloud` | `pcloud` for the built-in provider setup, `config` for a supplied rclone configuration. |
| `HARBOR_PCLOUD_HOSTNAME` | `api.pcloud.com` | Allowlisted US or EU pCloud API host. |
| `HARBOR_ROOT` | `Backups` | Nonempty relative folder inside the selected remote. Nested paths such as `Backups/Harbor` work. Absolute paths, `..`, empty segments, colons and backslashes are rejected. |
| `HARBOR_BUCKETS` | `database-backups` | Comma-separated bucket folders to create at startup, up to 16 distinct names. Empty disables bucket initialization, not root creation. This is **not** a bucket access allowlist. |
| `HARBOR_READ_ONLY` | `false` | `true` disables VFS writes and startup directory creation; intended for a recovery/read-only instance. |
| `HARBOR_BIND_ADDRESS` | `0.0.0.0` | Container IPv4 listening address. Network exposure is controlled by Docker/platform routing. |
| `HARBOR_PORT` | `8080` | Container listening port. Keep platform routing and health probes in sync if changed. |
| `HARBOR_TEMP_DIR` | `/data/tmp` | Local upload staging. Needs real disk capacity, not a tiny tmpfs. |
| `HARBOR_CACHE_DIR` | `/data/cache` | Rclone cache directory. VFS write-back remains disabled. |
| `HARBOR_RUNTIME_DIR` | `/run/harbor` | Private decoded-config files in `config` mode. Use a small tmpfs; do not mount persistent storage here. |

Buckets configured for automatic creation use 3–63 lowercase letters/digits/hyphens, beginning and ending with a letter or digit; reserved S3 prefixes/suffixes are rejected. S3 clients may create additional buckets under the configured root.

`HOST_PORT` is a Docker Compose interpolation setting, not a Harbor application setting. Use a shell environment variable to change the host-side port. Compose's example maps internal port 8080; changing `HARBOR_PORT` also requires editing that mapping.

## Resource and transfer tuning

| Variable | Default | Meaning |
| --- | --- | --- |
| `HARBOR_MULTIPART_MAX_UPLOADS` | `4` | Maximum active streamed multipart uploads per credential. Not a cap on all HTTP requests or plain PUTs. |
| `HARBOR_MULTIPART_BUFFER_LIMIT` | `32M` | Memory budget for out-of-order parts of one multipart upload. |
| `HARBOR_MULTIPART_BUFFER_TOTAL` | `128M` | Combined out-of-order multipart memory budget per credential. |
| `HARBOR_MULTIPART_EXPIRY` | `1h` | Idle multipart upload expiry. Does not expire an actively receiving part. |
| `HARBOR_METADATA_MAX_OBJECTS` | `10000` | Bounded in-memory object metadata entries. |
| `HARBOR_BUFFER_SIZE` | `8M` | Rclone per-open-file buffer size. |
| `HARBOR_DIR_CACHE_TIME` | `1m` | Directory entry cache; external changes may take time to appear. |
| `HARBOR_SERVER_READ_TIMEOUT` | `1h` | Server request read timeout. |
| `HARBOR_SERVER_WRITE_TIMEOUT` | `1h` | Server response write timeout. Include pCloud upload time when sizing it. |
| `HARBOR_TPSLIMIT` | `10` | Rclone backend transaction-rate setting; not an incoming HTTP rate limiter. |
| `HARBOR_BWLIMIT` | unset | Optional positive rclone transfer bandwidth limit, e.g. `10M`. |
| `HARBOR_LOG_LEVEL` | `NOTICE` | `ERROR`, `NOTICE`, or `INFO`. Debug/HTTP dump logging is intentionally unavailable. |

Durations accept a positive integer followed by `ms`, `s`, `m`, or `h`. Sizes accept a positive integer optionally followed by `K`, `M`, or `G`, using rclone's size parsing. Zero/unlimited multipart budgets are intentionally rejected. Resource settings are not filesystem quotas: monitor working-disk usage and enforce host/container limits separately.

## Other rclone backends, including crypt

Set `HARBOR_STORAGE_MODE=config` and provide an existing, **unencrypted INI-format** rclone configuration using either:

- `HARBOR_RCLONE_CONFIG_FILE` (default `/config/rclone/rclone.conf`): mount a private config file; mount its parent directory writable if that backend refreshes OAuth tokens.
- `HARBOR_RCLONE_CONFIG_B64` or `HARBOR_RCLONE_CONFIG_B64_FILE`: a base64-encoded configuration, decoded to a private mode-0600 file under `/run/harbor`. Base64 is transport encoding, **not encryption**. It is seeded again on restart, so refreshed credentials are not durable; use a writable mounted configuration for refresh-token backends.

Set `HARBOR_REMOTE` (default `storage`) to a section in that configuration. Remote names accept letters, digits and underscores, starting with a letter. Do not set both a base64 configuration and an explicit configuration path. The selected remote is served at `<remote>:<HARBOR_ROOT>`.

A `crypt` remote can point to pCloud for client-side storage encryption. In that case the configured root is inside the crypt namespace, and physical pCloud folder names may be encrypted. Back up the crypt configuration/passwords independently or the stored data may be unrecoverable. Generic mode is an operator capability, not a public configuration interface: configurations and their backends must be trusted.

Ambient `RCLONE_*` variables are removed before rclone starts, then Harbor supplies only its own approved settings. Arbitrary extra flags, anonymous mode, auth proxies, remote-control APIs, HTTP dumps, in-memory whole-object multipart buffering and VFS write-back are not exposed. For custom provider settings use the supplied rclone configuration, not environment overrides.
