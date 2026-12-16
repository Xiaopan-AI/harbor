# Configuration

Both containers are configured only through runtime environment variables. Nothing is baked into the images: pass every value at runtime, never as a build argument. Examples live in [`gateway/.env.example`](../gateway/.env.example) and [`web/.env.example`](../web/.env.example).

## Secrets shared between the two

| Secret | Gateway | Web | How to make it |
| --- | --- | --- | --- |
| Gateway key pair | `HARBOR_GATEWAY_KEY` (private) | `HARBOR_GATEWAY_PUBLIC_KEY` (public) | `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out gateway-key.pem` and `openssl pkey -in gateway-key.pem -pubout -out gateway-pub.pem` |
| Internal token | `HARBOR_INTERNAL_TOKEN` | `HARBOR_INTERNAL_TOKEN` (same value) | `openssl rand -hex 32` |

The web app encrypts every S3 secret and every account's storage passwords to the public key; only the gateway can decrypt them. **Back up `gateway-key.pem` offline.** Without it, and without the database, stored data cannot be read. Replacing the key pair makes all existing keys and stored data unreadable; there is no rotation procedure yet.

## Gateway (`gateway/Dockerfile`)

The gateway refuses to start on a missing, malformed or unknown `HARBOR_*` variable, and its error messages never contain secret values.

| Variable | Default | Meaning |
| --- | --- | --- |
| `HARBOR_WEB_URL` | required | Base URL of the web app on the private network, e.g. `http://harbor-web:3000`. The gateway looks keys up there. |
| `HARBOR_INTERNAL_TOKEN` | required | Shared secret, at least 32 characters. |
| `HARBOR_GATEWAY_KEY` | required | RSA private key, as PEM or as the base64 of the PEM (for platforms that mangle multi-line values). |
| `HARBOR_STORAGE_MODE` | `pcloud` | `pcloud`, or `config` to use any rclone remote (see below). |
| `HARBOR_PCLOUD_TOKEN` | required in `pcloud` mode | The full OAuth token JSON printed by `rclone authorize pcloud`. |
| `HARBOR_PCLOUD_HOSTNAME` | `api.pcloud.com` | `api.pcloud.com` (US accounts) or `eapi.pcloud.com` (EU accounts). |
| `HARBOR_ROOT` | `Harbor` | Folder in the storage account that holds every account's encrypted folder. Relative, no `..`. Use a different root for each environment. |
| `HARBOR_PORT` | `8080` | Public S3 listener. Put it behind your HTTPS proxy. |
| `HARBOR_ADMIN_PORT` | `8090` | Private admin listener for the web app. Never publish it. |
| `HARBOR_TEMP_DIR` | `/data/tmp` | Where multipart uploads are spooled. Must be on the `/data` volume. |
| `HARBOR_CACHE_DIR` | `/data/cache` | rclone's cache directory. |
| `HARBOR_MIN_FREE_DISK_MB` | `2048` | Uploads are refused (`SlowDown`, 503) while the temp directory's free space is below this. `0` disables the check. |
| `HARBOR_LOG_LEVEL` | `NOTICE` | `ERROR`, `NOTICE` or `INFO`. |
| `HARBOR_TPSLIMIT` | `10` | Storage-provider API calls per second, shared by all accounts. |
| `HARBOR_BWLIMIT` | unset | Optional bandwidth cap, e.g. `10M`. |

Every secret also has a `_FILE` form (`HARBOR_INTERNAL_TOKEN_FILE`, `HARBOR_GATEWAY_KEY_FILE`, `HARBOR_PCLOUD_TOKEN_FILE`) that reads it from a mounted file. Set one form, not both.

Fixed behaviour, not configurable: rclone listens on `127.0.0.1:8081` inside the container only; path-style addressing; VFS caching off; 15-second listing cache per key; at most 32 concurrent requests per key and 8 multipart uploads in progress in rclone; presigned URLs valid for at most 7 days; multipart uploads idle for 24 hours expire.

### Other storage backends (`HARBOR_STORAGE_MODE=config`)

| Variable | Default | Meaning |
| --- | --- | --- |
| `HARBOR_RCLONE_CONFIG_FILE` | `/config/rclone/rclone.conf` | A mounted rclone config file. |
| `HARBOR_REMOTE` | `storage` | The section of that file to use. |

The gateway layers each account's `crypt` remote on top of `<HARBOR_REMOTE>:<HARBOR_ROOT>/u_…`, so the remote itself should be a plain storage remote, not a `crypt` one. Ambient `RCLONE_*` variables are ignored.

## Web (`web/Dockerfile`)

The web app checks its settings when it first serves a request; if any are missing or invalid, requests fail and the server log lists their names (never their values).

| Variable | Meaning |
| --- | --- |
| `APP_URL` | Public address of the dashboard, e.g. `https://harbr.one`. Session cookies are `Secure` when it starts with `https://`. |
| `S3_ENDPOINT` | Public S3 address shown to users, e.g. `https://s3.harbr.one`. |
| `DATABASE_URL` | Postgres connection URL. Migrations run automatically when the container starts. |
| `LOGTO_ENDPOINT` | Logto tenant address, e.g. `https://auth.harbr.one/`. |
| `LOGTO_APP_ID`, `LOGTO_APP_SECRET` | A Logto "Traditional web" application. Redirect URI `<APP_URL>/callback`, post sign-out redirect URI `<APP_URL>/`. |
| `LOGTO_COOKIE_SECRET` | At least 32 random characters; encrypts the session cookie. |
| `HARBOR_INTERNAL_TOKEN` | Same value as the gateway's. |
| `HARBOR_GATEWAY_ADMIN_URL` | The gateway's admin listener on the private network, e.g. `http://harbor-gateway:8090`. |
| `HARBOR_GATEWAY_PUBLIC_KEY` | Public half of the gateway key, as PEM or base64 of the PEM. |
| `PUBLIC_INDEXING` | Optional. `true` lets search engines index the public pages and serves a sitemap. Unset or `false` (the default) marks every page `noindex` and disallows everything in `robots.txt`. Set it in production only. |
| `GTM_ID` | Optional. A Google Tag Manager container ID (`GTM-…`), loaded on every page except Access keys (`/keys`), which shows new secrets and is always opened and left with a full page load, so it never shares a browser page with a running Tag Manager. Set it in production only, so staging and local visits stay out of the analytics. |

Who may sign up is decided in Logto (harbr.one accepts Google accounts only). Signing in creates a login but no storage: an account gets storage only after redeeming an invite code.

## Scheduled usage measurement

Storage used is measured by listing each account's files, which is slow, so it runs on a schedule for accounts that wrote since the last measurement (and for any measurement cut short by a restart). Run this inside the web container every 5 minutes:

```sh
node -e "fetch('http://127.0.0.1:3000/api/internal/cron',{method:'POST',headers:{authorization:'Bearer '+process.env.HARBOR_INTERNAL_TOKEN}}).then(r=>r.text()).then(console.log)"
```

It prints `{"measured":N,"failed":N}`. Between measurements the gateway counts new uploads itself, so quotas hold even while the dashboard's numbers lag.

## Invites

From the web container's terminal:

```sh
node scripts/invite.mts <count> "<note>"     # e.g. node scripts/invite.mts 5 "friends batch"
```

Each code works once.

## Network

| Port | Container | Reachable from |
| --- | --- | --- |
| 3000 | web | the HTTPS proxy (dashboard) and the gateway |
| 8080 | gateway | the HTTPS proxy (S3 endpoint) |
| 8090 | gateway | the web app only |

The S3 hostname must be dedicated and served at the URL root, with no path or header rewriting, no request body limit, no request buffering, and read/write timeouts of at least an hour. S3 signatures cover the Host header and the path.
