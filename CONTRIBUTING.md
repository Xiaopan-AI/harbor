# Contributing to Harbor

Small, focused pull requests are welcome. Open an issue before a substantial design change. Keep tokens, secrets, database dumps and personal file names out of issues, commits and logs.

## Layout

| Path | What |
| --- | --- |
| `gateway/` | S3 gateway: Node (no npm dependencies) around a pinned rclone. `src/edge.mjs` is the deny-only proxy, `src/keys.mjs` the key cache and quota ledger, `src/auth-proxy.mjs` rclone's auth proxy, `src/admin.mjs` the private admin listener. |
| `web/` | Next.js dashboard and internal API, Drizzle ORM on Postgres, Logto sign-in, Stripe billing. Migrations are in `web/drizzle/`. Billing rules (prices, limits, refunds) are pure functions in `web/src/lib/plans.ts`; Stripe calls live in `web/src/lib/stripe.ts`. |
| `web/src/content/resources/` | The public comparison pages at `/resources`, one TypeScript file per competitor. See below. |
| `docs/` | Configuration, deployment and the Coolify staging guide. |

## Tests

Node 24 for both packages. Docker for the gateway's end-to-end tests.

```sh
# Gateway
cd gateway
npm test
docker build -t harbor-gateway:test .
HARBOR_TEST_IMAGE=harbor-gateway:test node --test --test-timeout=300000 test/integration.test.mjs

# Web
cd web
npm ci
npm run typecheck && npm test
npm run build
```

The end-to-end tests run the real gateway image with a stub web app and a local folder as storage, use synthetic keys, and clean up their containers. They never contact pCloud. CI runs all of the above on every pull request and on pushes to `staging` and `main`. The deployment images only build, so CI is the only place the type check and tests run: merge only when it passes.

For a database change, edit `web/src/db/schema.ts` and run `npm run db:generate` to add a migration. Migrations must keep the previous release working (add, don't rename or drop), because the old version runs during a rolling update.

## Comparison pages

Each page under `/resources` is a file in `web/src/content/resources/` that exports an `Article` and is listed in `index.ts`. The rules:

- **Sourced:** every claim about a competitor comes from that competitor's own pages, listed in `sources`, with the date in `checked`. Update `checked` and `updated` whenever you re-verify prices.
- **Fair:** fill in `chooseThem` with real reasons to pick the competitor, and say where it is better, including the sizes at which it costs less.
- **Costs:** `costs` gives the competitor's monthly storage price at 100 GB, 500 GB, 1 TB and 2 TB, before tax, in its own currency; harbr.one's side is computed from `harborMonthly`. Say what the figure leaves out in `costNote`. Euro and dollar prices are not converted, so never call harbr.one cheaper where the two are close.
- **Consistent:** take harbr.one's own facts from `harbor.ts`, and change them there when the service changes.
- **Named:** user-facing copy says "harbr.one", never "Harbor".
- **Plain:** write for people who want backups to just work, not for storage engineers. Say "a lock that stops backups being deleted", not the API name alone; skip protocol details. The pitch is simple, set up once, low cost: most people never outgrow the 500 GB plan.
- **Short descriptions:** keep `description` under 160 characters, because search engines cut it there.

## Pages without analytics

The Overview page shows customers' file and folder names (its bucket explorer), the access keys page shows secrets and the admin panel moves money, so Google Tag Manager never runs there (`NO_ANALYTICS` in `web/src/app/analytics.tsx`); it also never runs for a signed-in visitor (`web/src/app/layout.tsx`), and `web/src/proxy.ts` sets a nonce-based content security policy on every page. Load any new script with `next/script` and the layout's nonce. Such pages are entered and left with full page loads, so they never share a browser page with a running Tag Manager: use `AppLink` (from `web/src/app/analytics.tsx`) instead of `<Link>` for links to them and for any link that can appear on them, such as the navigation. `web/test/analytics.test.ts` checks this.

## Before opening a pull request

- Add a test that fails without your change, where one is practical.
- Run the tests above.
- Document new or changed settings in the relevant `.env.example` and `docs/configuration.md`, and update `README.md`, `SECURITY.md` or `docs/` when behaviour changes.
- Keep secrets out of logs, error messages, process arguments, image layers and Git.
- Say what you tested and what still needs checking against a real storage provider or backup client.

Use Conventional Commit titles, such as `fix(gateway): refuse undeclared upload sizes`. Contributions are made under the project's MIT License.

## Releases

The version is `version` in `web/package.json` and `gateway/package.json`; keep the two equal. It follows [semantic versioning](https://semver.org) and is shown under the logo in the signed-in sidebar, with the deployed commit when the host provides `SOURCE_COMMIT` (not on production, where `PUBLIC_INDEXING=true`).

Pull requests go to `main`, which is production. The staging environment is normally stopped; it is started only for a change that needs testing in an environment of its own, such as a risky migration or a billing change.

To release a version without staging, set the new version in both `package.json` files in a pull request to `main` (see step 1 for the command), then tag `main` as in step 3.

For a release tested on staging, first bring `staging` up to date with `main`, then:

1. In a pull request to `staging`, set the new version in both `package.json` files (and their lockfiles, with `npm version <x.y.z> --no-git-tag-version` in each directory).
2. Open a pull request from `staging` to `main` and merge it with **Create a merge commit**, never squash or rebase, so `main` keeps `staging`'s commits and the next release shows only new work.
3. Tag the merge commit on `main` and publish a release:
   ```sh
   git fetch origin && git tag -a vX.Y.Z origin/main -m "vX.Y.Z" && git push origin vX.Y.Z
   gh release create vX.Y.Z --generate-notes
   ```

Versions are released once, from `main`. Staging shows the upcoming version with its commit, which tells its builds apart.
