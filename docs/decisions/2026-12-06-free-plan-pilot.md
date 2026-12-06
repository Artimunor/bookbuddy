# Free-plan pilot without a domain

Status: decided by the owner on 6 December 2026. Applies until the exit conditions below are met.

## Decided

| Topic | Decision | Reason |
| --- | --- | --- |
| Hosting | Cloudflare Free plan. The web Worker is public on its `workers.dev` host and is the single origin; the API Worker has no public URL and is reached through the service binding. | No domain and no paid plan. One origin keeps session cookies, invitation links and the live socket as designed. |
| Sign-in mail | No Cloudflare Email Sending. Sign-in codes, invitation links and receipts are printed to the live Worker log (`wrangler tail`) and the operator hands them over out of band. | Email Sending needs an onboarded domain. Any configured real sender takes over the moment it exists. |
| Evidence storage | No R2. Photo and voice attachments answer 503; text flows work. | R2 is not enabled on the account. |
| Live socket | No rate limit in front of `GET /api/v1/live`. | A rate-limit rule needs a zone. |
| Data | No real operating area or business in this deploy. | Prove sign-in on both clients first. |
| Receipts | Printed and recorded as `operator-handoff`, not mailed. Pilot jobs are test jobs. | Same transport as sign-in mail. |

## Exception to the implementation plan

[The implementation plan](../architecture/fable-implementation-plan.md) says never to print real or generated codes, addresses or invite secrets. The handoff is a dated exception to that rule, allowed only with all three guard rails: an explicit production var, a deploy check that refuses any log storage while it is on, and a configured real sender always winning.

## Accepted risks

- Codes and addresses appear on a screen. Anyone with access to the account's live log can sign in as any user, as the operator already can through D1. The pilot is closed by construction: a stranger can request a code and cannot obtain it.
- Nothing stops a request before it is counted, so anyone who finds the URL can exhaust the daily allowances and take the app down until 00:00 UTC.
- The session is bound to the `workers.dev` host. Renaming the account subdomain or moving to a domain signs every browser out and invalidates issued invitation links and installed app builds.
- Cloudflare describes `workers.dev` as intended for non-business-critical projects and applies Browser Integrity Check to it.

## Exit conditions

- A domain exists: restore `send_email` and `MAIL_FROM`, delete `MAIL_OPERATOR_HANDOFF`, and add a rate-limit rule for `/api/v1/live`. Do this before the URL goes to anyone outside the pilot group.
- R2 is enabled: follow [Worker secrets and environment](../operations/secrets-and-environment.md) to restore the bucket. Do not remove the binding again once objects exist.

## Outside the repository

The operator sets the account's `workers.dev` subdomain in the dashboard under Workers & Pages, keeps a terminal on `wrangler tail` while people sign in, and passes each code over within its ten-minute lifetime. While the handoff is on, never enable Workers Logs in the dashboard and never redirect `wrangler tail` output to a file or any stored channel: the deploy check reads only `wrangler.jsonc`.
