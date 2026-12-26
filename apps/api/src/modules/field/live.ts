import type { RouteResponse, finishVisitWorkRoute, publishVisitUpdateRoute, startVisitWorkRoute } from "@plannearby/api-contract";
import type { CommandStatement } from "../../db/commit";
import type { OperationWrites } from "../../db/operations";
import type { RequestScope } from "../../db/scope";
import { exists, scalar } from "../../db/subquery";
import { accessClock, at, displayName, scopedStatement } from "../access/policy";
import type { SessionAccess } from "../auth/session";
import { currentMembership } from "../jobs/projections";
import { confirmedWindow, currentNoCrewStamp, foreman, jobOpen, optedInCustomerZone, publishedCustomerUpdate, visitActionsSql } from "../schedule/policy";
import { coverAllowsShortage } from "../staffing/cover";
import { readyPhotoSql, workerFieldChangeRows } from "./attendance";
import { crewDepartedAt, customerVisitNotice, liveCustomer, withinTrip } from "./customer-visit";
import { customerArrivalMapSql, foremanArrivalMapSql } from "./live-location";
import {
  activeHold, attendanceSql, briefingReceiptSql, currentSafetyVersion, effectiveAttendance, estimateSql, fieldJobs, fieldPosition,
  fieldReceipt, headingSql, holdsSql, instructionSql, jsonRows, pageSize, pageSql, visitAssignments, windowSql, workRows, workStampSql,
} from "./safety";

const visitFrom = `FROM visits v JOIN (${fieldJobs}) j ON j.id = v.job_id ${confirmedWindow("v")}`;
const visitReadable = "booked.id IS NOT NULL AND v.state IN ('booked', 'finished') AND j.state <> 'cancelled' AND j.place_state <> 'restricted'";
const assignedCrew = `sh.visit_id = v.id AND member.business_id = j.business_id AND a.confirmed_at <= ${at}`;
const roster = `${assignedCrew} AND a.state = 'confirmed' AND sh.state IN ('planned', 'active')`;
const leadAssignment = (scope: string) => `(SELECT a.id ${visitAssignments} WHERE ${roster}
  AND slot.is_lead = 1 AND ${scope}.role = 'worker' AND ${scope}.business_id = j.business_id
  AND member.id = ${currentMembership(scope, at)} AND worker.id = ${scope}.account_id
  ORDER BY a.ends_at <= ${at}, a.starts_at, a.id LIMIT 1)`;
/** Somebody of the crew checked in and has not checked out. A check-in under review does not count. */
export const onSite = exists(`SELECT 1 ${visitAssignments} WHERE ${roster} AND member.state = 'active' AND worker.state = 'active'
  AND ${exists(`SELECT 1 FROM attendance_events arrival WHERE arrival.assignment_id = a.id AND arrival.kind = 'arrival'
    AND arrival.actual_at <= ${at} AND ${effectiveAttendance("arrival")}`)}
  AND NOT ${exists(`SELECT 1 FROM attendance_events departure WHERE departure.assignment_id = a.id AND departure.kind = 'departure'
    AND departure.actual_at <= ${at} AND ${effectiveAttendance("departure")}`)}`);
const blockedAssignments = `SELECT assignment.id FROM (SELECT a.id, ${currentSafetyVersion("a.id")} AS version_id
  ${visitAssignments} WHERE ${roster}) assignment WHERE ${activeHold("assignment.id", "assignment.version_id")}
  OR (assignment.version_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM safety_acknowledgements ack
    WHERE ack.version_id = assignment.version_id AND ack.assignment_id = assignment.id AND ack.at <= ${at}))`;

export function customerStampSql(stamp: string, providerName: string): string {
  const base = `json_object('id', ${stamp}.id, 'kind', ${stamp}.kind, 'recordedAt', ${stamp}.recorded_at)`;
  const band = `json_object('startsAt', ${stamp}.band_start, 'endsAt', ${stamp}.band_end)`;
  return `CASE WHEN ${stamp}.kind = 'on_site'
    THEN json_set(${base}, '$.occurredAt', ${stamp}.occurred_at)
    ELSE ${scalar(`WITH stamp_base AS (SELECT json_set(${base}, '$.sharedByName', coalesce((
      SELECT nullif(trim(actor.display_name), '') FROM accounts actor WHERE actor.id = ${stamp}.actor_id), ${providerName})) AS value)
      SELECT CASE ${stamp}.kind
        WHEN 'on_the_way' THEN json_set(value, '$.band', json(${band}))
        WHEN 'arrival_revised' THEN json_set(value, '$.band', json(${band}), '$.correctsId', ${stamp}.corrects_id)
        WHEN 'arrival_withdrawn' THEN json_set(value, '$.correctsId', ${stamp}.corrects_id)
        WHEN 'paused' THEN json_set(value, '$.nextUpdateAt', ${stamp}.next_update_at)
        WHEN 'cover_arranging' THEN json_set(value, '$.nextUpdateAt', ${stamp}.next_update_at)
        WHEN 'photo' THEN ${scalar(`SELECT json_set(stamp_base.value, '$.photo',
          json_object('attachmentId', media.id, 'availability', CASE WHEN ${readyPhotoSql("media")}
            THEN 'available' ELSE 'unavailable' END),
          '$.caption', json(CASE WHEN ${stamp}.caption IS NOT NULL THEN json_object('original',
            json_object('language', ${stamp}.caption_language, 'text', ${stamp}.caption), 'reading', NULL) END))
          FROM update_attachments linked JOIN attachments media ON media.id = linked.attachment_id
          WHERE linked.update_id = ${stamp}.id ORDER BY media.id LIMIT 1`)}
        ELSE value END FROM stamp_base`)} END`;
}
export const latestStamp = (kinds: string, current = "1") => `(SELECT cu.id FROM customer_updates cu WHERE cu.visit_id = v.id AND cu.kind IN (${kinds})
  AND (cu.booked_window_id IS NULL OR cu.booked_window_id = booked.id) AND ${current}
  AND ${publishedCustomerUpdate("cu")} ORDER BY cu.recorded_at DESC, cu.rowid DESC LIMIT 1)`;
// A visit keeps its stamps when it is moved, which releases its crew. What was said of the crew or its journey is not true of the new booking.
const ofBooking = "cu.recorded_at >= booked.confirmed_at";
export const latestTravel = latestStamp("'on_the_way', 'arrival_revised', 'arrival_withdrawn', 'cover_arranging', 'no_crew_available'", ofBooking);
const beforeOnSite = `NOT EXISTS (SELECT 1 FROM customer_updates cu WHERE cu.visit_id = v.id
  AND cu.kind IN ('on_site', 'working', 'finished') AND cu.recorded_at <= ${at}) AND NOT (${onSite})`;
const travelCurrent = (idSql: string) => `EXISTS (SELECT 1 FROM customer_updates prior
  WHERE prior.id = ${latestTravel} AND prior.id = ${idSql} AND prior.kind IN ('on_the_way', 'arrival_revised')
  AND NOT EXISTS (SELECT 1 FROM customer_updates successor WHERE successor.visit_id = v.id AND successor.corrects_id = prior.id))`;
const mayShareNewEstimate = `NOT EXISTS (SELECT 1 FROM customer_updates cu WHERE cu.id = ${latestTravel}
  AND cu.kind IN ('on_the_way', 'arrival_revised'))`;

const confirmedNames = `(SELECT json_group_array(name) FROM (SELECT DISTINCT worker.id, trim(worker.display_name) AS name
  ${visitAssignments} WHERE ${assignedCrew} AND sh.state <> 'cancelled' AND member.state = 'active' AND worker.state = 'active'
  AND (a.state = 'confirmed' OR (v.state = 'finished' AND a.state = 'completed')) AND nullif(trim(worker.display_name), '') IS NOT NULL
  ORDER BY name COLLATE NOCASE, name))`;

// Only facts the customer may know feed the capsule: published stamps, and that the crew set off (the customer is told so).
// Expiry quiets an estimate; it never suggests a check-in, and it leaves a departure standing.
const isEstimate = "arrival.kind IN ('on_the_way', 'arrival_revised')";
const estimateHolds = `(${isEstimate} AND arrival.band_end > ${at})`;
export const sentWithDeparture = (stamp: string) => `EXISTS (SELECT 1 FROM visit_activity_events trip
  WHERE trip.visit_id = v.id AND trip.customer_update_id = ${stamp}.id)`;
// An estimate sent with a departure lapses with it, or it would tell of a check-in under review; the foreman's own lapses at arrival.
// Neither tells of anybody on the way outside the trip of the visit.
const estimateLapsed = `(${isEstimate} AND (NOT (${withinTrip(at)}) OR CASE WHEN ${sentWithDeparture("arrival")}
  THEN stamps.departed_at IS NULL ELSE stamps.step_id IS NOT NULL END))`;
// Once everybody has left, unfinished work says nothing about now.
const stepHolds = "(step.kind = 'finished' OR (step.id IS NOT NULL AND stamps.present))";
const departed = `(stamps.shortage_id IS NULL AND step.id IS NULL AND ${estimateHolds} IS NOT TRUE AND stamps.departed_at IS NOT NULL)`;
/** SQL for when the crew set off and for whether somebody is there while the trip is open, where the caller has read them already. */
export interface VisitUnderway { departedAt: string; present: string }
const readUnderway: VisitUnderway = { departedAt: crewDepartedAt("v", "booked"), present: `(${onSite} AND ${withinTrip(at)})` };
const customerLiveSelection = (arrivalSql: string, projection: string, { departedAt, present } = readUnderway) => scalar(`WITH stamps AS MATERIALIZED (
  SELECT ${latestStamp("'on_site', 'working', 'finished'")} AS step_id,
    ${latestTravel} AS arrival_id,
    ${latestStamp("'crew_confirmed', 'crew_updated', 'cover_arranging'", ofBooking)} AS crew_id,
    ${latestStamp("'on_site', 'working', 'paused', 'finished', 'cover_arranging'")} AS status_id,
    ${currentNoCrewStamp("v.id", "booked")} AS shortage_id,
    ${departedAt} AS departed_at, ${present} AS present
), basis AS (
  SELECT CASE WHEN stamps.shortage_id IS NOT NULL THEN NULL WHEN ${stepHolds} THEN step.kind
      WHEN ${estimateHolds} OR ${departed} THEN 'on_the_way'
      WHEN crew.kind IN ('crew_confirmed', 'crew_updated') THEN 'confirmed' END AS step,
    CASE WHEN stamps.shortage_id IS NOT NULL THEN 'no_crew_available' WHEN status.kind = 'paused' THEN 'paused' WHEN step.kind = 'finished' THEN 'finished'
      WHEN crew.kind = 'cover_arranging' AND (step.id IS NULL OR (crew.recorded_at, crew.rowid) > (step.recorded_at, step.rowid))
        AND ${estimateHolds} IS NOT TRUE THEN 'cover_arranging'
      WHEN ${stepHolds} THEN step.kind
      WHEN ${estimateHolds} OR ${departed} THEN 'on_the_way'
      WHEN ${isEstimate} THEN NULL
      WHEN crew.kind IN ('crew_confirmed', 'crew_updated') THEN 'confirmed' END AS status,
    CASE WHEN step.id IS NULL AND ${estimateHolds}
      THEN ${arrivalSql} END AS arrival,
    CASE WHEN stamps.shortage_id IS NOT NULL THEN stamps.shortage_id WHEN status.kind = 'paused' THEN status.id WHEN step.kind = 'finished' THEN step.id
      WHEN crew.kind = 'cover_arranging' AND (step.id IS NULL OR (crew.recorded_at, crew.rowid) > (step.recorded_at, step.rowid))
        AND ${estimateHolds} IS NOT TRUE THEN crew.id
      WHEN ${departed} THEN NULL
      ELSE coalesce(CASE WHEN ${stepHolds} THEN step.id END, CASE WHEN arrival.kind <> 'no_crew_available' THEN arrival.id END, crew.id) END AS source_id,
    CASE WHEN ${departed} THEN stamps.departed_at END AS departed_at
  FROM stamps LEFT JOIN customer_updates step ON step.id = stamps.step_id
  LEFT JOIN customer_updates arrival ON arrival.id = stamps.arrival_id AND NOT ${estimateLapsed}
  LEFT JOIN customer_updates crew ON crew.id = stamps.crew_id LEFT JOIN customer_updates status ON status.id = stamps.status_id AND stamps.present
)
SELECT ${projection}
FROM basis LEFT JOIN customer_updates source ON source.id = basis.source_id LEFT JOIN accounts actor ON actor.id = source.actor_id`);

const liveSource = (providerName: string) => `CASE WHEN source.id IS NOT NULL THEN json_object('at', coalesce(source.occurred_at, source.recorded_at),
  'sharedByName', CASE WHEN source.kind <> 'on_site' THEN coalesce(nullif(trim(actor.display_name), ''), ${providerName}) END) END`;

const customerSummary = customerLiveSelection(customerStampSql("arrival", "j.provider_name"),
  `json_object('window', json(${windowSql("booked")}), 'confirmedCrewNames', json(${confirmedNames}), 'live',
    json_object('step', basis.step, 'status', basis.status, 'since', coalesce(source.occurred_at, source.recorded_at, basis.departed_at),
      'source', json(${liveSource("j.provider_name")}), 'arrival', json(basis.arrival), 'nextUpdateAt', source.next_update_at))`);

// Expects the C-09 visit/job/confirmed-window aliases (v, j, booked). The
// exact opening is available to authorized viewers; only the requester gets a summary here.
export function customerJobVisitOpeningSql(scope: string, providerName: string, siteZone: string, underway: VisitUnderway): string {
  return `CASE WHEN ${visitReadable} AND ${liveCustomer(scope)} THEN json_object('summary',
    json(CASE WHEN j.requester_id = ${scope}.account_id THEN ${customerLiveSelection(
      `json_object('start', arrival.band_start, 'end', arrival.band_end, 'siteZone', ${siteZone})`,
      `json_object('status', basis.status, 'step', basis.step, 'arrivalWindow', json(basis.arrival),
        'source', json(${liveSource(providerName)}))`,
      underway,
    )} END)) END`;
}

function customerVisitSql(cursorAt: string, cursorId: string, actions: boolean): string {
  return scalar(`WITH visit_page AS MATERIALIZED (
    SELECT cu.id, cu.recorded_at AS at, ${customerStampSql("cu", "j.provider_name")} AS value FROM customer_updates cu
    WHERE cu.visit_id = v.id AND ${publishedCustomerUpdate("cu")} AND (cu.kind <> 'photo' OR EXISTS (
      SELECT 1 FROM update_attachments linked WHERE linked.update_id = cu.id))
      AND (${cursorAt} IS NULL OR (cu.recorded_at, cu.id) < (${cursorAt}, ${cursorId}))
    ORDER BY cu.recorded_at DESC, cu.id DESC LIMIT ${pageSize + 1}
  ) SELECT json_set(${customerSummary}, '$.visitId', v.id, '$.job', json(${headingSql("j")}),
    '$.siteZone', j.site_zone, '$.providerName', j.provider_name, '$.foremanName', j.foreman_name,
    '$.jobThreadId', (SELECT thread.id FROM chat_threads thread JOIN chat_members cm ON cm.thread_id = thread.id
      WHERE thread.job_id = j.id AND thread.audience = 'job' AND cm.context_id = scope.context_id AND cm.revoked_at IS NULL),
    '$.completionId', (SELECT c.id FROM completions c WHERE c.job_id = j.id AND c.state IN ('submitted', 'signed_off')
      AND c.submitted_at <= ${at} ORDER BY c.no DESC LIMIT 1),
    '$.moments', json(${jsonRows(`SELECT value FROM visit_page ORDER BY at DESC, id DESC LIMIT ${pageSize}`)}),
    '$.page', json(${pageSql("visit_page")}),
    '$.arrivalMap', json(${customerArrivalMapSql()})${actions ? `,
    '$.actions', json(${visitActionsSql("j", "v", "booked", "scope")})` : ""})`);
}

const crewControl = jsonRows(`SELECT json_object('assignmentId', crew.id, 'workerName', crew.name, 'state', crew.state,
  'estimate', json(${estimateSql("crew.id", "j.foreman_name")}), 'attendance', json(${attendanceSql("crew.id")}),
  'holds', json(${holdsSql("crew.id", "crew.version_id")}), 'instruction', json(${instructionSql("crew.version_id")}),
  'briefingReceipt', json(${briefingReceiptSql("crew.version_id", "crew.id")})) AS value FROM (
    SELECT a.id, ${displayName("worker")} AS name, a.state, ${currentSafetyVersion("a.id")} AS version_id
    ${visitAssignments} WHERE ${assignedCrew} AND a.state IN ('confirmed', 'completed') AND sh.state <> 'cancelled'
    ORDER BY sh.starts_at, slot.number, a.id) crew`);

function visitControlProjection(includeCustomerZone: boolean, scope = "scope") {
  return scalar(`WITH work AS MATERIALIZED (${workRows("v.id")}), blocked AS MATERIALIZED (${blockedAssignments})
  SELECT json_object('visitId', v.id, 'revision', v.revision, 'job', json(${headingSql("j")}), 'siteZone', j.site_zone,
    ${includeCustomerZone ? `'customerZone', ${optedInCustomerZone},` : ""}
    'customerName', j.customer_name, 'window', json(${windowSql("booked")}), 'customerPreview', json(${customerSummary}),
    'work', json((SELECT ${workStampSql("work")} FROM work)), 'crew', json(${crewControl}),
    'workGate', json(CASE WHEN v.state = 'finished' THEN json_object('status', 'finished')
      WHEN NOT ${jobOpen()} THEN json_object('status', 'not_authorized')
      WHEN EXISTS (SELECT 1 FROM blocked) THEN json_object('status', 'held', 'blockedAssignments',
        json((SELECT json_group_array(id) FROM (SELECT id FROM blocked ORDER BY id))))
      WHEN NOT (${onSite}) THEN json_object('status', 'not_on_site') ELSE json_object('status', 'ready') END),
    'permittedUpdates', json((SELECT json_group_array(kind) FROM (
      SELECT 'on_the_way' AS kind WHERE ${beforeOnSite} AND ${mayShareNewEstimate}
      UNION ALL SELECT 'arrival_revised' WHERE ${beforeOnSite} AND ${travelCurrent(latestTravel)}
      UNION ALL SELECT 'arrival_withdrawn' WHERE ${beforeOnSite} AND ${travelCurrent(latestTravel)}
      UNION ALL SELECT 'paused' WHERE (SELECT kind FROM work) = 'work_started'
      UNION ALL SELECT 'photo') WHERE v.state = 'booked' AND ${jobOpen()})),
    'arrivalMap', json(${foremanArrivalMapSql(scope)}))`);
}

const controlProjection = visitControlProjection(false);
const shareUpdateProjection = visitControlProjection(true);

// Reused by the foreman's online site log; neither grants access via a cast nor requests a second read.
export function foremanControlSql(visit: string, scope: string): string {
  return scalar(`SELECT ${visitControlProjection(false, scope)} ${visitFrom} WHERE v.id = ${visit} AND ${visitReadable} AND ${foreman(scope)}`);
}

export function readVisitLive(session: SessionAccess, now: number, id: string, cursor?: string, actions = false): CommandStatement | null {
  const position = fieldPosition(cursor);
  if (!position) return null;
  const access = accessClock(session, now);
  return scopedStatement(access, `, visit_input(id, before_at, before_id) AS (VALUES (?, ?, ?))
    SELECT ${scalar(`SELECT CASE WHEN ${liveCustomer("scope")} THEN ${customerVisitSql("input.before_at", "input.before_id", actions)}
      WHEN ${foreman("scope")} THEN ${shareUpdateProjection} END
      ${visitFrom} CROSS JOIN live_scope scope CROSS JOIN visit_input input WHERE v.id = input.id AND ${visitReadable}`)} AS value
    FROM acting_session`, id, position.at, position.id);
}

const visitId = "(SELECT visit_id FROM visit_input)";
const stampId = "(SELECT stamp_id FROM visit_input)";
function visitAccess(session: SessionAccess, now: number, visit: string, stamp: string): SessionAccess {
  const access = accessClock(session, now);
  return { sql: `${access.sql}, visit_input(visit_id, stamp_id) AS (VALUES (?, ?))`, params: [...access.params, visit, stamp] };
}
const authorizeWork = { sql: `EXISTS (SELECT 1 ${visitFrom} WHERE v.id = ${visitId} AND ${visitReadable}
  AND (${foreman("scope")} OR ${leadAssignment("scope")} IS NOT NULL))` };
const authorizeForeman = { sql: `EXISTS (SELECT 1 ${visitFrom} WHERE v.id = ${visitId} AND ${visitReadable} AND ${foreman("scope")})` };
const eligibleVisit = `v.id = ${visitId} AND v.state = 'booked' AND booked.id IS NOT NULL AND ${jobOpen()} AND v.revision = ?
  AND NOT EXISTS (SELECT 1 FROM customer_updates cu WHERE cu.id = ${stampId})`;
const revisionSql = `SELECT v.revision FROM visits v WHERE v.id = ${visitId}`;
const workKind = `(SELECT kind FROM (${workRows("v.id")}))`;
const missingActivity = `NOT EXISTS (SELECT 1 FROM visit_activity_events e WHERE e.id = ${stampId})`;

const eventKey = `'field_live:' || ${stampId}`;

function visitSignals(access: SessionAccess, guard: CommandStatement, visit: string, workChange: "shift" | "both" | null): OperationWrites {
  const notice = customerVisitNotice(access, guard, { visit: visitId, eventKey, kind: "visit_live" });
  return {
    statements: notice.statements,
    changes: scopedStatement(access, `${notice.changeRows}${workChange ? ` UNION ALL ${
      workerFieldChangeRows(`SELECT a.id ${visitAssignments} WHERE sh.visit_id = ${visitId}
        AND a.state = 'confirmed' AND sh.state <> 'cancelled' AND a.confirmed_at <= ${at}`, workChange)
    }` : ""}`),
    effects: notice.effects,
    topics: [{ kind: "customer-visit", opaqueId: visit }],
    topicChanges: { sql: `SELECT 'provider-job' AS kind, job_id AS opaque_id, NULL AS revoked_scope_id FROM visits WHERE id = ?`,
      params: [visit] },
  };
}

function insertCustomerStamp(access: SessionAccess, guard: CommandStatement, kind: string, band?: { startsAt: number; endsAt: number },
  nextUpdateAt: number | null = null, correctsId: string | null = null, caption?: { text: string; language: string },
  bookedWindowId: string | null = null): CommandStatement {
  return scopedStatement(access, `INSERT INTO customer_updates
    (id, visit_id, actor_id, kind, band_start, band_end, next_update_at, corrects_id, caption, caption_language, booked_window_id, recorded_at)
    SELECT ${stampId}, ${visitId}, scope.account_id, ?, ?, ?, ?, ?, ?, ?, ?, ${at} FROM live_scope scope WHERE ${guard.sql}`,
  kind, band?.startsAt ?? null, band?.endsAt ?? null, nextUpdateAt, correctsId, caption?.text ?? null, caption?.language ?? null,
  bookedWindowId, ...guard.params ?? []);
}
function insertWork(access: SessionAccess, guard: CommandStatement, kind: string): CommandStatement {
  return scopedStatement(access, `INSERT INTO visit_activity_events (id, visit_id, assignment_id, actor_id, kind, at, customer_update_id)
    SELECT ${stampId}, v.id, ${leadAssignment("scope")}, scope.account_id, ?, ${at}, ${stampId}
    ${visitFrom} CROSS JOIN live_scope scope WHERE v.id = ${visitId} AND ${guard.sql}`, kind, ...guard.params ?? []);
}

type Work = RouteResponse<typeof startVisitWorkRoute.input> | RouteResponse<typeof finishVisitWorkRoute.input>;
export function changeWork(ctx: RequestScope, session: SessionAccess, { params: { id }, body }: Work, action: "start" | "finish") {
  const { expectedRevision, payload } = body;
  const access = visitAccess(session, ctx.now, id, payload.id);
  const finish = action === "finish";
  return fieldReceipt(ctx, access, {
    operationId: body.operationId, command: `field.${action}_work`, input: [id, body], resultRef: payload.id,
    authorize: finish ? authorizeForeman : authorizeWork,
    eligible: { sql: `EXISTS (SELECT 1 ${visitFrom} WHERE ${eligibleVisit} AND booked.id = ? AND ${missingActivity} AND ${finish
      ? `${workKind} IN ('work_started', 'work_paused')`
      : `coalesce(${workKind}, 'not_started') IN ('not_started', 'work_paused') AND NOT EXISTS (${blockedAssignments}) AND (${onSite})`})`,
    params: [expectedRevision, payload.bookedWindowId] },
    writes(guard) {
      const signals = visitSignals(access, guard, id, finish ? "both" : "shift");
      return { ...signals, statements: [
        insertCustomerStamp(access, guard, finish ? "finished" : "working"),
        insertWork(access, guard, finish ? "work_finished" : "work_started"),
        scopedStatement(access, `UPDATE visits SET revision = revision + 1${finish ? ", state = 'finished'" : ""}
          WHERE id = ${visitId} AND ${guard.sql}`, ...guard.params ?? []), ...signals.statements,
      ] };
    },
  }, { sql: `SELECT json_object('visitId', v.id, 'revision', v.revision, 'work', json(${workStampSql("e")}),
    'published', json(${customerStampSql("cu", "j.provider_name")})) ${visitFrom}
    JOIN visit_activity_events e ON e.visit_id = v.id AND e.id = ${stampId} JOIN customer_updates cu ON cu.id = e.customer_update_id
    WHERE v.id = ${visitId}` }, { sql: revisionSql, expected: expectedRevision });
}

type Update = RouteResponse<typeof publishVisitUpdateRoute.input>;
export function publishUpdate(ctx: RequestScope, session: SessionAccess, { params: { id }, body }: Update) {
  const { expectedRevision, payload } = body;
  const access = visitAccess(session, ctx.now, id, payload.id);
  const photo = payload.kind === "photo" ? payload : null;
  const pause = payload.kind === "paused";
  const shortage = payload.kind === "no_crew_available" ? payload : null;
  const correctsId = "correctsId" in payload ? payload.correctsId : null;
  const band = "band" in payload ? payload.band : undefined;
  const nextUpdateAt = pause ? payload.nextUpdateAt ?? null : null;
  const photoSource = photo?.progressEventId !== undefined
    ? `stage.caller = 'progress'
      AND EXISTS (SELECT 1 FROM shift_evidence link JOIN shifts sh ON sh.id = link.shift_id
      JOIN visit_activity_events e ON e.id = link.activity_event_id WHERE link.attachment_id = media.id AND e.id = ?
      AND e.visit_id = v.id AND sh.visit_id = v.id AND e.kind = 'progress_photo' AND e.at <= ${at})`
    : `stage.caller = 'update' AND stage.parent_scope_id = v.id AND stage.context_id = scope.context_id AND stage.expires_at > ${at}`;
  const allowed = photo ? `EXISTS (SELECT 1 FROM attachments media JOIN media_stages stage ON stage.id = media.stage_id
      WHERE media.id = ? AND ${readyPhotoSql("media")} AND stage.created_at <= ${at} AND (${photoSource}))`
    : pause ? `${workKind} = 'work_started' AND ${missingActivity}`
    : shortage ? `NOT (${onSite}) AND booked.id = ? AND ${currentNoCrewStamp("v.id", "booked")} IS NULL
      AND ${coverAllowsShortage("?", "v.id", "booked")}`
    : `${beforeOnSite} AND ${correctsId === null ? mayShareNewEstimate : travelCurrent("?")}`;
  return fieldReceipt(ctx, access, {
    operationId: body.operationId, command: "field.publish_update", input: [id, body], resultRef: payload.id,
    authorize: pause || photo || shortage ? authorizeForeman : authorizeWork,
    eligible: { sql: exists(`SELECT 1 ${visitFrom} WHERE ${eligibleVisit} AND (${allowed})
      ${band ? `AND ? > ${at}` : ""}${nextUpdateAt === null ? "" : ` AND ? > ${at}`}`),
    params: [expectedRevision, ...(photo ? [photo.attachmentId, ...(photo.progressEventId ? [photo.progressEventId] : [])] : []),
      ...(shortage ? [shortage.bookedWindowId, shortage.gapId] : []),
      ...(correctsId === null ? [] : [correctsId]), ...(band ? [band.endsAt] : []), ...(nextUpdateAt === null ? [] : [nextUpdateAt])] },
    ...(photo ? { ineligible: { code: "VALIDATION_FAILED" } as const } : {}),
    writes(guard) {
      const signals = visitSignals(access, guard, id, pause ? "shift" : null);
      return { ...signals, statements: [
        insertCustomerStamp(access, guard, payload.kind, band, nextUpdateAt, correctsId, photo?.caption, shortage?.bookedWindowId),
        ...(pause ? [insertWork(access, guard, "work_paused")] : []),
        ...(photo ? [scopedStatement(access, `INSERT INTO update_attachments (update_id, attachment_id)
          SELECT ${stampId}, ? WHERE ${guard.sql}`, photo.attachmentId, ...guard.params ?? [])] : []),
        scopedStatement(access, `UPDATE visits SET revision = revision + 1 WHERE id = ${visitId} AND ${guard.sql}`, ...guard.params ?? []),
        ...signals.statements,
      ] };
    },
  }, { sql: `SELECT json_object('visitId', v.id, 'revision', v.revision, 'update', json(${customerStampSql("cu", "j.provider_name")}),
    'customerPreview', json(${customerSummary})) ${visitFrom}
    JOIN customer_updates cu ON cu.visit_id = v.id AND cu.id = ${stampId} WHERE v.id = ${visitId}` },
  { sql: revisionSql, expected: expectedRevision });
}
