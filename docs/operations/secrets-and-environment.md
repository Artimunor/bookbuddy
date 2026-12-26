# Worker secrets and environment

## Production configuration

Before the first deploy, provision D1 database `plannearby-db` and queue `plannearby-effects` in the Plan Nearby Cloudflare account. The API deploy applies the existing D1 migrations and creates the `LiveTopic` Durable Object namespace through its Worker migration.

In `apps/api/wrangler.jsonc`, fill in the account and production D1 IDs, then set the vars under `env.production.vars`:

| Var | Value |
|---|---|
| `PUBLIC_APP_ORIGIN` | The public HTTPS origin of the portal. Invitation links use this origin, and the web deploy reads it for the CSP. |

## Resend (production mail)

1. Add and verify `mail.plannearby.com` in Resend using the **EU** region, and publish the DNS records Resend supplies.
2. Create a **sending-only** API key restricted to `mail.plannearby.com`.
3. From `apps/api`, store the key as a Worker secret and then deploy:

```sh
bunx --no-install wrangler secret put RESEND_API_KEY --env production
```

Free-tier limits are 100 emails per UTC day, 3,000 per month, and 10 requests per second per team; Resend retains message content for 30 days. Provider refusals are visible on Resend's Logs page.

`SUPPORT_EMAIL` is the one address that receives support messages. They count against the same limits as sign-in codes.

## Cloudflare Email Sending

1. Email Sending needs a domain onboarded to the account. On the Free plan it reaches only verified destination addresses, enough for a closed tester list; sign-in and invitations for arbitrary recipients need **Workers Paid**. With Free, add each tester as a verified destination.
2. In **Email Service → Email Sending → Onboard Domain**, onboard a dedicated sending subdomain and verify the DNS records Cloudflare supplies for SPF, DKIM, DMARC and bounce handling. Do not enable **Email Routing** or change the existing inbound MX records.
3. When switching to Cloudflare Email Sending, add an unrestricted `SEND_EMAIL` binding in `env.production` (if a sender allowlist is configured, include `MAIL_FROM`).

## API Worker secrets

Set up the [Plan Nearby Wrangler profile](cloudflare-auth.md) first. From `apps/api`, run the applicable commands and enter each value at Wrangler's prompt. Do not put values in command arguments, `wrangler.jsonc`, or a tracked file. Never reuse the local fixture keys.

```sh
bunx --no-install wrangler secret put OTP_HMAC_KEY --env production
bunx --no-install wrangler secret put EFFECTS_ENCRYPTION_KEY --env production
bunx --no-install wrangler secret put SYNC_CURSOR_HMAC_KEY --env production
bunx --no-install wrangler secret put RESEND_API_KEY --env production
bunx --no-install wrangler secret put SUPPORT_EMAIL --env production
```

## R2 evidence storage

The production config has no R2 binding, so photo and voice attachments answer 503. To enable them, enable R2 on the account, create the private bucket `plannearby-evidence`, add a CORS rule for the web origin and a lifecycle rule that aborts incomplete multipart uploads, and create S3 credentials. Then restore the `EVIDENCE` binding and the `R2_ACCOUNT_ID` and `R2_EVIDENCE_BUCKET` vars (the bucket name must match the binding) in `env.production`, and set the credentials:

```sh
bunx --no-install wrangler secret put R2_ACCESS_KEY_ID --env production
bunx --no-install wrangler secret put R2_SECRET_ACCESS_KEY --env production
```

Set these only for the corresponding enabled features. For `CASE_STEWARD_ACCOUNT_ID`, verify the production case steward independently; do not copy the fixture account ID.

```sh
bunx --no-install wrangler secret put CASE_STEWARD_ACCOUNT_ID --env production
bunx --no-install wrangler secret put EXPO_ACCESS_TOKEN --env production
bunx --no-install wrangler secret put GOOGLE_TRANSLATION_CREDENTIAL --env production
```

`GOOGLE_TRANSLATION_CREDENTIAL` is the full JSON key of a Google Cloud service account. Translation also needs these under `env.production.vars`:

| Var | Value |
|---|---|
| `GOOGLE_TRANSLATION_PROJECT` | The Google Cloud project ID. |
| `CHAT_TRANSLATION_PAIRS` | Language pairs for chat, such as `[["es","en-GB"]]`. |
| `DOCUMENT_TRANSLATION_PAIRS` | Pairs for requests, quotes, changes and terms, in the same format. The source must be `es`, `en`, `pt` or `de`. |

## CARTO basemap keys

CARTO's free basemap API key portal (`https://carto.com/basemaps/apikey`) allows up to 1,000,000 commercial tile requests per month counted across all keys on the account and across both raster and vector services. Since 25 September 2026, requests without a key return "API KEY REQUIRED" placeholder tiles.

CARTO website restrictions match host names only—do not include a scheme (`https://`), port, or path. Matching is exact per host, so add `www.plannearby.com` as a separate entry if served. Provision separate keys by surface:

- **Production web:** Create a key restricted to the production host (e.g., `plannearby.com`) and put `VITE_PLANNEARBY_CARTO_BASEMAPS_KEY` in `apps/web/.env.production.local` or the deploy shell.
- **Local web development:** Create a separate key restricted to `localhost` and `127.0.0.1` and put `VITE_PLANNEARBY_CARTO_BASEMAPS_KEY` in `apps/web/.env.development.local`.
- **Mobile (iOS / Android):** Create a separate key with **no website restriction** (native image requests send no `Referer` header) and put `PLANNEARBY_CARTO_BASEMAPS_KEY` in `apps/mobile/.env` or the deploy shell.

## Local overrides

Copy `apps/api/.dev.vars.example` to `apps/api/.dev.vars`. Wrangler loads this ignored file for local development; local D1, R2, and queue emulation do not require a Cloudflare login or real IDs. Add any other local Worker var overrides there, not in the production config.

Run `wrangler dev` without `--env production`. Local Wrangler has no mail transport configured; for synthetic OTPs use the isolated Bun demo API, not Wrangler's mail simulator.

`OTP_MAIL_DEV`, `OTP_DEV_LOG_CODE`, and `OTP_DEV_TEST_CODE` are local fixtures, not production secrets. Do not set them in production, even to false: their presence disables production mail delivery.
