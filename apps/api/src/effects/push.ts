import { createOpaqueLink } from "@plannearby/api-contract";
import { createPushTranslator } from "@plannearby/i18n/push";
import type { Bindings } from "../bindings";
import { exists } from "../db/subquery";
import { at } from "../modules/access/policy";
import { liveContextPredicate } from "../modules/auth/session";
import { noticeLink, pushNoticeAllowed } from "../modules/notifications/policy";
import { createExpoPush, maxPushNotices, maxReceiptIds } from "../providers/expo-push";
import type { ExpoFetch, ExpoMessage } from "../providers/expo-push";
import type { ClaimedEffect } from ".";

// Notifications are durable recipient intents, not a transport payload. An
// orphaned, read or expired intent, or an installation without a live owner, needs no send.
const input = `notifications n JOIN (
    SELECT c.id AS context_id, c.account_id, c.business_id, c.role, g.membership_id
    FROM account_contexts c JOIN accounts a ON a.id = c.account_id AND a.state = 'active'
    LEFT JOIN membership_roles g ON g.id = c.role_grant_id AND g.granted_at <= ${at}
    WHERE ${liveContextPredicate} AND (c.role = 'customer' OR g.id IS NOT NULL)
  ) scope ON scope.context_id = n.context_id
  JOIN link_targets l ON ${noticeLink}`;
const eligible = `n.id = e.resource_ref AND n.read_at IS NULL AND (${pushNoticeAllowed})`;
const liveInstallations = "push_installations i JOIN sessions owner ON owner.id = i.session_id";
const liveInstallation = `i.account_id = scope.account_id AND i.state = 'active' AND owner.revoked_at IS NULL AND owner.expires_at > ${at}`;
const afterCursor = (cursor: string) => `i.id > coalesce(${cursor}, '')`;

export function remainingPush(cursor: string) {
  return exists(`SELECT 1 FROM ${input} WHERE ${eligible}
    AND EXISTS (SELECT 1 FROM ${liveInstallations} WHERE ${liveInstallation} AND ${afterCursor(cursor)})`);
}

const maxExpoSendCalls = 2;
const maxExpoReceiptCalls = 2;
export const pushNotificationEffect = {
  kind: "notification_push",
  eligible: remainingPush("e.push_cursor"),
  scrub: "resource_ref", // Retain only the notification ID in the ledger, never a device token.
  claimResource: `(SELECT json_object('kind', n.kind, 'token', n.link_token, 'locale', p.ui_locale,
    'installations', json((SELECT json_group_array(json_object('id', i.id, 'epoch', i.token_epoch, 'token', i.token))
      FROM ${liveInstallations} WHERE ${liveInstallation} AND ${afterCursor("e.push_cursor")} AND i.id <= c.push_through)))
    FROM notifications n JOIN account_contexts scope ON scope.id = n.context_id
    LEFT JOIN account_preferences p ON p.account_id = scope.account_id WHERE n.id = e.resource_ref)`,
} as const;

// Limit installation IDs before aggregating and fence only the admitted
// prefixes. The claim projects tokens for those prefixes in the same batch.
export function pushPrefixes(providerSlots: number) {
  return `admitted_push AS MATERIALIZED (
    SELECT e.id AS effect_id, installation.value AS installation_id
    FROM due e JOIN notifications n ON n.id = e.resource_ref
    JOIN account_contexts scope ON scope.id = n.context_id
    CROSS JOIN json_each((SELECT json_group_array(id) FROM (
      SELECT i.id FROM ${liveInstallations} WHERE ${liveInstallation} AND ${afterCursor("e.push_cursor")}
      ORDER BY i.id LIMIT ${maxPushNotices * maxExpoSendCalls}
    ))) installation
    WHERE e.kind = '${pushNotificationEffect.kind}'
    ORDER BY e.due_at, e.id, installation.value
    LIMIT ${maxPushNotices} * max(0, min(${maxExpoSendCalls}, ${providerSlots} - (SELECT count(*) FROM mail_due)))
  ), push_prefixes AS (SELECT effect_id, max(installation_id) AS through FROM admitted_push GROUP BY effect_id)`;
}

export function terminalPushState(current: string) {
  const rank = (value: string) => `CASE ${value} WHEN 'unknown' THEN 3 WHEN 'delivered' THEN 2 WHEN 'failed' THEN 1 ELSE 0 END`;
  return `CASE max(${rank(current)}, coalesce((SELECT max(${rank("result_code")})
    FROM effect_claims WHERE effect_id = e.id AND push_through IS NOT NULL), 0))
    WHEN 3 THEN 'unknown' WHEN 2 THEN 'delivered' WHEN 1 THEN 'failed' ELSE 'skipped' END`;
}

const receiptDelay = 15 * 60_000;
const maxDueReceipts = maxExpoReceiptCalls * maxReceiptIds;
interface Installation { id: string; epoch: number; token: string }
interface PushInput { kind: string; token: string; locale: string | null; installations: Installation[] }
interface DeviceResult { id: string; epoch: number; effectId: string }
export interface EffectOutcome { id: string; state: "skipped" | "failed" | "delivered" | "unknown" }

export async function dispatchPush(env: Bindings, jobs: readonly ClaimedEffect[], claim: string, now: number, fetcher?: ExpoFetch) {
  const outcomes: EffectOutcome[] = [];
  const messages: ExpoMessage[] = [];
  const deliveries: { installation: Installation; outcome: EffectOutcome }[] = [];
  for (const job of jobs) {
    const outcome: EffectOutcome = { id: job.id, state: "failed" };
    outcomes.push(outcome);
    if (!job.resource_ref) { outcome.state = "skipped"; continue; }
    const { kind, token, locale, installations } = JSON.parse(job.resource_ref) as PushInput;
    if (installations.length === 0) { outcome.state = "skipped"; continue; }
    let url: ExpoMessage["data"]["url"];
    try {
      url = createOpaqueLink(env.PUBLIC_APP_ORIGIN ?? "", token);
    } catch {
      continue; // Fail closed without a valid public HTTPS origin and opaque token.
    }
    const { t } = createPushTranslator(locale);
    const title = t("push.generic.title");
    const body = kind === "cover_offer" ? t("push.coverOffer.body")
      : kind === "crew_departed" ? t("push.crewDeparted.body")
      : kind === "place_invite" || kind === "place_transfer" || kind === "invitation" ? t("push.placeInvite.body") : t("push.generic.body");
    const data = { url };
    for (const installation of installations) {
      messages.push({ to: installation.token, title, body, data });
      deliveries.push({ installation, outcome });
    }
  }
  const statements: D1PreparedStatement[] = [];
  if (messages.length === 0) return { outcomes, statements };
  const tickets = await createExpoPush(env.EXPO_ACCESS_TOKEN, fetcher).send(messages);
  const accepted: (DeviceResult & { ticket: string })[] = [];
  const disabled: DeviceResult[] = [];
  for (let i = 0; i < deliveries.length; i++) {
    const { installation, outcome } = deliveries[i]!;
    const ticket = tickets[i];
    if (!ticket || ticket.state === "unknown") {
      outcome.state = "unknown";
    } else if (ticket.state === "accepted") {
      accepted.push({ ticket: ticket.id, id: installation.id, epoch: installation.epoch, effectId: outcome.id });
      if (outcome.state !== "unknown") outcome.state = "delivered";
    } else if (ticket.deviceNotRegistered) {
      disabled.push({ id: installation.id, epoch: installation.epoch, effectId: outcome.id });
    }
  }
  const { DB: db } = env;
  const fenced = `JOIN effect_claims c ON c.effect_id = row.value ->> 'effectId' AND c.claim_id = ? AND c.result_code IS NULL
    JOIN effect_outbox e ON e.id = c.effect_id AND e.state = 'claimed'`;
  if (accepted.length) statements.push(db.prepare(`INSERT INTO push_tickets (id, effect_id, installation_id, token_epoch, next_check_at, state)
    SELECT row.value ->> 'ticket', e.id, row.value ->> 'id', row.value ->> 'epoch', ?, 'due'
    FROM json_each(?) row ${fenced} WHERE 1 ON CONFLICT(id) DO NOTHING`)
    .bind(now + receiptDelay, JSON.stringify(accepted), claim));
  if (disabled.length) statements.push(db.prepare(`UPDATE push_installations SET state = 'disabled', updated_at = ?
    WHERE state = 'active' AND (id, token_epoch) IN (
      SELECT row.value ->> 'id', row.value ->> 'epoch' FROM json_each(?) row ${fenced})`)
    .bind(now, JSON.stringify(disabled), claim));
  return { outcomes, statements };
}

export async function sweepPushReceipts(env: Bindings, now = Date.now(), fetcher?: ExpoFetch): Promise<void> {
  const { DB: db } = env;
  const { results: tickets } = await db.prepare(`SELECT id FROM push_tickets WHERE state = 'due' AND next_check_at <= ?
    ORDER BY next_check_at, id LIMIT ${maxDueReceipts}`).bind(now).all<{ id: string }>();
  if (!tickets.length) return;
  const receipts = await createExpoPush(env.EXPO_ACCESS_TOKEN, fetcher).receipts(tickets.map(({ id }) => id));
  const outcomes = tickets.map(({ id }, i) => {
    const receipt = receipts[i];
    return { id, state: receipt?.state ?? "unknown", disable: receipt?.state === "rejected" && receipt.deviceNotRegistered };
  });
  const statements: D1PreparedStatement[] = [];
  if (outcomes.some(({ disable }) => disable)) statements.push(db.prepare(`UPDATE push_installations SET state = 'disabled', updated_at = ?
    WHERE state = 'active' AND (id, token_epoch) IN (
      SELECT t.installation_id, t.token_epoch FROM push_tickets t JOIN json_each(?) row ON t.id = row.value ->> 'id'
      WHERE t.state = 'due' AND t.next_check_at <= ? AND row.value ->> 'disable' = 1)`)
    .bind(now, JSON.stringify(outcomes.filter(({ disable }) => disable)), now));
  // Receipts are terminal transport evidence; missing/ambiguous is unknown.
  // The same ticket is never polled again and the original alert never retried.
  statements.push(db.prepare(`WITH outcomes AS MATERIALIZED (
      SELECT value ->> 'id' AS id, value ->> 'state' AS state FROM json_each(?))
    UPDATE push_tickets SET state = outcomes.state FROM outcomes
    WHERE push_tickets.id = outcomes.id AND push_tickets.state = 'due' AND push_tickets.next_check_at <= ?`)
    .bind(JSON.stringify(outcomes), now));
  await db.batch(statements);
}
