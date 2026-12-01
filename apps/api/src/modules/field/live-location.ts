import type { LiveTopicSignal } from "../../realtime/topics";
import type { RequestScope } from "../../db/scope";
import { accessClock, at, displayName, scopedStatement } from "../access/policy";
import type { SessionAccess } from "../auth/session";
import { currentMembership } from "../jobs/projections";
import { placeCapability } from "../places/policy";
import { confirmedWindow, customer, foreman } from "../schedule/policy";
import { effectiveAttendance, fieldJobs, jsonRows, visitAssignments } from "./safety";

/** Ephemeral live location expires automatically after 15 minutes without a fresh ping. */
export const liveLocationTtlMs = 15 * 60_000;

const visitFrom = `FROM visits v JOIN (${fieldJobs}) j ON j.id = v.job_id ${confirmedWindow("v")}`;
const activeVisit = "booked.id IS NOT NULL AND v.state = 'booked' AND j.state <> 'cancelled' AND j.place_state <> 'restricted'";
const liveCustomer = (scope: string) => `(${customer(scope)} AND (j.owner_id = ${scope}.account_id
  OR ${placeCapability("j.place_id", `${scope}.account_id`, "view")}))`;
const confirmedWorker = (scope: string) => `(SELECT coalesce(max(slot.is_lead), -1) ${visitAssignments}
  WHERE sh.visit_id = v.id AND member.business_id = j.business_id AND a.confirmed_at <= ${at}
    AND a.state = 'confirmed' AND sh.state IN ('planned', 'active') AND member.state = 'active' AND worker.state = 'active'
    AND ${scope}.role = 'worker' AND ${scope}.business_id = j.business_id
    AND member.id = ${currentMembership(scope, at)} AND worker.id = ${scope}.account_id
    AND NOT EXISTS (SELECT 1 FROM attendance_events arrival WHERE arrival.assignment_id = a.id AND arrival.kind = 'arrival'
      AND arrival.actual_at <= ${at} AND ${effectiveAttendance("arrival")}))`;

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

/**
 * Customer arrival map projection (strictly allowlisted):
 * - At most ONE crew marker (foreman represents the crew, falling back to confirmed lead if foreman is not sharing).
 * - Never exposes individual non-lead workers.
 * - Includes the viewing customer's own pin if opted in (2-way arrival).
 */
export function customerArrivalMapSql(beforeOnSiteSql: string): string {
  const crewLeadRow = `SELECT json_object(
    'id', 'crew:' || v.id,
    'role', 'crew',
    'label', j.provider_name,
    'initials', ${initialsExpr("coalesce(j.foreman_name, j.provider_name)")},
    'latitude', loc.latitude,
    'longitude', loc.longitude,
    'heading', loc.heading,
    'accuracyMeters', loc.accuracy_meters,
    'updatedAt', loc.updated_at,
    'expiresAt', loc.expires_at,
    'isViewer', json('false')
  ) AS value
  FROM visit_live_locations loc
  WHERE loc.visit_id = v.id AND loc.expires_at > ${at}
    AND (${beforeOnSiteSql})
    AND ((loc.role = 'foreman') OR (loc.role = 'worker' AND loc.is_crew_lead = 1))
  ORDER BY CASE WHEN loc.role = 'foreman' THEN 0 ELSE 1 END, loc.updated_at DESC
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
  ) AS value
  FROM visit_live_locations loc
  JOIN accounts a ON a.id = loc.account_id
  WHERE loc.visit_id = v.id AND loc.expires_at > ${at}
    AND loc.role = 'customer' AND loc.account_id = scope.account_id
  LIMIT 1`;

  const travelers = jsonRows(`SELECT value FROM (${crewLeadRow}) UNION ALL SELECT value FROM (${viewerCustomerRow})`);
  const viewerSharing = `json(CASE WHEN EXISTS (
    SELECT 1 FROM visit_live_locations loc
    WHERE loc.visit_id = v.id AND loc.account_id = scope.account_id AND loc.expires_at > ${at}
  ) THEN 'true' ELSE 'false' END)`;

  const hasVisibleTraveler = `EXISTS (
    SELECT 1 FROM visit_live_locations loc
    WHERE loc.visit_id = v.id AND loc.expires_at > ${at}
      AND (
        ((${beforeOnSiteSql}) AND (loc.role = 'foreman' OR (loc.role = 'worker' AND loc.is_crew_lead = 1)))
        OR (loc.role = 'customer' AND loc.account_id = scope.account_id)
      )
  )`;

  return `CASE WHEN ${hasDestination} AND v.state = 'booked' AND ${hasVisibleTraveler} THEN json_object(
    'destination', json(${destinationJson}),
    'travelers', json(${travelers}),
    'viewerSharing', ${viewerSharing}
  ) END`;
}

/**
 * Foreman arrival map projection:
 * - Shows every opted-in crew member individually (foreman + assigned workers)
 * - Shows any opted-in customer heading to meet the crew on site (2-way arrival)
 */
export function foremanArrivalMapSql(scope = "scope"): string {
  const travelers = jsonRows(`SELECT json_object(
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
  ) AS value
  FROM visit_live_locations loc
  JOIN accounts a ON a.id = loc.account_id
  WHERE loc.visit_id = v.id AND loc.expires_at > ${at}
  ORDER BY CASE loc.role WHEN 'customer' THEN 0 WHEN 'foreman' THEN 1 ELSE 2 END, loc.is_crew_lead DESC, loc.updated_at DESC`);

  const viewerSharing = `json(CASE WHEN EXISTS (
    SELECT 1 FROM visit_live_locations loc
    WHERE loc.visit_id = v.id AND loc.account_id = ${scope}.account_id AND loc.expires_at > ${at}
  ) THEN 'true' ELSE 'false' END)`;

  const hasAnyTraveler = `EXISTS (
    SELECT 1 FROM visit_live_locations loc
    WHERE loc.visit_id = v.id AND loc.expires_at > ${at}
  )`;

  return `CASE WHEN ${hasDestination} AND v.state = 'booked' AND ${hasAnyTraveler} THEN json_object(
    'destination', json(${destinationJson}),
    'travelers', json(${travelers}),
    'viewerSharing', ${viewerSharing}
  ) END`;
}

export interface LocationWriteResult {
  status: "ok" | "unauthenticated" | "not_found";
  expiresAt?: number;
  topics?: LiveTopicSignal[];
}

export async function shareVisitLocation(
  ctx: RequestScope,
  session: SessionAccess,
  visitId: string,
  input: { latitude: number; longitude: number; heading?: number | null; accuracyMeters?: number | null },
): Promise<LocationWriteResult> {
  const access = accessClock(session, ctx.now);
  const expiresAt = ctx.now + liveLocationTtlMs;
  const resolveSql = scopedStatement(
    access,
    `, visit_target(id) AS (VALUES (?))
    SELECT
      (SELECT EXISTS (SELECT 1 FROM acting_session)) AS signed_in,
      candidate.job_id,
      candidate.account_id,
      candidate.share_role,
      candidate.is_crew_lead
    FROM (SELECT 1) _
    LEFT JOIN (
      SELECT
        j.id AS job_id,
        scope.account_id,
        CASE
          WHEN ${foreman("scope")} THEN 'foreman'
          WHEN ${liveCustomer("scope")} THEN 'customer'
          WHEN (${confirmedWorker("scope")}) >= 0 THEN 'worker'
        END AS share_role,
        CASE
          WHEN ${foreman("scope")} THEN 1
          WHEN ${liveCustomer("scope")} THEN 0
          WHEN (${confirmedWorker("scope")}) = 1 THEN 1
          ELSE 0
        END AS is_crew_lead
      ${visitFrom}
      CROSS JOIN live_scope scope
      CROSS JOIN visit_target target
      WHERE v.id = target.id AND ${activeVisit}
        AND (${foreman("scope")} OR ${liveCustomer("scope")} OR (${confirmedWorker("scope")}) >= 0)
      LIMIT 1
    ) candidate ON 1 = 1`,
    visitId,
  );

  const row = await ctx.binding
    .prepare(resolveSql.sql)
    .bind(...resolveSql.params ?? [])
    .first<{
      signed_in: number;
      job_id: string | null;
      account_id: string | null;
      share_role: "foreman" | "worker" | "customer" | null;
      is_crew_lead: number | null;
    }>();

  if (!row || !row.signed_in) return { status: "unauthenticated" };
  if (!row.job_id || !row.account_id || !row.share_role) return { status: "not_found" };

  const isCrewLead = row.is_crew_lead === 1 ? 1 : 0;
  await ctx.binding
    .prepare(
      `INSERT INTO visit_live_locations (
        visit_id, account_id, role, is_crew_lead, latitude, longitude, heading, accuracy_meters, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (visit_id, account_id) DO UPDATE SET
        role = excluded.role,
        is_crew_lead = excluded.is_crew_lead,
        latitude = excluded.latitude,
        longitude = excluded.longitude,
        heading = excluded.heading,
        accuracy_meters = excluded.accuracy_meters,
        updated_at = excluded.updated_at,
        expires_at = excluded.expires_at`,
    )
    .bind(
      visitId,
      row.account_id,
      row.share_role,
      isCrewLead,
      input.latitude,
      input.longitude,
      input.heading ?? null,
      input.accuracyMeters ?? null,
      ctx.now,
      expiresAt,
    )
    .run();

  const topics: LiveTopicSignal[] = [{ kind: "provider-job", opaqueId: row.job_id }];
  // Only wake customer live visit sockets when customer-visible beacons change (foreman, lead, or customer).
  if (row.share_role === "foreman" || row.share_role === "customer" || isCrewLead === 1) {
    topics.push({ kind: "customer-visit", opaqueId: visitId });
  }
  return { status: "ok", expiresAt, topics };
}

export async function stopVisitLocation(
  ctx: RequestScope,
  session: SessionAccess,
  visitId: string,
): Promise<LocationWriteResult> {
  const access = accessClock(session, ctx.now);
  const resolveSql = scopedStatement(
    access,
    `, visit_target(id) AS (VALUES (?))
    SELECT
      (SELECT EXISTS (SELECT 1 FROM acting_session)) AS signed_in,
      (SELECT scope.account_id FROM live_scope scope LIMIT 1) AS account_id,
      (SELECT j.id ${visitFrom} CROSS JOIN visit_target target WHERE v.id = target.id LIMIT 1) AS job_id,
      (SELECT loc.role FROM visit_live_locations loc CROSS JOIN live_scope scope
        WHERE loc.visit_id = ? AND loc.account_id = scope.account_id LIMIT 1) AS existing_role,
      (SELECT loc.is_crew_lead FROM visit_live_locations loc CROSS JOIN live_scope scope
        WHERE loc.visit_id = ? AND loc.account_id = scope.account_id LIMIT 1) AS existing_lead`,
    visitId,
    visitId,
    visitId,
  );

  const row = await ctx.binding
    .prepare(resolveSql.sql)
    .bind(...resolveSql.params ?? [])
    .first<{
      signed_in: number;
      account_id: string | null;
      job_id: string | null;
      existing_role: string | null;
      existing_lead: number | null;
    }>();

  if (!row || !row.signed_in || !row.account_id) return { status: "unauthenticated" };

  await ctx.binding
    .prepare("DELETE FROM visit_live_locations WHERE visit_id = ? AND account_id = ?")
    .bind(visitId, row.account_id)
    .run();

  const topics: LiveTopicSignal[] = [];
  if (row.job_id && row.existing_role) {
    topics.push({ kind: "provider-job", opaqueId: row.job_id });
    if (row.existing_role === "foreman" || row.existing_role === "customer" || row.existing_lead === 1) {
      topics.push({ kind: "customer-visit", opaqueId: visitId });
    }
  }
  return { status: "ok", topics };
}
