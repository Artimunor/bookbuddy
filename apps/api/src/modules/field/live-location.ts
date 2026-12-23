import { liveTopicName } from "@plannearby/api-contract";
import type { LivePositionDelivery } from "../../realtime/live-topic";
import type { LiveTopicSignal } from "../../realtime/topics";
import type { CommandStatement } from "../../db/commit";
import type { RequestScope } from "../../db/scope";
import { exists, scalar } from "../../db/subquery";
import { accessClock, at, displayName, scopedStatement } from "../access/policy";
import { liveContextAt } from "../auth/session";
import type { SessionAccess } from "../auth/session";
import { currentMembership } from "../jobs/projections";
import { placeCapability } from "../places/policy";
import { confirmedWindow, customer, foreman } from "../schedule/policy";
import { fieldJobs, visitAssignments } from "./safety";

/** Ephemeral live location expires automatically after 15 minutes without a fresh ping. */
export const liveLocationTtlMs = 15 * 60_000;
/** A crew member whose phone went quiet for this long gives the customer's marker up to one who still reports. */
const crewPointFreshMs = 5 * 60_000;

const visitFrom = `FROM visits v JOIN (${fieldJobs}) j ON j.id = v.job_id ${confirmedWindow("v")}`;
const activeVisit = "booked.id IS NOT NULL AND v.state = 'booked' AND j.state <> 'cancelled' AND j.place_state <> 'restricted'";
const liveCustomer = (scope: string) => `(${customer(scope)} AND (j.owner_id = ${scope}.account_id
  OR ${placeCapability("j.place_id", `${scope}.account_id`, "view")}))`;
// The check-in and the departure are compared with each other, never with the request clock: a point that waited while
// the worker checked in would carry an older clock and bring the deleted row back. A check-in still under review ends
// the trip as well, until the worker sets off again.
const travellingWorker = (scope: string) => scalar(`SELECT max(slot.is_lead) ${visitAssignments}
  WHERE sh.visit_id = v.id AND member.business_id = j.business_id AND a.confirmed_at <= ${at}
    AND a.state = 'confirmed' AND sh.state IN ('planned', 'active') AND member.state = 'active' AND worker.state = 'active'
    AND ${scope}.role = 'worker' AND ${scope}.business_id = j.business_id
    AND member.id = ${currentMembership(scope, at)} AND worker.id = ${scope}.account_id
    AND ${exists(`SELECT 1 FROM visit_activity_events departed WHERE departed.assignment_id = a.id AND departed.kind = 'setting_off'
      AND NOT EXISTS (SELECT 1 FROM attendance_events arrival WHERE arrival.assignment_id = a.id AND arrival.kind = 'arrival'
        AND (arrival.review_state = 'accepted' OR arrival.received_at >= departed.at))`)}`);

// The customer follows one crew marker until anyone checks in. Like the write above, this ignores the clock.
const crewUnderway = (visit: string) => `(NOT EXISTS (SELECT 1 FROM customer_updates cu WHERE cu.visit_id = ${visit}
    AND cu.kind IN ('on_site', 'working', 'finished'))
  AND NOT EXISTS (SELECT 1 ${visitAssignments} JOIN attendance_events arrival ON arrival.assignment_id = a.id
    WHERE sh.visit_id = ${visit} AND arrival.kind = 'arrival' AND arrival.review_state = 'accepted'))`;
/** 1 for a lead or foreman, 0 for anyone else who may share on this visit now, NULL for everybody else. */
const sharesAsLead = (scope: string) => `CASE WHEN ${foreman(scope)} THEN 1 WHEN ${liveCustomer(scope)} THEN 0
  ELSE ${travellingWorker(scope)} END`;
const contexts = (where: string) => `SELECT c.id AS context_id, c.account_id, c.role, c.business_id FROM account_contexts c
  JOIN accounts person ON person.id = c.account_id AND person.state = 'active' WHERE ${where} AND ${liveContextAt(at)}`;
// A point is shown only while its account could still write it: a dropout or a removed role ends the trip without the
// phone, which may stay in a pocket, ever hearing of it.
const visiblePoints = `SELECT loc.* FROM visit_live_locations loc WHERE loc.visit_id = v.id AND loc.expires_at > ${at} AND ${activeVisit}
  AND EXISTS (SELECT 1 FROM (SELECT ${sharesAsLead("sharer")} AS shares
    FROM (${contexts("c.account_id = loc.account_id AND c.role = loc.role")}) sharer) WHERE shares IS NOT NULL)`;
// Both the map and each sent position pick the customer's marker by this order, so they always name the same person.
const crewOrder = (point: string) => `${point}.updated_at <= ${at} - ${crewPointFreshMs}, ${point}.role <> 'foreman', ${point}.is_crew_lead = 0,
  coalesce((SELECT min(departed.at) FROM visit_activity_events departed WHERE departed.visit_id = ${point}.visit_id
    AND departed.actor_id = ${point}.account_id AND departed.kind = 'setting_off'), 0), ${point}.account_id`;
// Expects the visit, job and confirmed-window aliases (v, j, booked), like the points it compares with.
const isCustomerMarker = (point: string) => `(${point}.role <> 'customer' AND ${crewUnderway("v.id")}
  AND NOT EXISTS (SELECT 1 FROM (${visiblePoints}) ahead WHERE ahead.role <> 'customer' AND ahead.account_id <> ${point}.account_id
    AND (${crewOrder("ahead")}) < (${crewOrder(point)})))`;

const initialsExpr = (nameSql: string) => `upper(
  substr(trim(${nameSql}), 1, 1) ||
  CASE WHEN instr(trim(${nameSql}), ' ') > 0
    THEN substr(trim(substr(trim(${nameSql}), instr(trim(${nameSql}), ' ') + 1)), 1, 1)
    ELSE '' END
)`;

const destinationJson = `json_object(
  'latitude', json_extract(j.place_pin, '$.latitude'),
  'longitude', json_extract(j.place_pin, '$.longitude'),
  'label', coalesce(nullif(trim(j.alias), ''), j.reference)
)`;

const hasDestination = `json_type(j.place_pin, '$.latitude') IN ('integer', 'real')
  AND json_type(j.place_pin, '$.longitude') IN ('integer', 'real')`;

// `travelers` selects value and is_viewer from `points`. Eligibility is the costly part, so it is decided once for all
// parts of a map; reading it only from FROM clauses keeps it out of the caller's expression depth.
const arrivalMap = (travelers: string) => scalar(`WITH points AS MATERIALIZED (${visiblePoints})
  SELECT CASE WHEN shown.total > 0 AND ${hasDestination} THEN json_object(
    'destination', json(${destinationJson}),
    'travelers', json(shown.travelers),
    'viewerSharing', json(CASE WHEN shown.viewer_shares THEN 'true' ELSE 'false' END)
  ) END FROM (SELECT count(*) AS total, json_group_array(json(value)) AS travelers, max(is_viewer) AS viewer_shares
    FROM (${travelers})) shown`);

/**
 * Customer arrival map projection (strictly allowlisted):
 * - At most ONE crew marker, under the company's name and initials, whoever carries it.
 * - Never the name or account of the crew member behind it.
 * - Includes the viewing customer's own pin if opted in (2-way arrival).
 */
export function customerArrivalMapSql(): string {
  const crewRow = `SELECT json_object(
    'id', 'crew:' || v.id,
    'role', 'crew',
    'label', j.provider_name,
    'initials', ${initialsExpr("j.provider_name")},
    'latitude', loc.latitude,
    'longitude', loc.longitude,
    'heading', loc.heading,
    'accuracyMeters', loc.accuracy_meters,
    'updatedAt', loc.updated_at,
    'expiresAt', loc.expires_at,
    'isViewer', json('false')
  ) AS value, 0 AS is_viewer
  FROM points loc WHERE loc.role <> 'customer' AND ${crewUnderway("v.id")}
  ORDER BY ${crewOrder("loc")}
  LIMIT 1`;

  const viewerCustomerRow = `SELECT json_object(
    'id', 'customer:' || loc.account_id,
    'role', 'customer',
    'label', ${displayName("a")},
    'initials', ${initialsExpr(displayName("a"))},
    'latitude', loc.latitude,
    'longitude', loc.longitude,
    'heading', loc.heading,
    'accuracyMeters', loc.accuracy_meters,
    'updatedAt', loc.updated_at,
    'expiresAt', loc.expires_at,
    'isViewer', json('true')
  ) AS value, 1 AS is_viewer
  FROM points loc JOIN accounts a ON a.id = loc.account_id
  WHERE loc.role = 'customer' AND loc.account_id = scope.account_id`;

  return arrivalMap(`SELECT * FROM (${crewRow}) UNION ALL ${viewerCustomerRow}`);
}

/**
 * Foreman arrival map projection:
 * - Shows every opted-in crew member individually (foreman + assigned workers)
 * - Shows any opted-in customer heading to meet the crew on site (2-way arrival)
 */
export function foremanArrivalMapSql(scope = "scope"): string {
  return arrivalMap(`SELECT json_object(
    'id', loc.role || ':' || loc.account_id,
    'role', CASE WHEN loc.role = 'foreman' OR loc.is_crew_lead = 1 THEN 'crew' WHEN loc.role = 'customer' THEN 'customer' ELSE 'worker' END,
    'label', ${displayName("a")},
    'initials', ${initialsExpr(displayName("a"))},
    'latitude', loc.latitude,
    'longitude', loc.longitude,
    'heading', loc.heading,
    'accuracyMeters', loc.accuracy_meters,
    'updatedAt', loc.updated_at,
    'expiresAt', loc.expires_at,
    'isViewer', json(CASE WHEN loc.account_id = ${scope}.account_id THEN 'true' ELSE 'false' END)
  ) AS value, loc.account_id = ${scope}.account_id AS is_viewer
  FROM points loc JOIN accounts a ON a.id = loc.account_id
  ORDER BY CASE loc.role WHEN 'customer' THEN 0 WHEN 'foreman' THEN 1 ELSE 2 END, loc.is_crew_lead DESC, loc.updated_at DESC`);
}

// Only a write that changed no row has to ask whether the session itself has ended.
async function isSignedIn(ctx: RequestScope, session: SessionAccess): Promise<boolean> {
  const { sql, params } = scopedStatement(session, "SELECT 1 FROM acting_session");
  return await ctx.binding.prepare(sql).bind(...params ?? []).first() !== null;
}

const point = "visit_live_locations";
const viewers = (contextIds: string, mayReadMap: string) => `(SELECT json_group_array(viewer.context_id)
  FROM (${contexts(`c.id IN (${contextIds})`)}) viewer WHERE ${mayReadMap})`;
const foremanViewers = viewers(`SELECT held.id FROM membership_roles accountable JOIN account_contexts held ON held.role_grant_id = accountable.id
    WHERE accountable.membership_id = j.accountable_foreman_membership_id AND accountable.role = 'foreman'
  UNION ALL SELECT backup.context_id FROM job_grants backup WHERE backup.job_id = j.id AND backup.capability = 'backup'`, foreman("viewer"));
const customerViewers = viewers(`SELECT held.id FROM place_people pp JOIN account_contexts held ON held.account_id = pp.account_id AND held.role = 'customer'
  WHERE pp.place_id = j.place_id AND (${point}.role <> 'customer' OR pp.account_id = ${point}.account_id)`, liveCustomer("viewer"));
// A socket's own lease can outlive its owner's access by minutes, so each point names who may read it right now.
// A place without a pin has no map to update.
const positionAudience = `(SELECT json_object('jobId', j.id, 'foremen', json(${foremanViewers}),
    'customers', json(CASE WHEN ${point}.role = 'customer' OR ${isCustomerMarker(point)} THEN ${customerViewers} END))
  ${visitFrom} WHERE v.id = ${point}.visit_id AND ${hasDestination})`;

interface RemovedPoint { visit_id: string; job_id: string; customer_saw: number }
const removePoints = (access: SessionAccess, where: string, ...params: unknown[]) => scopedStatement(access, `DELETE FROM visit_live_locations
  WHERE ${where} RETURNING visit_id, (SELECT job_id FROM visits WHERE id = ${point}.visit_id) AS job_id,
    ${point}.role = 'customer' OR EXISTS (SELECT 1 ${visitFrom} WHERE v.id = ${point}.visit_id AND ${isCustomerMarker(point)}) AS customer_saw`, ...params);
export const removalTopics = (rows: readonly unknown[] = []): LiveTopicSignal[] => (rows as RemovedPoint[]).flatMap((row) => [
  { kind: "provider-job", opaqueId: row.job_id },
  ...(row.customer_saw ? [{ kind: "customer-visit", opaqueId: row.visit_id } as const] : []),
]);

// A point does not record which session sent it. While another session is signed in, that one may be the sharer, so
// only the account's last sign-out takes its points along. Run it before the session is revoked.
export function removeSignedOutPoints(access: SessionAccess, endingSessionId: CommandStatement): CommandStatement {
  return removePoints({ sql: `${access.sql}, ending AS MATERIALIZED (SELECT id, account_id FROM sessions WHERE id = (${endingSessionId.sql}))`,
    params: [...access.params, ...endingSessionId.params ?? []] }, `account_id = (SELECT account_id FROM ending)
      AND NOT EXISTS (SELECT 1 FROM sessions other JOIN ending ON other.account_id = ending.account_id AND other.id <> ending.id
        WHERE other.revoked_at IS NULL AND other.expires_at > ${at})`);
}

// Topic rows for a command that ends somebody's right to share. A map without their point has nothing to update.
export const sharedMapTopics = (points: string) => `SELECT topic.value AS kind,
    CASE topic.value WHEN 'customer-visit' THEN v.id ELSE v.job_id END AS opaque_id, NULL AS revoked_scope_id
  FROM visit_live_locations loc JOIN visits v ON v.id = loc.visit_id CROSS JOIN json_each('["customer-visit","provider-job"]') topic
  WHERE loc.expires_at > ${at} AND (${points})`;

export async function shareVisitLocation(
  ctx: RequestScope,
  session: SessionAccess,
  visitId: string,
  input: { latitude: number; longitude: number; heading?: number | null; accuracyMeters?: number | null },
): Promise<{ status: "unauthenticated" | "not_found" } | { status: "ok"; expiresAt: number; deliveries: LivePositionDelivery[] }> {
  const expiresAt = ctx.now + liveLocationTtlMs;
  const heading = input.heading ?? null, accuracyMeters = input.accuracyMeters ?? null;
  // One statement, so that no check-in, visit end or lost access can fall between the check and the write.
  const { sql, params } = scopedStatement(accessClock(session, ctx.now), `, sharer AS MATERIALIZED (
      SELECT v.id AS visit_id, scope.account_id, scope.role,
        ${sharesAsLead("scope")} AS is_crew_lead
      ${visitFrom} CROSS JOIN live_scope scope WHERE v.id = ? AND ${activeVisit}
    )
    INSERT INTO visit_live_locations (
      visit_id, account_id, role, is_crew_lead, latitude, longitude, heading, accuracy_meters, updated_at, expires_at
    ) SELECT visit_id, account_id, role, is_crew_lead, ?, ?, ?, ?, ${at}, ? FROM sharer WHERE is_crew_lead IS NOT NULL
    ON CONFLICT (visit_id, account_id) DO UPDATE SET
      role = excluded.role,
      is_crew_lead = excluded.is_crew_lead,
      latitude = excluded.latitude,
      longitude = excluded.longitude,
      heading = excluded.heading,
      accuracy_meters = excluded.accuracy_meters,
      updated_at = excluded.updated_at,
      expires_at = excluded.expires_at
    RETURNING role, account_id, ${positionAudience} AS audience`,
  visitId, input.latitude, input.longitude, heading, accuracyMeters, expiresAt);
  const row = await ctx.binding.prepare(sql).bind(...params ?? [])
    .first<{ role: "foreman" | "worker" | "customer"; account_id: string; audience: string | null }>();
  if (!row) return { status: await isSignedIn(ctx, session) ? "not_found" : "unauthenticated" };

  const deliveries: LivePositionDelivery[] = [];
  if (row.audience !== null) {
    const { jobId, foremen, customers } = JSON.parse(row.audience) as { jobId: string; foremen: string[]; customers: string[] | null };
    const ownMarker = `${row.role}:${row.account_id}`;
    const frame = { kind: "position" as const, visitId, latitude: input.latitude, longitude: input.longitude, heading, accuracyMeters,
      updatedAt: ctx.now, expiresAt };
    deliveries.push({ topicName: liveTopicName({ kind: "provider-job", opaqueId: jobId }), scopeIds: foremen,
      frame: { ...frame, travelerId: ownMarker } });
    if (customers) deliveries.push({ topicName: liveTopicName({ kind: "customer-visit", opaqueId: visitId }), scopeIds: customers,
      frame: { ...frame, travelerId: row.role === "customer" ? ownMarker : `crew:${visitId}` } });
  }
  return { status: "ok", expiresAt, deliveries };
}

export async function stopVisitLocation(
  ctx: RequestScope,
  session: SessionAccess,
  visitId: string,
): Promise<{ status: "unauthenticated" } | { status: "ok"; topics: LiveTopicSignal[] }> {
  // Withdrawing one's own point needs only a live session, never a role that may have been revoked meanwhile.
  const { sql, params } = removePoints(accessClock(session, ctx.now), "visit_id = ? AND account_id = (SELECT account_id FROM acting_session)", visitId);
  const row = await ctx.binding.prepare(sql).bind(...params ?? []).first<RemovedPoint>();
  if (!row) return await isSignedIn(ctx, session) ? { status: "ok", topics: [] } : { status: "unauthenticated" };
  return { status: "ok", topics: removalTopics([row]) };
}
