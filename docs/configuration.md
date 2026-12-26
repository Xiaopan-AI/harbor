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
| `HARBOR_MIN_FREE_DISK_MB` | `2048` | An upload (`PUT`) is refused (`SlowDown`, 503) when the temp directory's free space, minus uploads still arriving and the upload's own size, would fall below this. Completing a multipart upload, which frees the space, is never refused. `0` disables the check. The temp directory is emptied when the gateway starts. |
| `HARBOR_LOG_LEVEL` | `NOTICE` | `ERROR`, `NOTICE` or `INFO`. |
| `HARBOR_TPSLIMIT` | `10` | Storage-provider API calls per second, shared by all accounts. The S3 server and each storage measurement or bucket deletion are each held to it, so the total while one of those runs can reach twice this. |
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
| `STRIPE_SECRET_KEY` | Optional. A Stripe secret key (`sk_…`) or restricted key (`rk_…`). Without it, paid storage is not on sale and the three settings below are ignored. Use a sandbox key everywhere except production. |
| `STRIPE_WEBHOOK_SECRET` | Required with a Stripe key. The signing secret (`whsec_…`) of the webhook endpoint `<APP_URL>/api/stripe/webhook`. |
| `STRIPE_PRICE_ID` | Required with a Stripe key. The storage price, printed by `scripts/stripe-setup.mts`. |
| `STRIPE_PORTAL_CONFIGURATION` | Optional. The customer-portal settings printed by `scripts/stripe-setup.mts`; without it Stripe's default portal settings apply. |
| `WAITLIST_ID` | Optional. The project ID (`prj_…`) of a [LaunchList](https://getlaunchlist.com) waitlist, from its API (`GET /v1/projects`) or the project's settings. With `WAITLIST_API_KEY` also set, the landing page shows a "No invite yet?" band where visitors join with their email; unset or empty hides it. Signups go to LaunchList from the server with the visitor's IP address (from `X-Forwarded-For`), so its per-IP spam checks see each visitor, and neither the ID nor the key reaches the browser. On the project's signup form, turn on **Ask people to verify their email**: only people who confirm get a place in line, and only they can be invited. Set where referral links point to this site, so they read `<APP_URL>/?ref=…`. Each person gets that link to share; every friend who joins through it and confirms moves them up the line, and entering an email again shows its place (and re-sends the confirmation link to someone who has not confirmed). Set it in production only, so test signups stay off the real waitlist. |
| `WAITLIST_API_KEY` | Optional, secret. A LaunchList live API key (`llk_live_…`) with the contacts read, write and delete scopes, pinned to the project. It signs people up, and with `WAITLIST_ID` and `RESEND_API_KEY` set the admin page lists the waitlist, first in line first. You can invite the people you tick, or the next N in line. Each invited person gets an invite code by email (wording editable under **Emails**) and is removed from the waitlist, so everyone behind moves up. The Admin link in the menu shows how many confirmed people wait for an invite, added to the storage requests to review; the waitlist count is refreshed in the background every 5 minutes, so a slow waitlist never delays a page. Only signups that confirmed their email can be invited, and each address gets one invite. An email or removal that fails is retried by the scheduler. Over the LaunchList plan's contact cap, new signups are stored with their email hidden and do not appear on the admin page, so keep the plan above the list's size. |
| `RESEND_API_KEY` | Optional. A [Resend](https://resend.com) API key (`re_…`) with permission to send. With it, harbr.one emails people automatically: a storage warning when usage passes the threshold they chose on their Storage page (80% unless changed; sent again only after usage has dropped 10 points below it), a "storage full" email when an upload is refused for lack of space (sent again only after an upload has worked since, at most once a day), and a notice 7 days before an access key expires. The admin panel's **Emails** section edits the wording. Without the key no email is sent, and the warning setting is hidden. |
| `EMAIL_FROM` | Required with `RESEND_API_KEY`. The sender, on a domain verified in Resend, e.g. `harbr.one <noreply@harbr.one>`. |
| `SUPERADMIN_ACCOUNT` | Optional. Email address of the administrator. When that account is signed in and Logto reports the address as verified, an **Admin** link appears below the email in the navigation. Unset: no admin panel. |
| `PUBLIC_INDEXING` | Optional. `true` lets search engines index the public pages and serves a sitemap. Unset or `false` (the default) marks every page `noindex` and disallows everything in `robots.txt`. Set it in production only. |
| `GTM_ID` | Optional. A Google Tag Manager container ID (`GTM-…`), loaded only for signed-out visitors, on every page except Overview (`/dashboard`, whose bucket explorer shows file names), Access keys (`/keys`) and the admin panel (`/admin`), which are always opened and left with a full page load, so they never share a browser page with a running Tag Manager. Set it in production only, so staging and local visits stay out of the analytics. |
| `SOURCE_COMMIT` | Optional, read at runtime. The deployed git commit, shown next to the version under the logo (`v0.3.0 · 381a492`) so you can tell which build is running. Ignored on production (`PUBLIC_INDEXING=true`), which shows only the version. Coolify sets it in every container by default; elsewhere, pass it yourself or leave it unset to show only the version. |

Who may sign up is decided in Logto (harbr.one accepts Google accounts only). Signing in creates a login but no storage: an account gets storage only after redeeming an invite code. Codes are accepted in any case, with or without their dashes.

## Scheduled usage measurement

Storage used is measured by listing each account's files, which is slow, so it runs on a schedule for accounts that wrote since the last measurement (and for any measurement cut short by a restart). Run this inside the web container every 5 minutes:

```sh
node -e "fetch('http://127.0.0.1:3000/api/internal/cron',{method:'POST',headers:{authorization:'Bearer '+process.env.HARBOR_INTERNAL_TOKEN}}).then(r=>r.text()).then(console.log)"
```

It prints `{"measured":N,"failed":N}`. Between measurements the gateway counts new uploads itself, so quotas hold even while the dashboard's numbers lag.

## Billing (Stripe)

Storage is sold in 250 GB blocks on one monthly euro price: the first purchase is two blocks (500 GB) for €2.99, each further block €1.49. Prices exclude VAT; Stripe Tax adds it at checkout.

| Change | What happens |
| --- | --- |
| Buy | Stripe Checkout, 500 GB. Billing address and, for businesses, a VAT ID are collected; discount codes can be entered. |
| Add 250 GB | Charged at once for the rest of the period (VAT included) and granted only when the payment succeeds. If the bank asks for confirmation, the customer is sent to Stripe's invoice page. Self-service up to 1 TB; beyond that the customer sends a request for review. |
| Remove 250 GB | Takes effect from the next bill; the removed storage stays usable until the end of the paid period. 500 GB is the smallest paid plan. |
| Cancel | In Stripe's customer portal, at the end of the period. The portal also handles cards, invoices and billing details. |
| Withdraw | Within 14 days of starting a subscription the customer can end it at once; the unused time is refunded pro rata through credit notes. |
| Failed payment | While Stripe retries (`past_due`) storage stays. After the last retry (`unpaid`) or cancellation, the account falls back to the free 1 GB: uploads stop if it holds more, downloads and deletes keep working. Nothing is deleted automatically. |

Setting up a Stripe account (a sandbox first, then live):

1. **Account settings.** Business details and VAT number on invoices. Activate Stripe Tax with your registrations (for a Finnish company: Finland, plus the EU One-Stop Shop). Under Billing, keep Smart Retries and set "after all retries fail" to **mark the subscription as unpaid**. Turn on customer emails for receipts, refunds and credit notes. In Checkout settings, turn on **limit customers to one subscription** as a second guard against double purchases.
2. **Product, price and portal.** From the web container or a checkout of the repository:

   ```sh
   STRIPE_SECRET_KEY=sk_… APP_URL=https://harbr.one node scripts/stripe-setup.mts
   ```

   It creates the product, the price and the portal settings, or updates the portal settings if they exist, and prints `STRIPE_PRICE_ID` and `STRIPE_PORTAL_CONFIGURATION`. The product's tax code defaults to `txcd_10000000` (electronically supplied services); set `STRIPE_TAX_CODE` to use another.
3. **Webhook.** Add an endpoint for `<APP_URL>/api/stripe/webhook` with these events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`, `customer.subscription.pending_update_applied`, `customer.subscription.pending_update_expired`, `invoice.paid`, `invoice.payment_failed`. Its signing secret is `STRIPE_WEBHOOK_SECRET`.
4. Set the four `STRIPE_*` variables and redeploy.

The webhook handler verifies the signature, handles each event once, and re-reads the customer's subscription from Stripe instead of trusting the event's contents, so late, repeated or out-of-order events are harmless. For local development, `stripe listen --forward-to localhost:3000/api/stripe/webhook` forwards events and prints a signing secret.

## Admin panel

Set `SUPERADMIN_ACCOUNT` to the administrator's email. Signed in with that verified address, the navigation shows **Admin** below the email; `/admin` is a plain 404 for everyone else, and every admin action checks again on the server. The panel shows:

- **Usage:** for capacity planning. Space stored against space allotted (1 GB per free account, the paid blocks for paying ones), for free accounts, paying accounts and all together, with per-account averages and the share in use. Counts accounts with a redeemed invite; those still waiting for one are counted separately. Stored sizes are each account's latest measurement.
- **Pending reviews:** requests to grow past 1 TB. Approving raises that account's limit; the customer then adds the storage as usual.
- **Customers:** every account, newest first (the newest 200; search by email to reach the rest), with subscription state per account, and a refund that cancels the subscription at once and refunds either the unused time or the whole current period, through Stripe credit notes.
- **Invite codes:** create codes with a note and see which were redeemed.
- **Discount codes:** create Stripe coupons with a customer-facing code (percent or euro amount; first bill, a number of months, or forever; optional use limit and expiry), and turn codes off.

Admin actions are recorded in the audit log. The panel sits inside the dashboard, so the administrator's account needs storage of its own: redeem an invite with it first.

## Invites

From the admin panel, or from the web container's terminal:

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
