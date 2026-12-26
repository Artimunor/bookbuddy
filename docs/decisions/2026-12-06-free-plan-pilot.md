# Free-plan pilot

Status: decided by the owner on 6 December 2026. Applies until the exit conditions below are met.

## Decided

| Topic | Decision | Reason |
| --- | --- | --- |
| Hosting | Cloudflare Free plan. The web Worker is public on its `workers.dev` host and is the single origin; the API Worker has no public URL and is reached through the service binding. | Initially no domain and no paid plan (2026-12-06); web hosting stays on `workers.dev` on Free. One origin keeps session cookies, invitation links and the live socket as designed. |
| Sign-in mail | Decided 2026-12-10 (superseding the 2026-12-06 operator handoff): a domain now exists (`mail.plannearby.com` is onboarded at Cloudflare), mail moved to Resend (EU region), and switching to Cloudflare Email Sending now waits on Workers Paid. | Cloudflare Email Sending on Workers Free reaches only verified destination addresses; Resend's free tier reaches arbitrary recipients. |
| Evidence storage | Decided 2026-12-26 (superseding no R2 on 2026-12-06): photos and voice notes are on, stored in a private R2 bucket in the EU jurisdiction and sent through the API Worker without access keys. | The owner enabled R2 and wants files routed internally; the EU jurisdiction guarantees where they are stored. |
| Live socket | No rate limit in front of `GET /api/v1/live`. | A rate-limit rule needs a zone. |
| Data | No real operating area or business in this deploy. | Prove sign-in on both clients first. |
| Receipts | Sent through Resend; receipts refused during quota exhaustion are not re-mailed. | Same transport as sign-in mail; pilot jobs are test jobs. |

## Accepted risks

- Nothing stops a request before it is counted, so anyone who finds the URL can exhaust the daily allowances and take the app down until 00:00 UTC.
- The session is bound to the `workers.dev` host. Renaming the account subdomain or moving to a domain signs every browser out and invalidates issued invitation links and installed app builds.
- Cloudflare describes `workers.dev` as intended for non-business-critical projects and applies Browser Integrity Check to it.

## Exit conditions

- The web app moves to a custom domain: add a rate-limit rule for `/api/v1/live`. Do this before the URL goes to anyone outside the pilot group.

## Outside the repository

The operator sets the account's `workers.dev` subdomain in the dashboard under Workers & Pages.
