# Staging

How to stand up a staging copy of harbr.one: one Postgres database and two applications, each built from its own Dockerfile. Any platform that builds a Dockerfile from a Git repository works (Dokploy, Coolify, or plain Docker); no Compose file is used, so both applications can do rolling updates. Platform menu labels differ: where this guide names a setting, look for it by what it does.

Staging uses the same layout as production: **the gateway runs on a different physical host from web and Postgres**, so that one compromised server never holds both the gateway's private key and the database of wrapped account keys. The two hosts reach each other only over a private link (WireGuard, Tailscale or similar); neither private port is on the internet.

```text
                 host A (web + database)                          host B (gateway)
browser    ──► staging.harbr.one ──► web (port 3000) ──► Postgres
S3 client  ──────────────────────────────────────────────► s3-staging.harbr.one ──► gateway (port 8080) ──► pCloud
                                     web ◄──── private link ────► gateway
                       web → gateway admin listener (port 8090); gateway → web /api/internal (port 3000)
```

## 0. Before you start

| Need | Value for staging |
| --- | --- |
| Hosts | Two servers on different physical machines: host A for web and Postgres, host B for the gateway |
| Private link | WireGuard, Tailscale or similar between A and B; note each host's private address |
| DNS | `staging.harbr.one` pointing at host A, `s3-staging.harbr.one` at host B |
| Storage folder | `harbr-test` in the pCloud account. Staging must not use any other folder. |
| pCloud | The rclone OAuth token JSON, and the API host (`api.pcloud.com` for this account). The owner enters the token on the platform themselves. |
| Logto | App ID and app secret of the harbr.one application (ask the owner; do not commit them) |
| Branch | `main` |

In the Logto application, add:

- Redirect URI: `https://staging.harbr.one/callback`
- Post sign-out redirect URI: `https://staging.harbr.one/`

## 1. Generate the shared secrets

Run these on a trusted machine. Keep the outputs in a password manager; none of them belongs in the repository.

```sh
# Gateway key pair. The private half goes to the gateway only, the public half to web only.
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out gateway-key.pem
openssl pkey -in gateway-key.pem -pubout -out gateway-pub.pem
base64 < gateway-key.pem | tr -d '\n'   # -> HARBOR_GATEWAY_KEY        (gateway)
base64 < gateway-pub.pem | tr -d '\n'   # -> HARBOR_GATEWAY_PUBLIC_KEY (web)

openssl rand -hex 32                    # -> HARBOR_INTERNAL_TOKEN (same value on gateway and web)
openssl rand -hex 32                    # -> LOGTO_COOKIE_SECRET   (web)
```

**Back up `gateway-key.pem` offline.** Every user's storage encryption keys and S3 secrets are wrapped to it. Losing it, or losing the Postgres database, makes all stored data permanently unreadable.

## 2. Postgres

On host A, create a PostgreSQL 17 database. Do not publish its port; only web connects to it. Note its internal connection URL; it becomes `DATABASE_URL` for web.

Schedule encrypted database backups to a destination that is **not** harbr.one itself and **not** host B: a database backup next to the gateway key would undo the split.

## 3. Gateway application (host B)

On host B, create an application from this repository.

| Setting | Value |
| --- | --- |
| Build pack | Dockerfile |
| Base directory | `/gateway` |
| Dockerfile location | `/Dockerfile` |
| Port exposed | `8080` |
| Domain | `https://s3-staging.harbr.one` (dedicated hostname at the URL root) |
| Health check | Use the one in the Dockerfile |
| Persistent storage | A volume mounted at `/data` (upload working space) |
| Admin listener | Port `8090` bound to host B's private-link address only (see "Private networking" below) |
| Stop grace period | 120 seconds or more |
| Replicas | 1. The gateway cannot run as several replicas. |

> There is no Dockerfile at the repository root. If a build fails with `failed to read dockerfile: open Dockerfile: no such file or directory`, the application's **Base directory** is still `/`: set it to `/gateway` (or `/web` for the web application) under the application's General settings, keep **Dockerfile location** at `/Dockerfile` (it is relative to the base directory), save, and redeploy.

Environment variables. Mark every one as **runtime only**, not available at build time:

| Variable | Value |
| --- | --- |
| `HARBOR_WEB_URL` | `http://<host A private address>:3000` |
| `HARBOR_INTERNAL_TOKEN` | from step 1 |
| `HARBOR_GATEWAY_KEY` | base64 of `gateway-key.pem` from step 1 |
| `HARBOR_PCLOUD_TOKEN` | the rclone OAuth token JSON |
| `HARBOR_PCLOUD_HOSTNAME` | `api.pcloud.com` |
| `HARBOR_ROOT` | `harbr-test` |
| `HARBOR_MIN_FREE_DISK_MB` | `2048` (lower it only if the volume is small) |

Container options (your platform's custom Docker run options):

```text
--cap-drop=ALL --security-opt=no-new-privileges --pids-limit=256 --memory=1g
```

Reverse proxy requirements for the S3 hostname:

- Forward requests unchanged. Do not rewrite paths, strip headers, or put a login page in front; S3 signatures cover the Host header and path.
- No request body size limit and no request buffering.
- Read and write timeouts of at least one hour. With Traefik v3, the entry point's default read timeout is 60 seconds and will cut large uploads; raise `respondingTimeouts.readTimeout` on the HTTPS entry point. Verify this with the 100 MB test in step 7.
- Never give port `8090` a domain or publish it on a public address.

## 4. Web application (host A)

On host A, create a second application from the same repository.

| Setting | Value |
| --- | --- |
| Build pack | Dockerfile |
| Base directory | `/web` |
| Dockerfile location | `/Dockerfile` |
| Port exposed | `3000` |
| Domain | `https://staging.harbr.one` |
| Health check | Use the one in the Dockerfile |
| Private port | `3000` also bound to host A's private-link address, for the gateway (see "Private networking" below) |

The base directory must be `/web`; see the note under the gateway settings if the build cannot find the Dockerfile.

The image build only builds; the type check and unit tests run in CI before a pull request is merged. The container applies database migrations on start, before serving.

Environment variables, all **runtime only**:

| Variable | Value |
| --- | --- |
| `APP_URL` | `https://staging.harbr.one` |
| `S3_ENDPOINT` | `https://s3-staging.harbr.one` |
| `DATABASE_URL` | internal URL of the Postgres resource from step 2 |
| `LOGTO_ENDPOINT` | `https://auth.harbr.one/` |
| `LOGTO_APP_ID` | from the owner |
| `LOGTO_APP_SECRET` | from the owner |
| `LOGTO_COOKIE_SECRET` | from step 1 |
| `HARBOR_INTERNAL_TOKEN` | from step 1, same value as the gateway |
| `HARBOR_GATEWAY_ADMIN_URL` | `http://<host B private address>:8090` |
| `HARBOR_GATEWAY_PUBLIC_KEY` | base64 of `gateway-pub.pem` from step 1 |

For billing, add a Stripe **sandbox** (never the live account): run `scripts/stripe-setup.mts` with the sandbox key and `APP_URL=https://staging.harbr.one`, add a sandbox webhook endpoint for `https://staging.harbr.one/api/stripe/webhook` with the events listed in [configuration.md](configuration.md#billing-stripe), then set:

| Variable | Value |
| --- | --- |
| `STRIPE_SECRET_KEY` | the sandbox secret key, from the owner |
| `STRIPE_WEBHOOK_SECRET` | the sandbox endpoint's signing secret |
| `STRIPE_PRICE_ID`, `STRIPE_PORTAL_CONFIGURATION` | printed by the setup script |
| `SUPERADMIN_ACCOUNT` | the owner's email |

Leave `GTM_ID` unset on staging, so test visits stay out of the analytics. Leave `WAITLIST_ID` and `WAITLIST_API_KEY` unset too, so test signups stay off the real waitlist and staging never invites or offboards real people. Leave `RESEND_API_KEY` unset unless you are testing email, so staging never writes to real people. Leave `PUBLIC_INDEXING` unset on staging: every page is then marked `noindex` and `robots.txt` disallows crawling.

## 5. Private networking

Web and gateway call each other over the private link: web calls the gateway's admin listener at `<host B private address>:8090`, and the gateway calls web's internal API at `<host A private address>:3000`. Both carry the internal token, but neither may be reachable from the internet.

- **Gateway admin port.** Publish `8090` on host B's private-link address only (for example `-p <host B private address>:8090:8090`), never on `0.0.0.0`.
- **Web's internal API.** The public proxy on host A must answer **404 for `/api/internal`** on `staging.harbr.one` and every other public name of web. `/api/health` and `/api/stripe/webhook` stay public. The gateway reaches `/api/internal` only through the private address.
- **Firewalls.** On each host, allow the private port only from the other host's private address. Docker writes its own firewall rules for published ports and bypasses `ufw`: bind published ports to the private address rather than relying on host firewall rules.
- **Checks.** From host A: `curl http://<host B private address>:8090/healthz` prints `{"ok":true}`. From outside both hosts: `curl -i https://staging.harbr.one/api/internal/cron` is 404, and the private ports do not answer on the public addresses.

Deploy web first, then the gateway. The gateway starts without web, but it refuses every S3 request (503) until it can look keys up.

## 6. Scheduled task and first invite

Add a scheduled task on the **web** application, every 5 minutes. It runs inside the web container, so it needs no public route. It re-measures storage for accounts that wrote data and purges trash older than 30 days:

```sh
node -e "fetch('http://127.0.0.1:3000/api/internal/cron',{method:'POST',headers:{authorization:'Bearer '+process.env.HARBOR_INTERNAL_TOKEN}}).then(r=>r.text()).then(console.log)"
```

Create the first invite code from the web container's terminal (later ones can come from the admin panel):

```sh
node scripts/invite.mts 1 "staging test"
```

## 7. Acceptance checklist

Report each line as pass or fail, with the output for any failure.

1. `https://staging.harbr.one/api/health` returns `{"ok":true}`.
2. `curl -i https://s3-staging.harbr.one/` returns 403 with an `AccessDenied` XML body.
3. Sign in at `https://staging.harbr.one`, redeem the invite, and reach the Storage page showing 1 GB.
4. Create an access key. The secret is shown once; after "I have saved the secret" it cannot be found again anywhere in the dashboard.
5. Create a bucket named `staging-test` from the dashboard.
6. With the AWS CLI and that key (`AWS_DEFAULT_REGION=us-east-1`):

   ```sh
   E="--endpoint-url https://s3-staging.harbr.one"
   head -c 1000000 /dev/urandom > small.bin && head -c 100000000 /dev/urandom > big.bin
   aws $E s3 ls                                     # lists staging-test
   time aws $E s3 cp small.bin s3://staging-test/   # record the time
   time aws $E s3 cp big.bin s3://staging-test/     # multipart; record the time
   aws $E s3 cp s3://staging-test/big.bin big.out && cmp big.bin big.out
   aws $E s3 presign s3://staging-test/small.bin --expires-in 300   # the URL downloads without credentials
   ```

7. Within 10 minutes the Storage page shows about 101 MB used and 2 objects in `staging-test`.
8. In pCloud, `harbr-test/u_…/` contains only unreadable (encrypted) folder and file names.
9. Upload a file larger than the remaining allowance: refused with `QuotaExceeded`.
10. Create a read-only key: `aws s3 ls` works, `aws s3 cp` to the bucket is refused. Create a *read and add* key: `aws s3 cp` of a new file works, copying it again to the same name and `aws s3 rm` are refused.
11. With the *read and write* key: `aws $E s3 rm s3://staging-test/small.bin` succeeds and the file is gone from `aws s3 ls`. Within 10 minutes the dashboard shows a **Trash** row holding it, and `aws s3 ls` never lists a trash bucket. Restore it from the dashboard: it is back in `staging-test`. Upload `small.bin` again over itself: the old version appears in the trash. Delete one trashed item forever, then **Empty** the trash.
12. Revoke a key: its next request is refused with `InvalidAccessKeyId`.
13. Redeploy the gateway while idle, then download `big.bin` again and compare: identical.
14. Run one real database backup, including its scheduled pruning of old backups, and one restore from Dokploy (and from Coolify if available) using the staging endpoint. This is the open compatibility question: the gateway returns an empty `ETag` for objects it did not upload since its last restart.

Billing, with the Stripe sandbox and test card `4242 4242 4242 4242`:

15. On Billing, **Get 500 GB**: Checkout shows €2.99 plus VAT for the billing country; after paying, the page shows 500 GB within a minute.
16. **Add 250 GB**: the page quotes a prorated amount, then shows 750 GB; Stripe shows a paid proration invoice. Repeat to 1 TB; the button becomes **Request more storage**. Send a request: it shows "pending review".
17. As the admin: the **Admin** link is below the email; **Usage** at the top of the panel counts the test accounts and their storage; the request is listed; approve it. Back on Billing, **Add 250 GB** works again. Signed in as anyone else, `/admin` is a 404.
18. **Remove 250 GB**: the page says the storage is kept until the period ends, and the Stripe subscription's quantity drops.
19. Create a discount code in the admin panel; it is accepted on a second test account's Checkout.
20. **Withdraw from purchase**: the quoted refund roughly equals the unused share; after confirming, the account shows 1 GB and Stripe shows credit notes and refunds.
21. In Stripe, resend a webhook event: nothing changes and the app answers 200.

Clean up afterwards: delete the test bucket from the dashboard and confirm the tenant folder under `harbr-test` is empty.

## Known limits to keep in mind while testing

- **Multipart uploads and redeploys.** rclone keeps multipart state in memory. A gateway redeploy drains ordinary requests for up to 100 seconds, but an upload that is mid-multipart fails and the client must resend the file. Redeploy the gateway at quiet times.
- **Refused on purpose.** Server-side copy (`aws s3 cp`/`mv` between two Harbor paths), browser form uploads, and uploads that do not declare their size. Quota accounting cannot see their size; the client gets 501 or 411.
- **Two keys, one account.** Each access key has its own 15-second directory cache. A listing through one key can miss an object another key uploaded moments ago, and a key's listing can still show an object it deleted for up to 15 seconds.
- **The trash.** Deletes and overwrites by read-and-write keys move the old object to the trash, which counts toward the quota until the scheduler purges it after 30 days or the owner empties it. A backup app that prunes old backups frees their space only then.
- **Not built yet.** Rate limits at the gateway, automatic deletion of lapsed accounts, and account deletion. Without the `STRIPE_*` variables the Billing page says paid storage is not on sale.
- **Staging data is disposable.** It lives in `harbr-test` under a key pair generated for staging. Generate a fresh key pair and use a different `HARBOR_ROOT` for production.
