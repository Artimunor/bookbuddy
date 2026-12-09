# Local construction demo

Copy `.dev.vars.example` to `.dev.vars` in this directory. From the repository root, run:

```sh
SEED_EMAIL_DOMAIN=plannearby.test bun scripts/seed.ts --scenario construction --until quote-issued --reset
```

The command above applies migrations and uses only local Wrangler state under `apps/api/.wrangler/state`; `--reset` deletes its D1 database files, not other local resources. Without `--reset`, seed only into a fresh database. It prints the synthetic account emails and roles. Available checkpoints are `request-sent`, `assessment-done`, `quote-issued`, `quote-approved`, `visit-booked`, `crew-confirmed`, `dropout`, `cover-offered`, `cover-accepted`, `cover-confirmed`, `on-the-way`, `checked-in`, `briefed`, `work-started`, `work-finished`, `checked-out`, `completion-submitted`, `signed-off`, `bill-issued`, and `paid-recorded`. The snapshot uses the actual November 2026 story timestamps; seeded quotes expire on 30 November 2026.

Run `bun run dev:api` from the repository root with Node.js 22.12 or later on `PATH`. Wrangler's `dev` proxy needs Node to forward requests to Miniflare. The local migration and seed commands still work under Bun.

## Bun-only portal demo

With `.dev.vars` copied from the example, run from the repository root:

```sh
db=apps/api/.wrangler/bun-dev/plannearby.sqlite
SEED_EMAIL_DOMAIN=$(awk -F= '/^# SEED_EMAIL_DOMAIN=/{print $2}' apps/api/.dev.vars.example) \
  bun scripts/seed.ts --scenario construction --until quote-issued --reset --target bun-sqlite "$db"
bun apps/api/dev/server.ts "$db"
```

Run `bun run dev:web` in another terminal. Open `/portal/sign-in` on the Vite origin and use the synthetic customer printed by the seed command. The example enables `OTP_MAIL_DEV`, `OTP_DEV_LOG_CODE`, and a synthetic fixture code; the API terminal logs `plannearby.mail.fixture_code` for that mailbox. Keep the same `OTP_HMAC_KEY` when seeding and signing in. Do not set these fixture flags or deploy the example secrets in production. The Worker refuses mail delivery when any fixture flag is present.

The API listens only on loopback and uses the real Hono routes, migrations, SQL and outbox consumer. It does not emulate Cloudflare queue delivery, live updates or evidence storage, and it does not call external mail or push providers. The SQLite file persists between runs and is separate from Wrangler's state. Stop the API before replacing that file with `--reset`.

To issue a first quote through the app, seed through `assessment-done` instead. It leaves BB-1042 assigned to Mateo with a finished assessment and no quote. `EXPO_PUBLIC_PLANNEARBY_LOCAL_WEB=1 bun run export:preview` exports the real Expo routes rather than the screen catalog. Serve that export on a loopback origin with a same-origin `/api` proxy to the Bun API, preserving `Host` and `Origin`. This export uses the API’s HttpOnly session cookie; the native bearer flow and ordinary screen-catalog export are unchanged.

## Cloudflare deployment

See [Cloudflare account and Wrangler profile](../../docs/operations/cloudflare-auth.md) for account setup and deployment, and [Worker secrets and environment](../../docs/operations/secrets-and-environment.md) for resource names, secrets, and local overrides.

The deployed pilot has no sending domain, so mail goes to the operator's live log; see [the pilot decision](../../docs/decisions/2026-12-06-free-plan-pilot.md). Real mail is set up in [Email Sending](../../docs/operations/secrets-and-environment.md#cloudflare-email-sending). The Bun-only demo uses neither.

## Production live upgrades

The Worker rejects malformed credentials before routing, but only an edge rule can limit requests carrying well-formed, unknown credentials. A `workers.dev` deployment has no zone and so no such rule; the pilot accepts that ([decision](../../docs/decisions/2026-12-06-free-plan-pilot.md)). Once a domain exists, add a rate-limiting rule for `GET` requests whose URI path is exactly `/api/v1/live`, counted by source IP, before the URL leaves the pilot group.

The pilot uses one hibernating Durable Object with a pool of 128 open sockets. Each business may use 32 sockets; each customer account may use 4. A session may use 4 sockets across all topics. If a new socket would exceed the session limit, it replaces that session's oldest socket, provided the pool and the destination bucket have room after replacement. The object rejects a full pool or a known full bucket before reading D1. For an opaque credential it has not seen on an open socket, it checks the bucket after the single authorization read, before accepting the socket.

The object tags sockets by topic for invalidations and by session for sign-out. If measured pilot traffic outgrows that object, shard by topic and account for cross-shard session closure before switching routing.
