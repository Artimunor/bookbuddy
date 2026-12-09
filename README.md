# Plan Nearby

Accountable local repairs, small renovations, and crew coordination across language barriers.

Plan Nearby is a Bun + TypeScript monorepo containing the Cloudflare Workers API, the localized public website and customer web portal (`plannearby.com`), the Expo iOS/Android field app, and five shared domain, contract, i18n, and design-token packages.

## Monorepo Layout

```text
apps/
  api/               Hono API Worker (Cloudflare Workers, D1, Durable Objects, Queues, R2)
  web/               React DOM + Tailwind + Vite public site, commercial deck (/deck), and owner portal (/portal)
  mobile/            Expo Router iOS & Android app for foremen, crews, provider admins, and customers
packages/
  design-tokens/     Beacon semantic design tokens → CSS variables and native style tokens
  i18n/              Compiled FormatJS ICU catalogs (en, pt-PT) with typed per-surface translators
  domain/            Pure IDs, statuses, site-time formatting, and portable business rules
  api-contract/      Zod route definitions, wire schemas, DTOs, and canonical link contracts
  api-client/        Typed HTTP/WebSocket transport client with injected session credentials
scripts/
  check-layout.ts    Workspace dependency boundary, pin parity, and Worker route guard
  check-wrangler.ts  Shared Cloudflare account, compatibility date, and mail safety checks
  typecheck.ts       Workspace-ordered TypeScript verification across all apps and packages
  generate-icons.ts  Deterministic web and mobile icon generator and check
  seed.ts            Local-only D1 seed loader for development scenarios
```

### Dependency Boundaries

```text
packages/design-tokens ─────────────────────────┬──▶ apps/web
packages/i18n          ────────────────────┬────┼──▶ apps/mobile
packages/domain        ──▶ api-contract ───┼────┴──▶ apps/api
                             └──▶ api-client ──▶ apps/web, apps/mobile
```

- Shared packages contain portable TypeScript only — no cross-platform JSX or UI widgets.
- Neither `apps/web` nor `apps/mobile` may import Worker or D1 internals from `apps/api`.
- All internal dependencies use `workspace:*` and are enforced by `bun run check-layout`.

## Common Commands

```sh
# Full verification suite (layout, typecheck, i18n, tokens, icons, wrangler, tests)
bun run check

# Individual checks
bun run check-layout
bun run typecheck
bun run i18n:check
bun run tokens:check
bun run icons:check
bun run check:wrangler
bun test

# Local development
bun run db:migrate:local
bun run dev:api          # Local Wrangler Worker on :8787
bun run dev:web          # Vite dev server with /api proxy
bun run dev:mobile       # Expo dev client Metro bundler
bun run dev:demo         # Isolated local API + web demo with seeded scenarios

# Production web build (Vite + localized static HTML prerender)
bun run build:web
```

## Web Routes (`apps/web`)

| Route | Purpose |
| --- | --- |
| `/` → `/en/` or `/pt-PT/` | Localized public landing page (prerendered static HTML) |
| `/deck` → `/en/deck` or `/pt-PT/deck` | Interactive 12-slide Commercial Deck (presentation & printable overview modes) |
| `/services`, `/services/repairs` | Local repair scope, workflow, and operating standards |
| `/book` | Request walkthrough and entry into the owner portal |
| `/help`, `/privacy`, `/terms` | Public FAQ, data practices, and booking terms |
| `/portal/sign-in`, `/portal/register` | Passwordless email + 6-digit code sign-in and account creation |
| `/portal/*`, `/l/:opaque` | Authenticated customer portal and verified deep links |

## Architecture & Research

- [Platform architecture](docs/architecture/mobile-tech-stack.md)
- [Beacon implementation plan](docs/architecture/fable-implementation-plan.md)
- [Owner decisions](docs/decisions/2026-11-23-open-questions.md)
- [Product brief](docs/reports/2026-11-21-builders-company-idea.md)
- [European markets research](research/markets/markets.md)
- [Competitor landscape](research/competitors/competitors.md)
