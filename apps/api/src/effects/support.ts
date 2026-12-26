import type { Bindings } from "../bindings";
import type { CommandStatement } from "../db/commit";
import { loadDeliveryKey } from "../modules/auth/crypto";
import { prepareSupportMail, supportCase, supportMailKind } from "../modules/jobs/mail";
import type { SupportCase } from "../modules/jobs/mail";
import { createMailDelivery } from "../providers/mail";
import type { MailResult } from "../providers/mail";

const minute = 60_000, hour = 60 * minute, day = 24 * hour;
// The last gap repeats until the effect expires. Resend forgets an idempotency key after 24 hours. Gaps well below
// that let a later try find out that an unanswered one was accepted. If all of them stay unanswered for longer, a
// second copy is possible, and preferred to losing the message: both carry the same reference.
const retryGaps = [minute, 5 * minute, 15 * minute, hour, 3 * hour, 6 * hour];
// Sign-in codes share the provider's daily allowance, and anyone can send support messages.
const maxDailySends = 20;
// Even at the provider's timeout this many sends end within one lease.
const maxSweepSends = 4;
const lease = minute;
// While an effect is claimed its due time is the end of the lease, so due work includes attempts that were cut off.
const due = `kind = '${supportMailKind}' AND state IN ('pending', 'claimed') AND due_at <= ?`;
// The day in the claim ID lets the claim index count the day's sends.
const claimPrefix = (now: number) => `support:${Math.floor(now / day)}:`;

type Job = { id: string; expires_at: number; attempt: number; support: string };

export function supportPlaces(now: number): CommandStatement {
  return { sql: `SELECT CASE WHEN EXISTS (SELECT 1 FROM effect_outbox WHERE ${due})
    THEN ${maxDailySends} - (SELECT count(*) FROM effect_claims WHERE claim_id GLOB '${claimPrefix(now)}*') ELSE 0 END AS places`, params: [now] };
}

export async function sendSupportMail(env: Bindings, places: number): Promise<void> {
  const { DB: db } = env;
  const now = Date.now(), claim = claimPrefix(now) + crypto.randomUUID();
  const mail = createMailDelivery(env);
  const key = mail && await loadDeliveryKey(env.EFFECTS_ENCRYPTION_KEY);
  const results = await db.batch([
    db.prepare(`UPDATE effect_claims SET result_code = 'unknown' WHERE result_code IS NULL
      AND effect_id IN (SELECT id FROM effect_outbox WHERE state = 'claimed' AND ${due})`).bind(now),
    db.prepare(`UPDATE effect_outbox SET state = 'unknown' WHERE state = 'claimed' AND ${due}
      AND (expires_at <= ? OR ?)`).bind(now, now, mail?.refusesDuplicates ? 0 : 1),
    db.prepare(`INSERT INTO effect_claims (effect_id, attempt, claim_id, fence, claimed_at, lease_until, started_at)
      SELECT id, attempt, ?, attempt, ?, ?, ? FROM (
        SELECT id, 1 + (SELECT count(*) FROM effect_claims WHERE effect_id = effect_outbox.id) AS attempt
        FROM effect_outbox WHERE ${due} ORDER BY due_at, rowid LIMIT ?)`)
      .bind(claim, now, now + lease, now, now, Math.min(places, maxSweepSends)),
    db.prepare(`UPDATE effect_outbox SET state = 'claimed', due_at = ? WHERE id IN (SELECT effect_id FROM effect_claims WHERE claim_id = ?)
      RETURNING id, expires_at, (SELECT max(attempt) FROM effect_claims WHERE effect_id = effect_outbox.id) AS attempt, (${supportCase}) AS support`)
      .bind(now + lease, claim),
  ]);
  const settled: D1PreparedStatement[] = [];
  for (const { id, expires_at, attempt, support } of results[3]?.results as Job[]) {
    const message = key && await prepareSupportMail(key, JSON.parse(support) as SupportCase, env.SUPPORT_EMAIL).catch(() => null);
    const result: MailResult = mail && message ? await mail.send(message, id) : { state: "failed" };
    const at = Date.now(), next = at + retryGaps[Math.min(attempt, retryGaps.length) - 1]!;
    const again = (result.state === "retryable" || (result.state !== "delivered" && result.tryAgain)) && next < expires_at;
    const [providerRef, acceptedAt] = result.state === "delivered" ? [result.providerRef ?? null, at] : [null, null];
    // A confirmation counts however late it comes. Anything else counts only while this attempt holds the effect.
    settled.push(
      db.prepare(`UPDATE effect_outbox SET state = ?1, due_at = ?2 WHERE id = ?3 AND (?1 = 'delivered' OR (state = 'claimed'
        AND EXISTS (SELECT 1 FROM effect_claims WHERE effect_id = ?3 AND attempt = ?4 AND result_code IS NULL)))`)
        .bind(again ? "pending" : result.state === "retryable" ? "failed" : result.state, next, id, attempt),
      db.prepare(`UPDATE effect_claims SET result_code = ?1, provider_ref = ?2, accepted_at = ?3
        WHERE effect_id = ?4 AND attempt = ?5 AND (?1 = 'delivered' OR result_code IS NULL)`)
        .bind(result.state, providerRef, acceptedAt, id, attempt),
    );
  }
  if (settled.length) await db.batch(settled);
}
