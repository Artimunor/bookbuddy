import { invitationMailEffect } from "../modules/access/mail";
import { caseSweepStatements, completionSweepStatements } from "../modules/aftercare";
import { loadDeliveryKey } from "../modules/auth/crypto";
import { otpEmailEffect } from "../modules/auth/mail-effect";
import { commercialMailEffect } from "../modules/commercial/mail";
import { supportMailEffect } from "../modules/jobs/mail";
import type { Bindings } from "../bindings";
import type { AuthBindings } from "../config";
import { createMailDelivery } from "../providers/mail";
import type { MailDelivery, MailMessage, MailResult } from "../providers/mail";
import type { ExpoFetch } from "../providers/expo-push";
import { createGoogleTranslation } from "../providers/translate";
import type { TranslationFetch } from "../providers/translate";
import { dispatchDocuments, documentTranslationEffect } from "./document-translation";
import { dispatchPush, pushNotificationEffect, pushPrefixes, remainingPush, sweepPushReceipts, terminalPushState } from "./push";
import { chatTranslationEffect, dispatchTranslation, publishTranslationHints, recoverTranslations } from "./translate";
import type { TranslationThread } from "./translate";

// Durable intent data stays in D1. Queue wakeups carry keys only.
export interface EffectsWake {
  readonly workKeys: readonly string[];
}

export interface ClaimedEffect { id: string; kind: string; resource_ref: string }
type ClaimedRow = ClaimedEffect & { attempt: number; lease_until: number; dedupe_key: string };
type MailOutcome = { id: string; attempt: number } & (
  | (MailResult & { acceptedAt?: number })
  | { state: "released" }
  | { state: "not_sent"; dedupeKey: string; storedRef?: string }
);
interface ClaimDefinition {
  readonly kind: string;
  // Trusted SQL fragments. `eligible` may reference the outbox alias `e`.
  readonly eligible: string;
  readonly scrub: string;
  // Optional projection of a durable reference, loaded in the claim statement.
  readonly claimResource?: string;
}

export interface EffectHandler extends ClaimDefinition {
  // For mail that nobody will ask for again: the gaps between tries, the last one repeating until the effect
  // expires. It is also tried again after a refusal that can pass, and after an unknown outcome where the
  // transport refuses duplicates. Other mail settles on either.
  readonly retryGaps?: readonly number[];
  prepareMail(key: CryptoKey, job: ClaimedEffect, env: AuthBindings): Promise<MailMessage | null>;
}

const mailHandlers: readonly EffectHandler[] = [otpEmailEffect, invitationMailEffect, commercialMailEffect, supportMailEffect];
const mailKinds = mailHandlers.map(({ kind }) => `'${kind}'`).join(", ");
const persistentMail = mailHandlers.filter((h) => h.retryGaps);
const persistentKinds = persistentMail.map(({ kind }) => `'${kind}'`).join(", ");
const persistentEligible = `CASE e.kind ${persistentMail.map((h) => `WHEN '${h.kind}' THEN (${h.eligible})`).join(" ")} END`;
const storedMailKinds = mailHandlers.filter((h) => !h.claimResource).map(({ kind }) => `'${kind}'`).join(", ");
const mailByKind = new Map(mailHandlers.map((handler) => [handler.kind, handler]));
const mailEligible = `CASE e.kind ${mailHandlers.map((h) => `WHEN '${h.kind}' THEN (${h.eligible})`).join(" ")} ELSE 0 END`;
const handlers: readonly ClaimDefinition[] = [...mailHandlers, pushNotificationEffect, chatTranslationEffect, documentTranslationEffect];
const knownKinds = handlers.map(({ kind }) => `'${kind}'`).join(", ");
const eligible = `CASE e.kind ${handlers.map((h) => `WHEN '${h.kind}' THEN (${h.eligible})`).join(" ")} ELSE 0 END`;
const scrub = `CASE kind ${handlers.map((h) => `WHEN '${h.kind}' THEN (${h.scrub})`).join(" ")} ELSE resource_ref END`;
const claimResource = `CASE e.kind ${handlers.filter((h) => h.claimResource)
  .map((h) => `WHEN '${h.kind}' THEN (${h.claimResource})`).join(" ")} ELSE e.resource_ref END`;
const maxClaim = 32;
const maxMailClaim = 16;
// Per invocation, reserve 1 D1 claim, up to 16 D1 mail starts, 1 D1
// result, up to 32 chat and document translation requests together, 1 token
// exchange and 96 hints, plus 4 scheduled receipt calls. Mail and Expo sends
// share the remaining 17 slots.
const mailAndPushSlots = maxMailClaim + 1;
const mailRetryGaps = [60_000, 60_000];
const mailRetries = "(SELECT count(*) FROM effect_claims prior WHERE prior.effect_id = e.id AND prior.result_code = 'retryable')";
// NULL once the tries are used up, which makes the due time NULL too.
const nextMailTry = `(SELECT at FROM clock) + CASE e.kind ${persistentMail.map(({ kind, retryGaps }) =>
  `WHEN '${kind}' THEN '${JSON.stringify(retryGaps)}' ->> min(${mailRetries}, ${retryGaps!.length - 1})`).join(" ")}
  ELSE '${JSON.stringify(mailRetryGaps)}' ->> ${mailRetries} END`;
// Support mail shares the provider's daily allowance with sign-in codes, and anyone can send support messages.
const maxPersistentSends = 20;
const dayMs = 24 * 60 * 60_000;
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
  const mail = createMailDelivery(env);
  // An attempt that was cut off may have reached the provider.
  const repeatableKinds = mail?.refusesDuplicates ? persistentKinds : "NULL";
  // The provider counts its daily allowance by UTC day. A try that never reached it costs nothing, and one
  // still open may yet reach it. The first mail put off to the next day shows that the budget is spent, which
  // saves the count for every further message of a flood.
  const today = now - now % dayMs, tomorrow = today + dayMs;
  const persistentSends = `CASE WHEN EXISTS (SELECT 1 FROM effect_outbox e WHERE e.state = 'pending' AND e.due_at = ${tomorrow}
      AND e.kind IN (${persistentKinds})) THEN ${maxPersistentSends}
    ELSE (SELECT count(*) FROM effect_outbox e CROSS JOIN effect_claims c ON c.effect_id = e.id
      WHERE e.state IN ('pending', 'claimed', 'delivered', 'failed', 'unknown') AND e.due_at >= ${today} AND e.kind IN (${persistentKinds})
        AND c.claimed_at >= ${today} AND c.result_code IS NOT 'released' AND (c.started_at IS NOT NULL OR c.result_code IS NULL)) END`;
  const persistentDue = `e.state = 'pending' AND ${target} AND e.kind IN (${persistentKinds}) AND e.due_at <= ? AND e.expires_at > ?`;
  // Claim + input in one transactional batch. Bound each sweep; pending work
  // left by a missed wake stays in the ledger for the next scheduled pass.
  const claimResults = await db.batch([
    ...(keys === null ? [...completionSweepStatements(now), ...caseSweepStatements(now, env.CASE_STEWARD_ACCOUNT_ID)]
      .map(({ sql, params }) => db.prepare(sql).bind(...params ?? [])) : []),
    db.prepare(`${claimClock}, expired AS MATERIALIZED (
        SELECT e.id, c.push_through,
          CASE WHEN e.kind IN (${repeatableKinds}) AND c.started_at IS NOT NULL THEN ${nextMailTry} END AS retry_at,
          CASE WHEN e.kind IN (${mailKinds}) AND c.started_at IS NULL THEN 'pending'
            WHEN e.kind IN (${repeatableKinds}) AND e.expires_at > ${nextMailTry} THEN 'pending'
            WHEN e.kind = '${pushNotificationEffect.kind}' AND c.push_through IS NOT NULL AND e.expires_at > (SELECT at FROM clock)
              AND ${remainingPush("c.push_through")} THEN 'pending'
            ELSE 'unknown' END AS next_state
        FROM effect_outbox e JOIN effect_claims c ON c.effect_id = e.id
        WHERE e.state = 'claimed' AND ${target} AND c.result_code IS NULL AND c.lease_until <= (SELECT at FROM clock)
        ORDER BY e.due_at, e.id LIMIT ${maxClaim})
      UPDATE effect_outbox SET state = expired.next_state, push_cursor = coalesce(expired.push_through, push_cursor),
        due_at = coalesce(expired.retry_at, due_at),
        resource_ref = CASE WHEN expired.next_state = 'pending' THEN resource_ref ELSE ${scrub} END
      FROM expired WHERE effect_outbox.id = expired.id`).bind(now, steward, ...keyArgs),
    db.prepare(`UPDATE effect_claims SET result_code = CASE
        WHEN e.kind IN (${mailKinds}) AND started_at IS NULL THEN 'released'
        WHEN e.kind IN (${repeatableKinds}) AND e.state = 'pending' THEN 'retryable' ELSE 'unknown' END
      FROM effect_outbox e WHERE effect_claims.effect_id = e.id AND e.state IN ('pending', 'unknown')
        AND ${target} AND result_code IS NULL AND lease_until <= ?`).bind(...keyArgs, now),
    db.prepare(`${claimClock}, skipped AS MATERIALIZED (
        SELECT e.id, CASE WHEN e.kind = '${pushNotificationEffect.kind}' AND e.push_cursor IS NOT NULL
          THEN ${terminalPushState("'skipped'")} ELSE 'skipped' END AS next_state
        FROM effect_outbox e WHERE e.state = 'pending' AND ${target} AND e.due_at <= ?
          AND (e.expires_at <= ? OR NOT (${eligible})) ORDER BY e.due_at, e.id LIMIT ${maxClaim})
      UPDATE effect_outbox SET state = skipped.next_state, resource_ref = ${scrub}
      FROM skipped WHERE effect_outbox.id = skipped.id`).bind(now, steward, ...keyArgs, now, now),
    // Persistent mail takes only the places that nothing else needs: a sign-in code cannot wait behind it.
    db.prepare(`${claimClock}, prompt AS MATERIALIZED (
        SELECT e.id, e.kind, e.due_at, e.expires_at, e.resource_ref, e.push_cursor FROM effect_outbox e
        WHERE e.state = 'pending' AND ${target} AND e.kind NOT IN (${persistentKinds}) AND e.due_at <= ? AND e.expires_at > ? AND (${eligible})
        ORDER BY e.due_at, e.id LIMIT ${maxClaim}
      ), patient AS MATERIALIZED (
        SELECT e.id, e.kind, e.due_at, e.expires_at, e.resource_ref, e.push_cursor FROM effect_outbox e
        WHERE ${persistentDue} AND (${persistentEligible}) ORDER BY e.due_at, e.rowid LIMIT ${maxMailClaim}
      ), due AS MATERIALIZED (
        SELECT * FROM prompt UNION ALL SELECT * FROM (SELECT * FROM patient LIMIT max(0, min(
          ${maxClaim} - (SELECT count(*) FROM prompt), ${maxMailClaim} - (SELECT count(*) FROM prompt WHERE kind IN (${mailKinds})),
          coalesce((SELECT ${maxPersistentSends} - ${persistentSends} FROM patient LIMIT 1), 0))))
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
      .bind(now, steward, ...keyArgs, now, now, ...keyArgs, now, now, claim, now, now + leaseMs),
    // Persistent mail is due when it is claimed, so what was sent today is found by its due time.
    db.prepare(`UPDATE effect_outbox SET state = 'claimed', due_at = CASE WHEN kind IN (${persistentKinds}) THEN ? ELSE due_at END
      WHERE state = 'pending' AND id IN (SELECT effect_id FROM effect_claims WHERE claim_id = ?)`).bind(now, claim),
    // Waiting for the budget does not use up the time a message has to arrive.
    db.prepare(`WITH waiting AS MATERIALIZED (SELECT e.id FROM effect_outbox e WHERE ${persistentDue}),
        budget AS MATERIALIZED (SELECT ${persistentSends} AS sends FROM waiting LIMIT 1)
      UPDATE effect_outbox SET due_at = ${tomorrow}, expires_at = expires_at + ${tomorrow} - due_at
      FROM waiting, budget WHERE effect_outbox.id = waiting.id AND budget.sends >= ${maxPersistentSends}`).bind(...keyArgs, now, now),
    recoverTranslations(db, target, keyArgs, 2 * maxClaim),
    db.prepare(`${effectClock} SELECT e.id, e.kind, c.attempt, c.lease_until, e.dedupe_key, ${claimResource} AS resource_ref
      FROM effect_claims c JOIN effect_outbox e ON e.id = c.effect_id
      WHERE c.claim_id = ? AND e.state = 'claimed' ORDER BY e.kind IN (${persistentKinds}), e.due_at, e.id`).bind(now, claim),
  ]);
  const claimed = claimResults.at(-1)?.results as ClaimedRow[] | undefined;
  const recovered = claimResults.at(-2)?.results as TranslationThread[] ?? [];
  if (!claimed?.length) {
    if (recovered.length) await publishTranslationHints(env, recovered);
    return;
  }

  const mailJobs: ClaimedRow[] = [], pushJobs: ClaimedEffect[] = [], translationJobs: ClaimedEffect[] = [], documentJobs: ClaimedEffect[] = [];
  for (const job of claimed) {
    if (job.kind === chatTranslationEffect.kind) translationJobs.push(job);
    else if (job.kind === documentTranslationEffect.kind) documentJobs.push(job);
    else if (job.kind === pushNotificationEffect.kind) pushJobs.push(job);
    else mailJobs.push(job);
  }
  const google = translationJobs.length || documentJobs.length ? createGoogleTranslation(env, translationFetch) : null;
  const chat = dispatchTranslation(env, translationJobs, claim, google);
  // Documents take over the chat lane's connections, even after chat failed.
  const documents = Promise.allSettled([chat]).then(() => dispatchDocuments(env, documentJobs, claim, google));
  const [mailResult, pushResult, translationResult, documentResult] = await Promise.allSettled([
    dispatchMail(env, mail, mailJobs, claim, steward),
    dispatchPush(env, pushJobs, claim, now, expoFetch),
    chat,
    documents,
  ]);
  // A provider lane that threw unexpectedly leaves its open claims for the
  // expiry sweep. It must not discard the results from another lane.
  const mailed = mailResult.status === "fulfilled" ? mailResult.value : [];
  const push = pushResult.status === "fulfilled" ? pushResult.value : undefined;
  const translation = translationResult.status === "fulfilled" ? translationResult.value : undefined;
  const documented = documentResult.status === "fulfilled" ? documentResult.value : undefined;
  const outcomes = [...mailed, ...push?.outcomes ?? [], ...translation?.outcomes ?? [], ...documented?.outcomes ?? []];
  if (outcomes.length === 0) {
    if (recovered.length) await publishTranslationHints(env, recovered);
    return;
  }
  const results = JSON.stringify(outcomes);
  const settledAt = Math.max(now, Date.now());
  const outcomeRows = `SELECT value ->> 'id' AS id, value ->> 'state' AS state,
    value ->> 'attempt' AS attempt, value ->> 'providerRef' AS provider_ref, value ->> 'acceptedAt' AS accepted_at,
    value ->> 'dedupeKey' AS dedupe_key, value ->> 'storedRef' AS stored_ref FROM json_each(?)`;
  const sweptMailAttempt = `o.attempt = c.attempt AND e.kind IN (${mailKinds}) AND c.result_code = 'unknown'
    AND c.started_at IS NOT NULL`;
  const exactNoSend = `${sweptMailAttempt} AND o.state = 'not_sent' AND o.dedupe_key = e.dedupe_key
    AND c.accepted_at IS NULL AND c.provider_ref IS NULL AND NOT EXISTS (
      SELECT 1 FROM effect_claims newer WHERE newer.effect_id = c.effect_id AND newer.attempt > c.attempt)`;
  // A sweep has already planned another try for this attempt. Its confirmation ends the effect, which also
  // takes the right to start from a newer attempt.
  const lateDelivery = `o.state = 'delivered' AND o.attempt = c.attempt AND e.kind IN (${persistentKinds})
    AND c.result_code IN ('retryable', 'unknown')`;
  // For OTPs and invitations, the candidate must scrub back to the identity
  // still in the outbox. Other mail keeps its durable pointer, not its projection.
  const sameStoredRef = `CASE WHEN e.kind IN (${storedMailKinds}) THEN e.resource_ref = (
      SELECT ${scrub} FROM (SELECT e.kind AS kind, o.stored_ref AS resource_ref))
    ELSE o.stored_ref IS NULL END`;
  const saved = await db.batch([
    ...(translation?.statement ? [translation.statement] : []),
    ...push?.statements ?? [],
    ...documented?.statements ?? [],
    db.prepare(`${claimClock}, outcomes AS (${outcomeRows}), matching AS MATERIALIZED (
        SELECT e.id, e.kind, e.dedupe_key, e.expires_at, o.state AS outcome, c.push_through, c.result_code AS prior_result,
          CASE WHEN o.state = 'retryable' THEN ${nextMailTry} END AS retry_at,
          CASE WHEN c.result_code = 'unknown' THEN coalesce(o.stored_ref, e.resource_ref) ELSE e.resource_ref END AS resource_ref
        FROM outcomes o JOIN effect_claims c ON c.effect_id = o.id AND c.claim_id = ?
          AND (o.attempt IS NULL OR c.attempt = o.attempt)
        JOIN effect_outbox e ON e.id = o.id
        WHERE (c.result_code IS NULL AND e.state = 'claimed')
          OR (e.state = 'unknown' AND ${exactNoSend} AND (${sameStoredRef})) OR (${lateDelivery})
      ), settled AS MATERIALIZED (
        SELECT e.id, e.push_through, e.outcome, e.prior_result, e.retry_at, e.resource_ref AS preserved_ref, CASE
          WHEN e.outcome = 'released' THEN 'pending'
          WHEN e.outcome = 'not_sent' THEN CASE
            WHEN e.expires_at > (SELECT at FROM clock) AND (${mailEligible}) THEN 'pending' ELSE 'skipped' END
          WHEN e.outcome = 'retryable' THEN CASE WHEN e.expires_at > e.retry_at THEN 'pending' ELSE 'failed' END
          WHEN e.kind = '${pushNotificationEffect.kind}' THEN CASE
            WHEN e.expires_at > (SELECT at FROM clock) AND ${remainingPush("e.push_through")} THEN 'pending'
            ELSE ${terminalPushState("e.outcome")} END
          ELSE e.outcome END AS next_state FROM matching e)
      UPDATE effect_outbox SET state = settled.next_state, push_cursor = coalesce(settled.push_through, push_cursor),
        due_at = CASE WHEN settled.next_state = 'pending' THEN coalesce(settled.retry_at, due_at) ELSE due_at END,
        resource_ref = CASE WHEN settled.next_state = 'pending' THEN settled.preserved_ref
          WHEN settled.prior_result = 'unknown' THEN resource_ref ELSE ${scrub} END
      FROM settled WHERE effect_outbox.id = settled.id`).bind(settledAt, steward, results, claim),
    // For other mail late acceptance fills the attempt receipt only, even without
    // a message ID. A no-send proof may instead close the attempt as released.
    db.prepare(`WITH outcomes AS (${outcomeRows}) UPDATE effect_claims AS c SET
        result_code = CASE WHEN ${lateDelivery} THEN 'delivered'
          WHEN c.result_code = 'unknown' AND o.accepted_at IS NOT NULL THEN c.result_code
          WHEN o.state = 'not_sent' THEN 'released'
          WHEN o.state = 'retryable' AND e.state <> 'pending' THEN 'failed' ELSE o.state END,
        provider_ref = coalesce(c.provider_ref, o.provider_ref),
        accepted_at = coalesce(c.accepted_at, o.accepted_at)
      FROM outcomes o JOIN effect_outbox e ON e.id = o.id
      WHERE c.effect_id = e.id AND c.claim_id = ? AND (o.attempt IS NULL OR c.attempt = o.attempt)
        AND (c.result_code IS NULL OR (${lateDelivery})
          OR (e.state IN ('pending', 'skipped') AND ${exactNoSend})
          OR (e.state = 'unknown' AND ${sweptMailAttempt} AND o.state = 'delivered' AND o.accepted_at IS NOT NULL
            AND (c.accepted_at IS NULL OR (c.provider_ref IS NULL AND o.provider_ref IS NOT NULL))))`).bind(results, claim),
  ]);
  const translated = translation?.statement ? saved[0]?.results as TranslationThread[] ?? [] : [];
  if (recovered.length || translated.length) await publishTranslationHints(env, [...recovered, ...translated]);
}

async function dispatchMail(env: Bindings, mail: MailDelivery | null, jobs: readonly ClaimedRow[], claim: string,
  steward: string | null): Promise<MailOutcome[]> {
  if (!jobs.length) return [];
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
    const handler = mailByKind.get(job.kind)!;
    let message: MailMessage | null;
    try {
      message = await handler.prepareMail(key, job, env);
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
    if (!started || Date.now() >= deadline) {
      // Only this branch can prove that its start CAS may have committed but
      // no provider call was made. Never hand D1 a projected mail body/address.
      outcomes.push({ id, attempt, state: "not_sent", dedupeKey: job.dedupe_key,
        storedRef: handler.claimResource ? undefined : job.resource_ref });
      continue;
    }
    let result: MailResult;
    try {
      result = await mail.send(message, id);
    } catch {
      result = { state: "unknown" };
    }
    if (result.state === "delivered") {
      outcomes.push({ id, attempt, ...result, acceptedAt: Date.now() });
      continue;
    }
    const again = handler.retryGaps && (result.state === "unknown" ? mail.refusesDuplicates : result.state === "failed" && result.canPass);
    outcomes.push({ id, attempt, state: again ? "retryable" : result.state });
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
