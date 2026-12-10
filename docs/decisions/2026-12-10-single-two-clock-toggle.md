# Single two-clock toggle

Status: decided on 10 December 2026. Supersedes the separate timezone-sharing toggle from the 2026-11-24 security review resolution.

## Decided

| Topic | Decision | Reason |
| --- | --- | --- |
| Timezone sharing consent | Combine dual-clock display and foreman timezone visibility into a single opt-in toggle whose hint discloses crew visibility. | Two separate settings added setup and preference friction for a single user mental model; showing the requester's time zone to the job's foreman is part of turning the second clock on. |
| Setup default | Start the toggle off during account setup on both web and mobile. | Sharing the requester's time zone must remain an explicit opt-in rather than a pre-checked default. |
| Legacy accounts | Reset non-consenting accounts to off, clear saved display zones on off rows, and bump preference revisions during migration. | Those accounts never agreed to foreman visibility, off rows must not retain a zone, and stale two-switch sessions must reload before saving. |

## Rollout order

Do not run the combined root deploy script for this cutover: it applies D1 migrations before deploying web, which would break the pre-cutover web bundle against the new contract.

1. Deploy web first: `bun run --cwd apps/web deploy`. Keep the window before the API deploy short; any opt-ins saved against the old API before migration `0017` runs are reset cleanly when `0017` applies.
2. Deploy the API via `bun run --cwd apps/api deploy` so migration `0017` applies before the new Worker deploys. **Never** run a bare `wrangler deploy` ahead of `0017`: doing so would temporarily expose `display_zone` to foremen for legacy `two_clock = 1, share_display_zone = 0` accounts.
3. Expect a brief sign-in/session outage between `0017` applying and the new Worker taking traffic: the old Worker fails closed on session reads once `share_display_zone` is dropped, and a failed Worker deploy leaves that outage open until the deploy succeeds.
4. Rebuild and ship mobile alongside the API cutover: pre-cutover mobile builds fail session response validation (`INVALID_RESPONSE`) once the removed field is absent.
