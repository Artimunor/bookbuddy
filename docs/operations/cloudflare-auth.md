# Cloudflare account and Wrangler profile

Plan Nearby pins its Cloudflare account in `apps/api/wrangler.jsonc` and `apps/web/wrangler.jsonc`. For initial setup, replace `<CLOUDFLARE_ACCOUNT_ID>` in both files with the Plan Nearby account ID. Set the API's `database_id` for `plannearby-db` in `env.production.d1_databases`. See [Secrets and environment](secrets-and-environment.md) for the remaining production values and resource names.

`bun run check:wrangler` checks that the Workers share an account ID and compatibility date. It accepts placeholders for local work. `bun run check:wrangler --deploy` rejects unresolved placeholders before any remote migration or deploy.

## Bind the profile once per machine

Install the project's dependencies and have Node.js 22.12 or later on `PATH`; Wrangler uses Node for deployment and for the local dev proxy. Wrangler 4.167.0 supports named OAuth profiles. From the repository root, put the API workspace's pinned Wrangler on `PATH` and run:

```sh
export PATH="$PWD/apps/api/node_modules/.bin:$PATH"
bunx wrangler auth create plannearby
bunx wrangler auth activate plannearby .
```

The first command opens a browser for OAuth consent. Sign in with the Cloudflare user that has access to the Plan Nearby account. The second command binds this checkout to the profile, and Wrangler inherits the binding in its app directories.

Do not put `CLOUDFLARE_API_TOKEN` in `.env` or export it in the shell: an API token overrides the profile. Do not set `CLOUDFLARE_ACCOUNT_ID`; the Worker configs select the account directly.

## Deploy the API

From the repository root:

```sh
bun run --cwd apps/api deploy
```

To apply only the migrations, run `bun run --cwd apps/api db:migrate:remote`; it targets the same environment. The warm-up waits three seconds only if Wrangler refreshes the token; D1 can briefly reject a newly refreshed token with HTTP 403 (code 7403). If authentication fails, the script stops before migrating.

Production D1 rejects a statement whose expression tree is deeper than 100 (`SQLITE_ERROR`), although Cloudflare's [limits page](https://developers.cloudflare.com/d1/platform/limits/) does not list it; probes against `plannearby-db` established this on 6 December 2026. The API suite enforces a margin below 100 for the statements its tests prepare, so deploying needs the `sqlite3` shell on `PATH`. If production still rejects one, its log shows `Expression tree is too large`.

Before the API's first deploy, the account needs a `workers.dev` subdomain: open **Workers & Pages** in the dashboard once, and read or change it there. It becomes part of the public origin, so set `PUBLIC_APP_ORIGIN` to `https://plannearby-web.<subdomain>.workers.dev`.

For the portal deployment, see [Hosting on Cloudflare](../../apps/web/README.md#hosting-on-cloudflare).
