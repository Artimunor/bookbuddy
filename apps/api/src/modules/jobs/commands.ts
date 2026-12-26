import type {
  ErrorBody, HandoffReceipt, OperationId, OperationStatus, RouteResponse, SubmitRequest, claimRequestRoute, declineJobHandoffRoute,
  offerJobHandoffRoute, submitSupportRoute,
} from "@plannearby/api-contract";
import { MAX_REQUESTS_PER_REQUESTER_PER_DAY, MAX_UNCLAIMED_REQUESTS_PER_REQUESTER, projectJourney } from "@plannearby/domain";
import type { CommandInput, CommandStatement } from "../../db/commit";
import { bumpVisibilityEpoch, planOperation, receiptQuota, recordEffectIntents } from "../../db/operations";
import type { OperationResult, OperationSpec } from "../../db/operations";
import type { RequestScope } from "../../db/scope";
import type { LanguagePair } from "../../providers/translate";
import { accessClock, at, liveTerm, scopedStatement } from "../access/policy";
import { loadDeliveryKey, mac, sealDelivery } from "../auth/crypto";
import type { SessionAccess } from "../auth/session";
import { createJobThreads } from "../chat/policy";
import { createLinkedNotifications } from "../links/notifications";
import { stagedAttachmentSql } from "../media/policy";
import { placeReadable } from "../places/policy";
import { foreman } from "../schedule/policy";
import { documentIntents } from "../translation/documents";
import {
  foremanScope, handoffDeadlineSql, handoffRecipientAllowed, initialHandoffAllowed, latestHandoff,
  liveProviderHandoff, reofferAllowed, staffedOffsets,
} from "./handoff-policy";
import { claimSeat, claimedNotice, offeredNotice, withdrawOpenRequest } from "./open-requests";
import { supportMailKind } from "./mail";

export interface JobCommandResult {
  operation: OperationResult;
  value: string | null;
  error?: ErrorBody;
}

type Projection = { value: string | null; revision: number | null; rejection: string | null };

// `rejection` yields a JSON error body that replaces a plain CONFLICT when this operation left no receipt.
async function planReceipt(ctx: RequestScope, access: SessionAccess, spec: Omit<OperationSpec, "access">,
  projection: CommandStatement, { revision, rejection }: { revision?: { sql: string; expected: number }; rejection?: CommandStatement } = {},
): Promise<CommandInput<JobCommandResult>> {
  const plan = await planOperation(ctx, { ...spec, access });
  const authorize = spec.authorize ?? { sql: "1" };
  const result = scopedStatement(access, `SELECT (${projection.sql}) AS value, (${revision?.sql ?? "NULL"}) AS revision,
      CASE WHEN r.operation_id IS NULL THEN (${rejection?.sql ?? "NULL"}) END AS rejection
    FROM live_scope scope LEFT JOIN operation_receipts r ON r.account_id = scope.account_id AND r.context_id = scope.context_id
      AND r.operation_id = ? AND r.command = ? WHERE (${authorize.sql})`,
  ...projection.params ?? [], ...rejection?.params ?? [], spec.operationId, spec.command, ...authorize.params ?? []);
  const index = plan.statements.length;
  return { statements: [...plan.statements, result], decode(results) {
    const operation = plan.decode(results);
    const row = results[index]?.results[0] as Projection | undefined;
    if (operation.outcome.status === "rejected") {
      const conflict = operation.outcome.error.code === "CONFLICT";
      const error: ErrorBody = conflict && revision && row?.revision != null && row.revision !== revision.expected
        ? { code: "STALE_REVISION", current: { kind: "revision", revision: row.revision } }
        : conflict && row?.rejection != null ? JSON.parse(row.rejection) as ErrorBody : operation.outcome.error;
      return { operation, value: null, error };
    }
    return { operation, value: row?.value ?? null };
  } };
}

const minute = 60_000, day = 24 * 60 * minute, week = 7 * day;

function withDeadline(access: SessionAccess, now: number, policy: "standard" | "urgent"): SessionAccess {
  return { sql: `${access.sql}, ${handoffDeadlineSql(policy, "?")}`, params: [...access.params, staffedOffsets(now)] };
}

function adminScope(condition: string): string {
  return `SELECT c.id AS context_id, m.id AS membership_id, m.business_id, m.account_id FROM account_contexts c
    JOIN membership_roles r ON r.id = c.role_grant_id AND r.role = 'provider_admin' AND r.revoked_at IS NULL AND r.granted_at <= ${at}
    JOIN memberships m ON m.id = r.membership_id AND m.state = 'active'
    JOIN accounts a ON a.id = m.account_id AND a.state = 'active'
    JOIN businesses b ON b.id = m.business_id AND b.state = 'approved'
    WHERE c.role = 'provider_admin' AND (${condition})`;
}

const liveIntake = (grant: string) => `${grant}.capability = 'intake' AND ${liveTerm(grant)}`;

function notification(access: SessionAccess, guard: CommandStatement, ref: string, kind: string, audience: CommandStatement,
  now: number, expiresAt: CommandStatement, link: { kind: string; resource: string },
) {
  const event = `${kind}:${ref}`;
  const matching = scopedStatement(access, `SELECT n.id, n.context_id FROM notifications n
    WHERE n.context_id IN (${audience.sql}) AND n.event_key = ?`, ...audience.params ?? [], event);
  const targets = scopedStatement(access, `SELECT ? AS kind, ? AS resource_id, a.context_id AS required_scope,
    (${expiresAt.sql}) AS expires_at, ${at} AS created_at FROM (${audience.sql}) a`,
  link.kind, link.resource, ...expiresAt.params ?? [], ...audience.params ?? []);
  return {
    writes: createLinkedNotifications(targets, guard, event, kind),
    changes: `SELECT 'notification' AS kind, n.id AS resource_id, n.context_id AS partition_key, 'upsert' AS op, ${at} AS at
      FROM (${matching.sql}) n`,
    params: matching.params ?? [],
    effects: { sql: `SELECT lower(hex(randomblob(16))) AS id, 'notification_push' AS kind, 'notification_push:' || n.id AS dedupe_key,
      n.id AS resource_ref, ? AS due_at, (${expiresAt.sql}) AS expires_at FROM (${matching.sql}) n`,
    params: [now, ...expiresAt.params ?? [], ...matching.params ?? []] },
  };
}

// `source` is the language of a written request, or NULL. With no pair enabled the outbox insert stays as it was.
function withRequestTranslation(effects: CommandStatement, request: string, source: CommandStatement, readers: CommandStatement,
  pairs: readonly LanguagePair[], now: number): CommandStatement {
  if (!pairs.length) return effects;
  const intents = documentIntents("request", { sql: "?", params: [request] }, source, readers, pairs, now);
  return { sql: `${effects.sql} UNION ALL ${intents.sql}`, params: [...effects.params ?? [], ...intents.params ?? []] };
}

const claimedRequestLanguage = (job: string): CommandStatement => ({
  sql: "SELECT original_language FROM requests WHERE job_id = ? AND original_text IS NOT NULL", params: [job],
});

function syncJob(includeCustomers: boolean): string {
  return `SELECT 'job' AS kind, j.id AS resource_id, a.context_id AS partition_key, 'upsert' AS op, ${at} AS at FROM job_record j JOIN (
    ${adminScope("m.business_id = (SELECT business_id FROM job_record)")}
    UNION ALL
    ${foremanScope(`m.business_id = (SELECT business_id FROM job_record) AND (m.id = (SELECT accountable_foreman_membership_id FROM job_record)
      OR EXISTS (SELECT 1 FROM job_grants g JOIN business_grants bg ON bg.membership_id = m.id AND bg.capability = 'backup_foreman'
        WHERE g.job_id = (SELECT id FROM job_record) AND g.context_id = c.id AND g.capability = 'backup'
          AND ${liveTerm("g")} AND ${liveTerm("bg")}))`)}
  ) a ON 1${includeCustomers ? ` UNION ALL
    SELECT 'job', j.id, c.id, 'upsert', ${at} FROM job_record j
    JOIN requests r ON r.job_id = j.id JOIN places p ON p.id = j.place_id AND p.state <> 'restricted'
    JOIN place_people pp ON pp.place_id = p.id AND pp.ends_at IS NULL AND pp.verified_from <= ${at}
    JOIN accounts ca ON ca.id = pp.account_id AND ca.state = 'active'
    JOIN account_contexts c ON c.account_id = pp.account_id AND c.role = 'customer'
    WHERE (pp.account_id = j.requester_id OR r.submitted_at >= pp.history_from)
      AND (p.owner_id = pp.account_id OR EXISTS (SELECT 1 FROM place_grants g WHERE g.place_id = p.id AND g.account_id = pp.account_id
        AND g.capability = 'view' AND ${liveTerm("g")}))` : ""}`;
}

function changesFor(now: number, job: string, sql: string, ...params: unknown[]): CommandStatement {
  return { sql: `WITH clock AS (SELECT ? AS at), job_record AS MATERIALIZED (SELECT * FROM jobs WHERE id = ?) ${sql}`, params: [now, job, ...params] };
}

function addIntakeGrant(access: SessionAccess, guard: CommandStatement, handoff: string): CommandStatement {
  return scopedStatement(access, `INSERT INTO job_grants (job_id, context_id, capability, valid_from, valid_until)
    SELECT h.job_id, recipient.context_id, 'intake', h.offered_at, h.expires_at
    FROM job_handoffs h JOIN recipient ON h.recipient_id = recipient.membership_id WHERE h.id = ? AND ${guard.sql}`,
  handoff, ...guard.params ?? []);
}

function revokeIntake(guard: CommandStatement, handoff: string, now: number): CommandStatement {
  return { sql: `UPDATE job_grants SET revoked_at = ? WHERE capability = 'intake' AND revoked_at IS NULL AND ${guard.sql}
    AND (job_id, context_id, valid_from, valid_until) IN (
      SELECT h.job_id, c.id, h.offered_at, h.expires_at FROM job_handoffs h
      JOIN memberships m ON m.id = h.recipient_id JOIN account_contexts c ON c.business_id = m.business_id AND c.account_id = m.account_id
        AND c.role = 'foreman' WHERE h.id = ?)`, params: [now, ...guard.params ?? [], handoff] };
}

const offerRecipient = `SELECT c.id AS context_id FROM job_handoffs h JOIN memberships m ON m.id = h.recipient_id
  JOIN account_contexts c ON c.business_id = m.business_id AND c.account_id = m.account_id AND c.role = 'foreman' WHERE h.id = ?`;
const incumbentContext = `SELECT c.id AS context_id FROM job_handoffs h JOIN memberships m ON m.id = h.incumbent_id
  JOIN account_contexts c ON c.business_id = m.business_id AND c.account_id = m.account_id AND c.role = 'foreman' WHERE h.id = ?`;

function handoffChanges(row: string, action: "upsert" | "remove"): string {
  return `SELECT 'job_handoff', ?, context_id, '${action}', ${at} FROM (${row})`;
}

const sentJourney = JSON.stringify(projectJourney({
  jobState: "open", quoteIssued: false, windowConfirmed: false, visitReached: false, signedOff: false, paymentMatched: false,
}));

const requestTaken = "json_object('code', 'CONFLICT', 'current', json_object('kind', 'request_taken'))";
const notFound = "json_object('code', 'NOT_FOUND')";

// The request waits in open_requests until a claim seat takes it; nothing is offered to one business.
export function planRequest(ctx: RequestScope, access: SessionAccess, input: SubmitRequest, pairs: readonly LanguagePair[]) {
  const { payload, expectedRevision, operationId } = input;
  const originalText = payload.originalText?.trim() ? payload.originalText : null;
  const attachmentCount = payload.attachmentIds?.length ?? 0;
  const attachmentIds = attachmentCount ? JSON.stringify(payload.attachmentIds) : null;
  const mediaEligible = attachmentIds === null ? (originalText === null ? "0" : "1") : `(
    SELECT count(*) = ? AND count(*) - count(a.duration_ms) <= 5
      AND count(a.duration_ms) ${originalText === null ? "= 1" : "<= 1"}
    FROM json_each(?) ids JOIN attachments a ON a.id = ids.value JOIN media_stages stage ON stage.id = a.stage_id
    WHERE ${stagedAttachmentSql("a", "stage", "request", "scope.context_id", "(SELECT id FROM target_place)")}
  )`;
  const id = crypto.randomUUID();
  const requestAccess: SessionAccess = { sql: `${access.sql}, target_place AS MATERIALIZED (
      SELECT p.id, p.revision, p.state, s.account_id FROM live_scope s JOIN places p ON p.id = ?
      JOIN place_people pp ON pp.place_id = p.id AND pp.account_id = s.account_id AND pp.ends_at IS NULL AND pp.verified_from <= ${at}
      JOIN place_grants g ON g.place_id = p.id AND g.account_id = s.account_id AND g.capability = 'request' AND ${liveTerm("g")}
      WHERE s.role = 'customer'
    )`, params: [...access.params, payload.placeId] };
  const cap = MAX_UNCLAIMED_REQUESTS_PER_REQUESTER;
  const unclaimed = `(SELECT count(*) FROM (SELECT 1 FROM open_requests WHERE requester_id = scope.account_id LIMIT ${cap}))`;
  const daily = receiptQuota(["jobs.submit_request"], MAX_REQUESTS_PER_REQUESTER_PER_DAY, ctx.now);
  return planReceipt(ctx, requestAccess, {
    command: "jobs.submit_request", operationId, input, resultRef: id,
    authorize: { sql: "EXISTS (SELECT 1 FROM target_place)" },
    eligible: { sql: `EXISTS (SELECT 1 FROM target_place WHERE revision = ? AND state = 'active')
      AND NOT EXISTS (SELECT 1 FROM jobs WHERE requester_id = scope.account_id AND request_operation_id = ?)
      AND NOT EXISTS (SELECT 1 FROM open_requests WHERE requester_id = scope.account_id AND request_operation_id = ?)
      AND ${unclaimed} < ${cap} AND ${daily.open.sql} AND ${mediaEligible}`,
    params: [expectedRevision, operationId, operationId, ...daily.open.params,
      ...(attachmentIds === null ? [] : [attachmentCount, attachmentIds])] },
    writes: (guard) => {
      const notice = notification(requestAccess, guard, id, offeredNotice, { sql: `SELECT context_id FROM (${claimSeat("1")})` },
        ctx.now, { sql: "?", params: [ctx.now + week] }, { kind: "job_request", resource: id });
      return {
        statements: [
          scopedStatement(requestAccess, `INSERT INTO open_requests (id, reference, place_id, requester_id, request_operation_id, trade,
            original_text, original_language, arrival_arrangement, arrival_contact_name, safe_note, submitted_at)
            SELECT ?, ?, p.id, p.account_id, ?, ?, ?, ?, ?, ?, ?, ? FROM target_place p WHERE ${guard.sql}`,
          id, `BB-${id.replaceAll("-", "").toUpperCase()}`, operationId, payload.trade ?? null, originalText,
          payload.originalLanguage ?? null, payload.arrivalArrangement, payload.arrivalContactName ?? null, payload.safeNote ?? null,
          ctx.now, ...guard.params ?? []),
          ...(attachmentIds === null ? [] : [{
            sql: `INSERT INTO open_request_attachments (request_id, attachment_id) SELECT ?, value FROM json_each(?) WHERE ${guard.sql}`,
            params: [id, attachmentIds, ...guard.params ?? []],
          }, {
            // A withdrawal that committed first leaves a due date on a photo that is already 'ordinary'; the new link must clear it.
            sql: `UPDATE attachments SET retention_class = 'ordinary', delete_after = NULL
              WHERE id IN (SELECT value FROM json_each(?)) AND (retention_class = 'unlinked' OR delete_after IS NOT NULL) AND ${guard.sql}`,
            params: [attachmentIds, ...guard.params ?? []],
          }]),
          ...notice.writes,
        ],
        changes: { sql: `WITH clock AS (SELECT ? AS at) ${notice.changes}`, params: [ctx.now, ...notice.params] },
        effects: withRequestTranslation(notice.effects, id,
          { sql: "?", params: [originalText === null ? null : payload.originalLanguage ?? null] },
          { sql: `WITH clock AS (SELECT ? AS at) ${claimSeat("1")}`, params: [ctx.now] }, pairs, ctx.now),
      };
    },
  }, { sql: `SELECT json_object('jobId', x.id, 'reference', x.reference, 'submittedAt', x.submitted_at, 'journey', json(?)) FROM (
      SELECT id, reference, submitted_at, requester_id, place_id FROM open_requests WHERE id = r.result_ref
      UNION ALL SELECT j.id, j.reference, request.submitted_at, j.requester_id, j.place_id
      FROM jobs j JOIN requests request ON request.job_id = j.id WHERE j.id = r.result_ref
    ) x WHERE x.requester_id = scope.account_id AND x.place_id = (SELECT id FROM target_place)`, params: [sentJourney] }, {
    revision: { sql: "SELECT revision FROM target_place", expected: expectedRevision },
    // Only the daily refusal carries retryAt: clients tell it from the open-request cap by that field.
    rejection: { sql: `CASE WHEN ${unclaimed} >= ${cap} THEN json_object('code', 'RATE_LIMITED') ELSE ${daily.exhausted.sql} END`,
      params: daily.exhausted.params },
  });
}

type Unversioned = RouteResponse<(typeof claimRequestRoute)["input"]>["body"];

// The first claim inserts the job under the request's id and reference; every later claim finds no open row and writes nothing.
// Only the claimant's own claimed job is ever projected, and only a seat that was offered the request learns it was taken:
// any other id is NOT_FOUND, so the endpoint never confirms that a job exists.
export function planClaim(ctx: RequestScope, access: SessionAccess, request: string, { operationId }: Unversioned,
  pairs: readonly LanguagePair[],
) {
  const target: SessionAccess = { sql: `${access.sql},
    claimant AS MATERIALIZED (${claimSeat("c.id = (SELECT context_id FROM live_scope)")}),
    target_request AS MATERIALIZED (SELECT o.* FROM open_requests o JOIN places p ON p.id = o.place_id AND p.state = 'active' WHERE o.id = ?)`,
  params: [...access.params, request] };
  const offered = `${offeredNotice}:${request}`;
  const claimed = `SELECT 1 FROM jobs j WHERE j.id = ? AND j.origin = 'plannearby'
    AND j.accountable_foreman_membership_id = (SELECT membership_id FROM claimant)`;
  return planReceipt(ctx, target, {
    command: "jobs.claim_request", operationId, input: [request], resultRef: request,
    authorize: { sql: "EXISTS (SELECT 1 FROM claimant)" },
    eligible: { sql: "EXISTS (SELECT 1 FROM target_request)" },
    unchanged: { sql: `EXISTS (${claimed})`, params: [request] },
    writes: (guard) => {
      const fence = guard.params ?? [];
      // Read from the new job: the open row is gone by the time effects and sync rows are selected.
      const notice = notification(target, guard, request, claimedNotice, {
        sql: `SELECT c.id AS context_id FROM jobs j JOIN account_contexts c ON c.account_id = j.requester_id AND c.role = 'customer'
          WHERE j.id = ? UNION SELECT context_id FROM (${adminScope("m.business_id = (SELECT business_id FROM jobs WHERE id = ?)")})`,
        params: [request, request],
      }, ctx.now, { sql: "?", params: [ctx.now + week] }, { kind: "job_update", resource: request });
      return {
        statements: [
          scopedStatement(target, `INSERT INTO jobs (id, reference, business_id, place_id, requester_id, request_operation_id,
            accountable_foreman_membership_id, trade, origin, state)
            SELECT o.id, o.reference, c.business_id, o.place_id, o.requester_id, o.request_operation_id, c.membership_id, o.trade,
              'plannearby', 'open' FROM target_request o CROSS JOIN claimant c WHERE ${guard.sql}`, ...fence),
          { sql: `INSERT INTO requests (job_id, original_text, original_language, arrival_arrangement, arrival_contact_name, safe_note, submitted_at)
            SELECT id, original_text, original_language, arrival_arrangement, arrival_contact_name, safe_note, submitted_at
            FROM open_requests WHERE id = ? AND ${guard.sql}`, params: [request, ...fence] },
          { sql: `INSERT INTO request_attachments (job_id, attachment_id)
            SELECT request_id, attachment_id FROM open_request_attachments WHERE request_id = ? AND ${guard.sql}`, params: [request, ...fence] },
          { sql: `DELETE FROM open_request_attachments WHERE request_id = ? AND ${guard.sql}`, params: [request, ...fence] },
          { sql: `DELETE FROM open_requests WHERE id = ? AND ${guard.sql}`, params: [request, ...fence] },
          createJobThreads(request, guard),
          // Reading the losers' offers clears their badge and stops their pending pushes.
          { sql: `UPDATE notifications SET read_at = ? WHERE event_key = ? AND read_at IS NULL AND ${guard.sql}`,
            params: [ctx.now, offered, ...fence] },
          ...notice.writes,
        ],
        changes: changesFor(ctx.now, request, `${syncJob(true)}
          UNION ALL SELECT 'notification', n.id, n.context_id, 'upsert', ${at} FROM notifications n WHERE n.event_key = ?
          UNION ALL ${notice.changes}`, offered, ...notice.params),
        effects: withRequestTranslation(notice.effects, request, claimedRequestLanguage(request), {
          sql: "SELECT m.account_id FROM jobs j JOIN memberships m ON m.id = j.accountable_foreman_membership_id WHERE j.id = ?",
          params: [request],
        }, pairs, ctx.now),
      };
    },
  }, { sql: `SELECT json_object('jobId', j.id, 'reference', j.reference, 'revision', j.revision) FROM jobs j
    WHERE j.id = ? AND j.origin = 'plannearby' AND j.accountable_foreman_membership_id = (SELECT membership_id FROM claimant)`, params: [request] },
  { rejection: { sql: `CASE WHEN EXISTS (SELECT 1 FROM jobs WHERE id = ? AND origin = 'plannearby')
    AND EXISTS (SELECT 1 FROM notifications WHERE event_key = ? AND context_id = (SELECT context_id FROM claimant))
    THEN ${requestTaken} ELSE ${notFound} END`, params: [request, offered] } });
}

export function planWithdrawRequest(ctx: RequestScope, access: SessionAccess, request: string, { operationId }: Unversioned) {
  return planReceipt(ctx, access, {
    command: "jobs.withdraw_request", operationId, input: [request], resultRef: request,
    authorize: { sql: "scope.role = 'customer'" },
    eligible: { sql: "EXISTS (SELECT 1 FROM open_requests WHERE id = ? AND requester_id = scope.account_id)", params: [request] },
    writes: (guard) => ({
      statements: withdrawOpenRequest(request, guard, ctx.now),
      changes: { sql: `SELECT 'notification' AS kind, n.id AS resource_id, n.context_id AS partition_key, 'upsert' AS op, ? AS at
        FROM notifications n WHERE n.event_key = ?`, params: [ctx.now, `${offeredNotice}:${request}`] },
    }),
  }, { sql: "SELECT json_object('jobId', r.result_ref, 'withdrawnAt', r.committed_at) WHERE r.result_ref = ?", params: [request] }, {
    rejection: { sql: `CASE WHEN EXISTS (SELECT 1 FROM jobs WHERE id = ? AND requester_id = scope.account_id) THEN ${requestTaken}
      ELSE ${notFound} END`, params: [request] },
  });
}

type Offer = RouteResponse<(typeof offerJobHandoffRoute)["input"]>["body"];
type Decision = RouteResponse<(typeof declineJobHandoffRoute)["input"]>["body"];

const handoffReceipt = (state: HandoffReceipt["state"], revision: number): CommandStatement => ({
  sql: `SELECT json_object('jobId', h.job_id, 'handoffId', h.id, 'revision', ?, 'state', '${state}', 'expiresAt', h.expires_at,
    'endedAt', ${state === "offered" ? "NULL" : "h.ended_at"}) FROM job_handoffs h
    WHERE h.id = r.result_ref AND h.job_id = (SELECT id FROM target_job)${state === "offered" ? "" : ` AND h.state = '${state}'`}`,
  params: [revision],
});

export function planHandoffOffer(ctx: RequestScope, access: SessionAccess, job: string, input: Offer, pairs: readonly LanguagePair[]) {
  const { expectedRevision, operationId, payload: { recipientMembershipId: member, reofferOfId, urgentCallConfirmed } } = input;
  const policy = urgentCallConfirmed ? "urgent" : "standard";
  const handoff = crypto.randomUUID();
  const target: SessionAccess = { sql: `${access.sql}, target_job AS MATERIALIZED (SELECT * FROM jobs WHERE id = ?),
    calendar_area AS (SELECT a.* FROM target_job j JOIN businesses b ON b.id = j.business_id JOIN operating_areas a ON a.id = b.catchment_id),
    recipient AS MATERIALIZED (${foremanScope("m.id = ? AND m.business_id = (SELECT business_id FROM target_job)")}),
    latest AS MATERIALIZED (${latestHandoff("(SELECT id FROM target_job)", "h.*")})`, params: [...access.params, job, member] };
  const offerAccess = withDeadline(target, ctx.now, policy);
  const nextOffer = reofferOfId === undefined ? initialHandoffAllowed("h")
    : `h.id = ? AND ${reofferAllowed("j", "h")} AND h.recipient_id <> target.membership_id`;
  return planReceipt(ctx, offerAccess, {
    command: "jobs.offer_handoff", operationId, input: [job, input], resultRef: handoff,
    authorize: { sql: `EXISTS (SELECT 1 FROM target_job j WHERE ${liveProviderHandoff("scope", "j.business_id")})` },
    eligible: { sql: `EXISTS (SELECT 1 FROM target_job j CROSS JOIN recipient target CROSS JOIN deadline LEFT JOIN latest h ON 1
      WHERE j.revision = ? AND ${handoffRecipientAllowed("j", "target.membership_id", "target.context_id")}
        AND ${nextOffer})`, params: [expectedRevision, ...reofferOfId === undefined ? [] : [reofferOfId]] },
    writes: (guard) => {
      const notice = notification(target, guard, handoff, "job_handoff_offered", { sql: offerRecipient, params: [handoff] }, ctx.now,
        { sql: "SELECT expires_at FROM job_handoffs WHERE id = ?", params: [handoff] }, { kind: "job_handoff", resource: handoff });
      return {
      statements: [
        ...(reofferOfId === undefined ? [] : [
          { sql: `UPDATE job_handoffs SET state = 'expired', ended_at = ? WHERE id = ? AND state = 'offered' AND ${guard.sql}`,
            params: [ctx.now, reofferOfId, ...guard.params ?? []] },
          revokeIntake(guard, reofferOfId, ctx.now),
          bumpVisibilityEpoch(guard, { sql: offerRecipient, params: [reofferOfId] }),
        ]),
        scopedStatement(offerAccess, `INSERT INTO job_handoffs (id, job_id, business_id, incumbent_id, recipient_id, issuer_id,
          reoffer_of_id, policy, call_confirmed_at, offered_at, expires_at, state)
          SELECT ?, j.id, j.business_id, j.accountable_foreman_membership_id, recipient.membership_id, scope.account_id,
            ?, ?, ?, ${at}, deadline.expires_at, 'offered' FROM target_job j CROSS JOIN live_scope scope CROSS JOIN recipient CROSS JOIN deadline WHERE ${guard.sql}`,
        handoff, reofferOfId ?? null, policy, urgentCallConfirmed ? ctx.now : null, ...guard.params ?? []),
        { sql: `UPDATE jobs SET revision = revision + 1 WHERE id = ? AND ${guard.sql}`, params: [job, ...guard.params ?? []] },
        addIntakeGrant(target, guard, handoff),
        ...notice.writes,
      ],
      changes: changesFor(ctx.now, job, `${syncJob(false)} UNION ALL ${handoffChanges(offerRecipient, "upsert")}
        UNION ALL ${notice.changes}${reofferOfId === undefined ? "" : ` UNION ALL ${handoffChanges(offerRecipient, "remove")}`}`,
      handoff, handoff, ...notice.params, ...reofferOfId === undefined ? [] : [reofferOfId, reofferOfId]),
      effects: withRequestTranslation(notice.effects, job, claimedRequestLanguage(job),
        { sql: "SELECT account_id FROM memberships WHERE id = ?", params: [member] }, pairs, ctx.now),
      topics: [{ kind: "provider-job", opaqueId: job }],
    }; },
  }, handoffReceipt("offered", expectedRevision + 1), { revision: { sql: "SELECT revision FROM target_job", expected: expectedRevision } });
}

export function planHandoffDecision(ctx: RequestScope, access: SessionAccess, job: string, handoff: string,
  input: Decision, state: "accepted" | "declined" | "withdrawn",
) {
  const { operationId, expectedRevision, payload } = input;
  const target: SessionAccess = { sql: `${access.sql}, target_job AS MATERIALIZED (SELECT * FROM jobs WHERE id = ?),
    offer AS MATERIALIZED (SELECT * FROM job_handoffs WHERE id = ? AND job_id = (SELECT id FROM target_job)),
    recipient AS MATERIALIZED (${foremanScope("m.id = (SELECT recipient_id FROM offer)")})`, params: [...access.params, job, handoff] };
  const withdraw = state === "withdrawn", accept = state === "accepted";
  const audience = withdraw ? "SELECT context_id FROM recipient" : `SELECT context_id FROM (
    ${adminScope("m.business_id = (SELECT business_id FROM offer) AND ((SELECT issuer_id FROM offer) IS NULL OR m.account_id = (SELECT issuer_id FROM offer))")}
    ${accept ? ` UNION ${foremanScope("m.id = (SELECT incumbent_id FROM offer)")}` : ""})`;
  const loser = `SELECT context_id FROM (${offerRecipient})${accept ? ` UNION ${incumbentContext}` : ""}`;
  return planReceipt(ctx, target, {
    command: `jobs.handoff_${state}`, operationId, input: [job, handoff, input], resultRef: handoff,
    authorize: { sql: withdraw
      ? `EXISTS (SELECT 1 FROM offer h WHERE h.issuer_id = scope.account_id AND ${liveProviderHandoff("scope", "h.business_id")})`
      : `EXISTS (SELECT 1 FROM recipient f WHERE f.context_id = scope.context_id)` },
    eligible: { sql: `EXISTS (SELECT 1 FROM offer h JOIN target_job j ON j.id = h.job_id
      WHERE j.state = 'open' AND j.revision = ? AND h.state = 'offered' AND h.offered_at <= ${at} AND h.expires_at > ${at}
        AND h.incumbent_id IS j.accountable_foreman_membership_id${withdraw ? "" : ` AND EXISTS (
          SELECT 1 FROM job_grants g WHERE g.job_id = j.id AND g.context_id = scope.context_id AND ${liveIntake("g")})`})`, params: [expectedRevision] },
    writes: (guard) => {
      const notice = notification(target, guard, handoff, `job_handoff_${state}`, { sql: audience }, ctx.now,
        { sql: "?", params: [ctx.now + week] }, { kind: "job_update", resource: job });
      return {
      statements: [
        { sql: `UPDATE job_handoffs SET state = ?, ended_at = ?, decline_reason = ? WHERE id = ? AND ${guard.sql}`,
          params: [state, ctx.now, state === "declined" ? payload.reason ?? null : null, handoff, ...guard.params ?? []] },
        { sql: `UPDATE jobs SET revision = revision + 1${accept ? ", accountable_foreman_membership_id = (SELECT recipient_id FROM job_handoffs WHERE id = ?)" : ""}
          WHERE id = ? AND ${guard.sql}`, params: [...accept ? [handoff] : [], job, ...guard.params ?? []] },
        revokeIntake(guard, handoff, ctx.now),
        bumpVisibilityEpoch(guard, { sql: loser, params: accept ? [handoff, handoff] : [handoff] }),
        ...notice.writes,
      ],
      changes: changesFor(ctx.now, job, `${syncJob(accept)} UNION ${handoffChanges(offerRecipient, "remove")}
        UNION ${notice.changes}${accept ? ` UNION SELECT 'job', ?, context_id, 'upsert', ${at} FROM (${incumbentContext})` : ""}`,
      handoff, handoff, ...notice.params, ...accept ? [job, handoff] : []),
      effects: notice.effects,
      topics: [{ kind: "provider-job", opaqueId: job }],
      topicChanges: accept ? changesFor(ctx.now, job, `SELECT 'provider-job' AS kind, j.id AS opaque_id, s.context_id AS revoked_scope_id
        FROM job_record j CROSS JOIN (SELECT c.id AS context_id, c.business_id, c.role FROM account_contexts c
          WHERE c.id = (SELECT context_id FROM (${incumbentContext}))) s WHERE NOT ${foreman("s")}
        UNION ALL SELECT 'thread', t.id, (SELECT context_id FROM (${incumbentContext})) FROM chat_threads t
          WHERE t.job_id = (SELECT id FROM job_record)`, handoff, handoff) : undefined,
    }; },
  }, handoffReceipt(state, expectedRevision + 1), { revision: { sql: "SELECT revision FROM target_job", expected: expectedRevision } });
}

const operationResource = `CASE r.command
  WHEN 'places.create' THEN (
    SELECT 'place' FROM places p JOIN place_people pp ON pp.place_id = p.id AND pp.account_id = scope.account_id
    WHERE p.id = r.result_ref AND ${placeReadable("p", "pp", "scope")})
  WHEN 'jobs.submit_request' THEN (
    SELECT 'job' FROM (
      SELECT place_id FROM open_requests WHERE id = r.result_ref AND requester_id = scope.account_id
      UNION ALL SELECT place_id FROM jobs WHERE id = r.result_ref AND requester_id = scope.account_id
    ) x JOIN places p ON p.id = x.place_id JOIN place_people pp ON pp.place_id = p.id AND pp.account_id = scope.account_id
    WHERE ${placeReadable("p", "pp", "scope")})
  WHEN 'case.report' THEN (
    SELECT 'case' FROM problem_cases pc JOIN jobs j ON j.id = pc.job_id JOIN places p ON p.id = j.place_id
    JOIN place_people pp ON pp.place_id = p.id AND pp.account_id = scope.account_id
    LEFT JOIN requests req ON req.job_id = j.id
    WHERE pc.id = r.result_ref AND pc.reporter_id = scope.account_id AND pc.opened_at <= ${at}
      AND ${placeReadable("p", "pp", "scope")} AND (j.requester_id = scope.account_id OR req.submitted_at >= pp.history_from))
  END`;

type OperationRow = { context_id: string | null; committedAt: number | null;
  resourceKind?: NonNullable<OperationStatus["resource"]>["kind"] | null; resourceId?: string };

export function readOperation(access: SessionAccess, operation: OperationId, now: number, includeResource: boolean): CommandInput<OperationRow | undefined> {
  return { statements: [scopedStatement(includeResource ? accessClock(access, now) : access, `SELECT
    scope.context_id, r.committed_at AS committedAt${includeResource ? `, ${operationResource} AS resourceKind, r.result_ref AS resourceId` : ""}
    FROM acting_session a LEFT JOIN live_scope scope ON scope.account_id = a.account_id
    LEFT JOIN operation_receipts r ON r.account_id = scope.account_id AND r.context_id = scope.context_id AND r.operation_id = ?`, operation)],
  decode: ([result]) => result?.results[0] as OperationRow | undefined };
}

type SupportInput = RouteResponse<(typeof submitSupportRoute)["input"]>["body"];
type AnonymousSupport = { lookup: CryptoKey; source: string };
const anonymousSupportLimit = 3;
const anonymousSupportWindow = 60 * minute;
const accountSupportLimit = 10;

function supportEffect(id: string, now: number): CommandStatement {
  return { sql: `SELECT ? AS id, '${supportMailKind}' AS kind, ? AS dedupe_key, ? AS resource_ref, ? AS due_at, ? AS expires_at`,
    params: [crypto.randomUUID(), `${supportMailKind}:${id}`, id, now, now + week] };
}

export async function planSupport(ctx: RequestScope, access: SessionAccess | AnonymousSupport, input: SupportInput, encryptionKey?: string) {
  const { payload, operationId } = input;
  const id = crypto.randomUUID();
  const encryption = payload.replyEmail === undefined ? null : await loadDeliveryKey(encryptionKey);
  if (payload.replyEmail !== undefined && !encryption) return null;
  const encrypted = encryption && await sealDelivery(encryption, id, JSON.stringify(payload.replyEmail));
  const params = [id, payload.kind, payload.message, payload.reference ?? null, encrypted, ctx.now];
  const fields = `id, reporter_id, kind, state, message, reported_reference, reply_email_ciphertext, received_at`;
  const projection = "json_object('reference', c.id, 'receivedAt', c.received_at)";
  if ("sql" in access) {
    const unusedId = "NOT EXISTS (SELECT 1 FROM support_cases WHERE reporter_id = scope.account_id AND operation_id = ?)";
    // An indexed, bounded scan finds the case whose expiry frees the next slot.
    const quota = `FROM support_cases WHERE reporter_id = scope.account_id AND received_at > ?
      ORDER BY received_at DESC LIMIT 1 OFFSET ${accountSupportLimit - 1}`;
    const cutoff = ctx.now - day;
    return planReceipt(ctx, access, {
      command: "access.submit_support", operationId, input, resultRef: id,
      eligible: { sql: `${unusedId} AND (SELECT received_at ${quota}) IS NULL`, params: [operationId, cutoff] },
      writes: (guard) => ({
        statements: [scopedStatement(access, `INSERT INTO support_cases (${fields}, operation_id)
          SELECT ?, s.account_id, ?, 'open', ?, ?, ?, ?, ? FROM live_scope s WHERE ${guard.sql}`, ...params, operationId, ...guard.params ?? []),
        // No wake: only the minute sweep sends support mail.
        recordEffectIntents(guard, supportEffect(id, ctx.now))],
      }),
    }, { sql: `SELECT ${projection} FROM support_cases c WHERE c.id = r.result_ref AND c.reporter_id = scope.account_id` }, {
      rejection: { sql: `CASE WHEN ${unusedId} THEN (SELECT json_object('code', 'RATE_LIMITED', 'retryAt', received_at + ${day}) ${quota}) END`,
        params: [operationId, cutoff] },
    });
  }
  return planAnonymousSupport(ctx, access, input, id, fields, params, projection);
}

async function planAnonymousSupport(ctx: RequestScope, { lookup, source }: AnonymousSupport, { operationId, expectedRevision, payload }: SupportInput,
  id: string, fields: string, params: unknown[], projection: string,
): Promise<CommandInput<JobCommandResult>> {
  const sourceKey = await mac(lookup, "support-intake-source", source);
  const inputHash = await mac(lookup, "support-intake-input", operationId,
    JSON.stringify([expectedRevision ?? null, payload.kind, payload.message, payload.reference ?? null, payload.replyEmail ?? null]));
  const cutoff = ctx.now - anonymousSupportWindow;
  const committed = { sql: "EXISTS (SELECT 1 FROM support_cases WHERE id = ?)", params: [id] };
  return { statements: [
    { sql: `INSERT INTO support_cases (${fields})
      SELECT ?, NULL, ?, 'open', ?, ?, ?, ? WHERE NOT EXISTS (
        SELECT 1 FROM anonymous_support_receipts WHERE operation_id = ?
      ) AND (SELECT count(*) FROM anonymous_support_receipts WHERE source_key = ? AND committed_at > ?) < ?`,
    params: [...params, operationId, sourceKey, cutoff, anonymousSupportLimit] },
    { sql: `INSERT INTO anonymous_support_receipts (source_key, operation_id, input_hash, case_id, committed_at)
      SELECT ?, ?, ?, ?, ? WHERE ${committed.sql}`, params: [sourceKey, operationId, inputHash, id, ctx.now, ...committed.params] },
    recordEffectIntents(committed, supportEffect(id, ctx.now)),
    { sql: `SELECT r.input_hash = ? AS matches_input, ${projection} AS value, r.case_id
      FROM anonymous_support_receipts r JOIN support_cases c ON c.id = r.case_id WHERE r.operation_id = ?`,
    params: [inputHash, operationId] },
    { sql: `SELECT min(committed_at) + ? AS retry_at FROM anonymous_support_receipts
      WHERE source_key = ? AND committed_at > ? AND NOT EXISTS (
        SELECT 1 FROM anonymous_support_receipts WHERE operation_id = ?)`,
    params: [anonymousSupportWindow, sourceKey, cutoff, operationId] },
  ], decode(results) {
    const row = results[3]?.results[0] as { matches_input: number; value: string; case_id: string } | undefined;
    if (row?.matches_input) {
      return { value: row.value, operation: {
        outcome: { operationId, status: row.case_id === id ? "committed" : "replayed", resultRef: row.case_id },
        workKeys: [], topics: [],
      } };
    }
    const rate = results[4]?.results[0] as { retry_at: number | null } | undefined;
    const error: ErrorBody = row ? { code: "OPERATION_ID_REUSED", current: { kind: "operation_id_reused" } }
      : { code: "RATE_LIMITED", ...(rate?.retry_at == null ? {} : { retryAt: rate.retry_at }) };
    return { value: null, error, operation: { outcome: { operationId, status: "rejected", error }, workKeys: [], topics: [] } };
  } };
}
