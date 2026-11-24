import { invitationMailEffect } from "../modules/access/mail";
import { caseSweepStatements, completionSweepStatements } from "../modules/aftercare";
import { loadDeliveryKey } from "../modules/auth/crypto";
import { otpEmailEffect } from "../modules/auth/mail-effect";
import { commercialMailEffect } from "../modules/commercial/mail";
import type { Bindings } from "../bindings";
import { createMailDelivery } from "../providers/mail";
import type { MailMessage, MailResult } from "../providers/mail";
import type { ExpoFetch } from "../providers/expo-push";
import type { TranslationFetch } from "../providers/translate";
import { dispatchPush, pushNotificationEffect, pushPrefixes, remainingPush, sweepPushReceipts, terminalPushState } from "./push";
import { chatTranslationEffect, dispatchTranslation, publishTranslationHints, recoverTranslations } from "./translate";
import type { TranslationThread } from "./translate";

// Durable intent data stays in D1. Queue wakeups carry keys only.
export interface EffectsWake {
  readonly workKeys: readonly string[];
}

export interface ClaimedEffect { id: string; kind: string; resource_ref: string }
type ClaimedRow = ClaimedEffect & { attempt: number; lease_until: number };
type MailOutcome = { id: string; attempt: number } & (MailResult | { state: "released" });
interface ClaimDefinition {
  readonly kind: string;
  // Trusted SQL fragments. `eligible` may reference the outbox alias `e`.
  readonly eligible: string;
  readonly scrub: string;
  // Optional projection of a durable reference, loaded in the claim statement.
  readonly claimResource?: string;
}

export interface EffectHandler extends ClaimDefinition {
  prepareMail(key: CryptoKey, job: ClaimedEffect): Promise<MailMessage | null>;
}

const mailHandlers: readonly EffectHandler[] = [otpEmailEffect, invitationMailEffect, commercialMailEffect];
const mailKinds = mailHandlers.map(({ kind }) => `'${kind}'`).join(", ");
const mailByKind = new Map(mailHandlers.map((handler) => [handler.kind, handler]));
const mailEligible = `CASE e.kind ${mailHandlers.map((h) => `WHEN '${h.kind}' THEN (${h.eligible})`).join(" ")} ELSE 0 END`;
const handlers: readonly ClaimDefinition[] = [...mailHandlers, pushNotificationEffect, chatTranslationEffect];
const knownKinds = handlers.map(({ kind }) => `'${kind}'`).join(", ");
const eligible = `CASE e.kind ${handlers.map((h) => `WHEN '${h.kind}' THEN (${h.eligible})`).join(" ")} ELSE 0 END`;
const scrub = `CASE kind ${handlers.map((h) => `WHEN '${h.kind}' THEN (${h.scrub})`).join(" ")} ELSE resource_ref END`;
const claimResource = `CASE e.kind ${handlers.filter((h) => h.claimResource)
  .map((h) => `WHEN '${h.kind}' THEN (${h.claimResource})`).join(" ")} ELSE e.resource_ref END`;
const maxClaim = 32;
const maxMailClaim = 16;
// Per invocation, reserve 1 D1 claim, up to 16 D1 mail starts, 1 D1
// result, up to 32 translation requests and 96 hints, plus 4 scheduled
// receipt calls. Mail and Expo sends share the remaining 17 slots.
const mailAndPushSlots = maxMailClaim + 1;
const maxMailAttempts = 3;
const mailRetryDelayMs = 60_000;
const leaseMs = 60_000;
const effectClock = "WITH clock(at) AS (VALUES (?))";
const claimClock = `${effectClock}, case_steward_config(account_id) AS (VALUES (?))`;

export async function runEffectBatch(env: Bindings, keys: readonly string[] | null, now = Date.now(),
  expoFetch?: ExpoFetch, translationFetch?: TranslationFetch): Promise<void> {
  if (keys?.length === 0) return;
  const { DB: db } = env;
  const claim = crypto.randomUUID();
  const target = keys === null
    ? "e.kind IN (" + knownKinds + ")"
    : "e.id IN (SELECT value FROM json_each(?)) AND e.kind IN (" + knownKinds + ")";
  const keyArgs = keys === null ? [] : [JSON.stringify(keys)];
  const steward = env.CASE_STEWARD_ACCOUNT_ID ?? null;
  // Claim + input in one transactional batch. Bound each sweep; pending work
  // left by a missed wake stays in the ledger for the next scheduled pass.
  const claimResults = await db.batch([
    ...(keys === null ? [...completionSweepStatements(now), ...caseSweepStatements(now, env.CASE_STEWARD_ACCOUNT_ID)]
      .map(({ sql, params }) => db.prepare(sql).bind(...params ?? [])) : []),
    db.prepare(`${claimClock}, expired AS MATERIALIZED (
        SELECT e.id, c.push_through,
          CASE WHEN e.kind IN (${mailKinds}) AND c.started_at IS NULL THEN 'pending'
            WHEN e.kind = '${pushNotificationEffect.kind}' AND e.expires_at > (SELECT at FROM clock)
              AND ${remainingPush("c.push_through")} THEN 'pending'
            ELSE 'unknown' END AS next_state
        FROM effect_outbox e JOIN effect_claims c ON c.effect_id = e.id
        WHERE e.state = 'claimed' AND ${target} AND c.result_code IS NULL AND c.lease_until <= (SELECT at FROM clock)
        ORDER BY e.due_at, e.id LIMIT ${maxClaim})
      UPDATE effect_outbox SET state = expired.next_state, push_cursor = coalesce(expired.push_through, push_cursor),
        resource_ref = CASE WHEN expired.next_state = 'pending' THEN resource_ref ELSE ${scrub} END
      FROM expired WHERE effect_outbox.id = expired.id`).bind(now, steward, ...keyArgs),
    db.prepare(`UPDATE effect_claims SET result_code = CASE
        WHEN e.kind IN (${mailKinds}) AND started_at IS NULL THEN 'released' ELSE 'unknown' END
      FROM effect_outbox e WHERE effect_claims.effect_id = e.id AND e.state IN ('pending', 'unknown')
        AND ${target} AND result_code IS NULL AND lease_until <= ?`).bind(...keyArgs, now),
    db.prepare(`${claimClock}, skipped AS MATERIALIZED (
        SELECT e.id, CASE WHEN e.kind = '${pushNotificationEffect.kind}' AND e.push_cursor IS NOT NULL
          THEN ${terminalPushState("'skipped'")} ELSE 'skipped' END AS next_state
        FROM effect_outbox e WHERE e.state = 'pending' AND ${target} AND e.due_at <= ?
          AND (e.expires_at <= ? OR NOT (${eligible})) ORDER BY e.due_at, e.id LIMIT ${maxClaim})
      UPDATE effect_outbox SET state = skipped.next_state, resource_ref = ${scrub}
      FROM skipped WHERE effect_outbox.id = skipped.id`).bind(now, steward, ...keyArgs, now, now),
    db.prepare(`${claimClock}, due AS MATERIALIZED (
        SELECT e.id, e.kind, e.due_at, e.expires_at, e.resource_ref, e.push_cursor FROM effect_outbox e
        WHERE e.state = 'pending' AND ${target} AND e.due_at <= ? AND e.expires_at > ? AND (${eligible})
        ORDER BY e.due_at, e.id LIMIT ${maxClaim}
      ), mail_due AS (
        SELECT id FROM due WHERE kind IN (${mailKinds}) ORDER BY due_at, id LIMIT ${maxMailClaim}
      ), ${pushPrefixes(mailAndPushSlots)}, attempts AS MATERIALIZED (
        SELECT d.id, d.expires_at, coalesce((
          SELECT max(c.attempt) FROM effect_claims c WHERE c.effect_id = d.id
        ), 0) + 1 AS attempt, p.through
        FROM due d LEFT JOIN push_prefixes p ON p.effect_id = d.id
        WHERE CASE d.kind WHEN '${pushNotificationEffect.kind}' THEN p.through IS NOT NULL
          ELSE d.kind NOT IN (${mailKinds}) OR d.id IN (SELECT id FROM mail_due) END
      )
      INSERT INTO effect_claims (effect_id, attempt, claim_id, fence, claimed_at, lease_until, started_at, push_through)
      SELECT id, attempt, ?, attempt, ?, min(expires_at, ?), CASE WHEN through IS NOT NULL THEN (SELECT at FROM clock) END, through FROM attempts`)
      .bind(now, steward, ...keyArgs, now, now, claim, now, now + leaseMs),
    db.prepare(`UPDATE effect_outbox SET state = 'claimed'
      WHERE state = 'pending' AND id IN (SELECT effect_id FROM effect_claims WHERE claim_id = ?)`).bind(claim),
    recoverTranslations(db, target, keyArgs, 2 * maxClaim),
    db.prepare(`${effectClock} SELECT e.id, e.kind, c.attempt, c.lease_until, ${claimResource} AS resource_ref
      FROM effect_claims c JOIN effect_outbox e ON e.id = c.effect_id
      WHERE c.claim_id = ? AND e.state = 'claimed' ORDER BY e.due_at, e.id`).bind(now, claim),
  ]);
  const claimed = claimResults.at(-1)?.results as ClaimedRow[] | undefined;
  const recovered = claimResults.at(-2)?.results as TranslationThread[] ?? [];
  if (!claimed?.length) {
    if (recovered.length) await publishTranslationHints(env, recovered);
    return;
  }

  const mailJobs: ClaimedRow[] = [], pushJobs: ClaimedEffect[] = [], translationJobs: ClaimedEffect[] = [];
  for (const job of claimed) {
    if (job.kind === chatTranslationEffect.kind) translationJobs.push(job);
    else if (job.kind === pushNotificationEffect.kind) pushJobs.push(job);
    else mailJobs.push(job);
  }
  const [mailResult, pushResult, translationResult] = await Promise.allSettled([
    dispatchMail(env, mailJobs, claim, steward),
    dispatchPush(env, pushJobs, claim, now, expoFetch),
    dispatchTranslation(env, translationJobs, claim, translationFetch),
  ]);
  // A provider lane that threw unexpectedly leaves its open claims for the
  // expiry sweep. It must not discard the results from another lane.
  const mail = mailResult.status === "fulfilled" ? mailResult.value : [];
  const push = pushResult.status === "fulfilled" ? pushResult.value : undefined;
  const translation = translationResult.status === "fulfilled" ? translationResult.value : undefined;
  const outcomes = [...mail, ...push?.outcomes ?? [], ...translation?.outcomes ?? []];
  if (outcomes.length === 0) {
    if (recovered.length) await publishTranslationHints(env, recovered);
    return;
  }
  const results = JSON.stringify(outcomes);
  const settledAt = Math.max(now, Date.now());
  const retryAt = settledAt + mailRetryDelayMs;
  const outcomeRows = `SELECT value ->> 'id' AS id, value ->> 'state' AS state,
    value ->> 'attempt' AS attempt, value ->> 'providerRef' AS provider_ref FROM json_each(?)`;
  const saved = await db.batch([
    ...(translation?.statement ? [translation.statement] : []),
    ...push?.statements ?? [],
    db.prepare(`${claimClock}, outcomes AS (${outcomeRows}), settled AS MATERIALIZED (
        SELECT e.id, c.push_through, o.state, CASE
          WHEN o.state = 'released' THEN 'pending'
          WHEN o.state = 'retryable' THEN CASE WHEN e.expires_at > ? AND (
            SELECT count(*) FROM effect_claims prior WHERE prior.effect_id = e.id AND prior.result_code = 'retryable'
          ) < ${maxMailAttempts - 1} THEN 'pending' ELSE 'failed' END
          WHEN e.kind = '${pushNotificationEffect.kind}' THEN CASE
            WHEN e.expires_at > (SELECT at FROM clock) AND ${remainingPush("c.push_through")} THEN 'pending'
            ELSE ${terminalPushState("o.state")} END
          ELSE o.state END AS next_state
        FROM outcomes o JOIN effect_claims c ON c.effect_id = o.id AND c.claim_id = ? AND c.result_code IS NULL
          AND (o.attempt IS NULL OR c.attempt = o.attempt)
        JOIN effect_outbox e ON e.id = o.id AND e.state = 'claimed')
      UPDATE effect_outbox SET state = settled.next_state, push_cursor = coalesce(settled.push_through, push_cursor),
        due_at = CASE WHEN settled.state = 'retryable' AND settled.next_state = 'pending' THEN ? ELSE due_at END,
        resource_ref = CASE WHEN settled.next_state = 'pending' THEN resource_ref ELSE ${scrub} END
      FROM settled WHERE effect_outbox.id = settled.id`).bind(settledAt, steward, results, retryAt, claim, retryAt),
    db.prepare(`WITH outcomes AS (${outcomeRows}) UPDATE effect_claims SET
        result_code = CASE WHEN o.state = 'retryable' AND e.state <> 'pending' THEN 'failed' ELSE o.state END,
        provider_ref = o.provider_ref
      FROM outcomes o JOIN effect_outbox e ON e.id = o.id
      WHERE effect_claims.effect_id = e.id AND claim_id = ? AND result_code IS NULL
        AND (o.attempt IS NULL OR effect_claims.attempt = o.attempt)`).bind(results, claim),
    // A sweep may have won the lease race. Attach late evidence to that exact
    // attempt without changing the terminal outbox or authorizing another send.
    ...(mail.some((o) => o.state === "delivered" && o.providerRef) ? [
      db.prepare(`WITH outcomes AS (${outcomeRows}) UPDATE effect_claims SET provider_ref = o.provider_ref
        FROM outcomes o JOIN effect_outbox e ON e.id = o.id
        WHERE effect_claims.effect_id = e.id AND claim_id = ? AND effect_claims.attempt = o.attempt
          AND result_code = 'unknown' AND effect_claims.provider_ref IS NULL AND started_at IS NOT NULL
          AND e.kind IN (${mailKinds}) AND e.state = 'unknown' AND o.state = 'delivered' AND o.provider_ref IS NOT NULL`).bind(results, claim),
    ] : []),
  ]);
  const translated = translation?.statement ? saved[0]?.results as TranslationThread[] ?? [] : [];
  if (recovered.length || translated.length) await publishTranslationHints(env, [...recovered, ...translated]);
}

async function dispatchMail(env: Bindings, jobs: readonly ClaimedRow[], claim: string, steward: string | null): Promise<MailOutcome[]> {
  if (!jobs.length) return [];
  const mail = createMailDelivery(env);
  const key = mail && await loadDeliveryKey(env.EFFECTS_ENCRYPTION_KEY);
  const outcomes: MailOutcome[] = [];
  let canStart = true;
  const start = mail && key ? env.DB.prepare(`${claimClock} UPDATE effect_claims SET started_at = (SELECT at FROM clock)
    WHERE effect_id = ? AND claim_id = ? AND attempt = ? AND result_code IS NULL AND started_at IS NULL
      AND lease_until > (SELECT at FROM clock) AND EXISTS (
        SELECT 1 FROM effect_outbox e WHERE e.id = effect_claims.effect_id AND e.state = 'claimed' AND (${mailEligible})
      ) RETURNING effect_id`) : null;
  // Keep one mail in flight. A reservation does not count as a send until its
  // exact start fence is durable, so a slow predecessor cannot lose later mail.
  for (const job of jobs) {
    const { id, attempt, lease_until: deadline } = job;
    if (!canStart || Date.now() >= deadline) { outcomes.push({ id, attempt, state: "released" }); continue; }
    if (!mail || !key || !start) { outcomes.push({ id, attempt, state: "failed" }); continue; }
    let message: MailMessage | null;
    try {
      message = await mailByKind.get(job.kind)!.prepareMail(key, job);
    } catch {
      message = null;
    }
    const at = Date.now();
    if (at >= deadline) { outcomes.push({ id, attempt, state: "released" }); continue; }
    if (!message) { outcomes.push({ id, attempt, state: "failed" }); continue; }
    let started = false;
    try {
      started = !!await start.bind(at, steward, id, claim, attempt).first();
    } catch {
      // No provider was called. Do not repeatedly hit D1 after a broken start.
      canStart = false;
    }
    if (!started || Date.now() >= deadline) { outcomes.push({ id, attempt, state: "released" }); continue; }
    try {
      outcomes.push({ id, attempt, ...await mail.send(message) });
    } catch {
      outcomes.push({ id, attempt, state: "unknown" });
    }
  }
  return outcomes;
}

export async function consumeEffects(batch: MessageBatch<EffectsWake>, env: Bindings): Promise<void> {
  const keys = new Set<string>();
  for (const message of batch.messages) {
    for (const key of message.body.workKeys) keys.add(key);
  }
  try {
    await runEffectBatch(env, [...keys]);
    batch.ackAll();
  } catch {
    batch.retryAll();
  }
}

export async function sweepDueWork(_controller: ScheduledController, env: Bindings): Promise<void> {
  const now = Date.now();
  // Provider waves reserve the connection slots first; receipt checks run after
  // them rather than competing with mail, push, and translation dispatch.
  try {
    await runEffectBatch(env, null, now);
  } finally {
    await sweepPushReceipts(env, now);
  }
}
