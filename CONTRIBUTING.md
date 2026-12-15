# Contributing to Harbor

Small, focused pull requests are welcome. Open an issue before a substantial design change. Keep tokens, secrets, database dumps and personal file names out of issues, commits and logs.

## Layout

| Path | What |
| --- | --- |
| `gateway/` | S3 gateway: Node (no npm dependencies) around a pinned rclone. `src/edge.mjs` is the deny-only proxy, `src/keys.mjs` the key cache and quota ledger, `src/auth-proxy.mjs` rclone's auth proxy, `src/admin.mjs` the private admin listener. |
| `web/` | Next.js dashboard and internal API, Drizzle ORM on Postgres, Logto sign-in. Migrations are in `web/drizzle/`. |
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

The end-to-end tests run the real gateway image with a stub web app and a local folder as storage, use synthetic keys, and clean up their containers. They never contact pCloud. CI runs all of the above on every pull request.

For a database change, edit `web/src/db/schema.ts` and run `npm run db:generate` to add a migration. Migrations must keep the previous release working (add, don't rename or drop), because the old version runs during a rolling update.

## Before opening a pull request

- Add a test that fails without your change, where one is practical.
- Run the tests above.
- Document new or changed settings in the relevant `.env.example` and `docs/configuration.md`, and update `README.md`, `SECURITY.md` or `docs/` when behaviour changes.
- Keep secrets out of logs, error messages, process arguments, image layers and Git.
- Say what you tested and what still needs checking against a real storage provider or backup client.

Use Conventional Commit titles, such as `fix(gateway): refuse undeclared upload sizes`. Contributions are made under the project's MIT License.
