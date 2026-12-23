import type {
  AttendanceLocationInput, listAttendanceLocationsRoute, removeAttendanceLocationRoute, RouteResponse, shareAttendanceLocationRoute,
} from "@plannearby/api-contract";
import { EARTH_RADIUS_METERS, savesAttendanceLocation } from "@plannearby/domain";
import type { CommandStatement } from "../../db/commit";
import { planOperation } from "../../db/operations";
import { scopedStatement } from "../access/policy";
import type { SessionAccess } from "../auth/session";
import { syncOperation } from "../sync/registry";
import { planAttendance, withTopics, withValue } from "./attendance";
import { fieldJobs, fieldPosition, jsonRows, pageSize, pageSql, visitAssignments } from "./safety";

type Clock = { now: number };
type ListInput = RouteResponse<typeof listAttendanceLocationsRoute.input>;
type CommandInput = RouteResponse<typeof shareAttendanceLocationRoute.input> | RouteResponse<typeof removeAttendanceLocationRoute.input>;

const eventJobs = `${visitAssignments} JOIN visits v ON v.id = sh.visit_id JOIN (${fieldJobs}) j ON j.id = v.job_id
  JOIN attendance_events e ON e.assignment_id = a.id`;
const pinLatitude = "json_extract(j.place_pin, '$.latitude')";
const pinLongitude = "json_extract(j.place_pin, '$.longitude')";
// haversineMeters in SQL: the pin is only known inside the batch that records the attendance.
const metersFromPin = `2 * ${EARTH_RADIUS_METERS} * asin(min(1, sqrt(pow(sin(radians(fix.latitude - ${pinLatitude}) / 2), 2)
  + cos(radians(fix.latitude)) * cos(radians(${pinLatitude})) * pow(sin(radians(fix.longitude - ${pinLongitude}) / 2), 2))))`;

// Shares its batch with the attendance, so anything the table would refuse has to select no row instead of failing.
function saveLocation(eventId: string, location: AttendanceLocationInput, guard: CommandStatement): CommandStatement {
  return { sql: `INSERT INTO attendance_locations (event_id, account_id, latitude, longitude, accuracy_meters, fixed_at, distance_meters)
    SELECT e.id, e.actor_id, fix.latitude, fix.longitude, fix.accuracy_meters, fix.fixed_at, round(${metersFromPin})
    ${eventJobs} CROSS JOIN (SELECT ? AS latitude, ? AS longitude, ? AS accuracy_meters, ? AS fixed_at) fix
    WHERE e.id = ? AND j.place_pin IS NOT NULL AND ${guard.sql}`,
  params: [location.latitude, location.longitude, location.accuracyMeters, location.fixedAt, eventId, ...guard.params ?? []] };
}

export const attendanceSyncOperation = syncOperation("attendance", async ({ access, now }, { operationId, payload }) => {
  // The location stays out of the operation's input: the stored hash of that input would outlive a removed point.
  const { assignmentId, location, ...capture } = payload;
  const { plan } = await planAttendance({ now }, access, assignmentId, operationId, { ...capture, source: "self" },
    location && savesAttendanceLocation(location, capture.capturedAt) ? (guard) => saveLocation(capture.id, location, guard) : undefined);
  return plan;
});

// One exact distance, or two of them from a pin that moved, could help to work out where the worker was. Ten metres near
// the site and a hundred from a kilometre on still tell whether they were there. The column holds whole metres, so `/` drops the rest.
const sharedDistance = (l: string) => `CASE WHEN ${l}.distance_meters < 1000 THEN (${l}.distance_meters + 5) / 10 * 10
  ELSE (${l}.distance_meters + 50) / 100 * 100 END`;

/** Merges into a site-log entry. An absent key looks the same whatever the reason. */
export const sharedLocationPatch = (l: string) => `CASE WHEN ${l}.shared_at IS NOT NULL THEN json_object('sharedLocation', json_object(
  'distanceMeters', ${sharedDistance(l)}, 'accuracyMeters', ${l}.accuracy_meters, 'fixedAt', ${l}.fixed_at, 'sharedAt', ${l}.shared_at)) ELSE '{}' END`;

const savedLocation = `json_object('id', e.id, 'kind', e.kind, 'actualAt', e.actual_at, 'jobReference', j.reference, 'siteZone', j.site_zone,
  'point', json(CASE WHEN l.latitude IS NOT NULL THEN json_object('latitude', l.latitude, 'longitude', l.longitude) END),
  'distanceMeters', l.distance_meters, 'sharedDistanceMeters', ${sharedDistance("l")}, 'accuracyMeters', l.accuracy_meters,
  'fixedAt', l.fixed_at, 'sharedAt', l.shared_at)`;
// The account alone decides, so a worker keeps this after leaving the business.
const own = "account_id = (SELECT account_id FROM acting_session)";
const savedLocationOf = `(SELECT ${savedLocation} ${eventJobs} JOIN attendance_locations l ON l.event_id = e.id WHERE e.id = ? AND l.${own})`;

export function listAttendanceLocations(session: SessionAccess, _now: number, { query }: ListInput): CommandStatement | null {
  const position = fieldPosition(query?.cursor);
  return position && scopedStatement(session, `, mark(at, id) AS (VALUES (?, ?)), location_page AS MATERIALIZED (
      SELECT l.*, l.fixed_at AS at, l.event_id AS id FROM attendance_locations l CROSS JOIN mark
      WHERE l.${own} AND (mark.at IS NULL OR (l.fixed_at, l.event_id) < (mark.at, mark.id))
      ORDER BY l.fixed_at DESC, l.event_id DESC LIMIT ${pageSize + 1})
    SELECT json_object('locations', json(${jsonRows(`SELECT ${savedLocation} AS value ${eventJobs} JOIN location_page l ON l.id = e.id
      ORDER BY l.at DESC, l.id DESC LIMIT ${pageSize}`)}), 'page', ${pageSql("location_page")}) AS value FROM acting_session`,
  position.at, position.id);
}

// Checks the event, not the saved row: a removal that is sent again must still be answered after the row is gone.
const ownEvent = "EXISTS (SELECT 1 FROM attendance_events e WHERE e.id = ? AND e.source = 'self' AND e.actor_id = scope.account_id)";

export async function shareAttendanceLocation(ctx: Clock, session: SessionAccess, { params: { id }, body }: CommandInput) {
  const saved = (shared: string): CommandStatement => ({
    sql: `EXISTS (SELECT 1 FROM attendance_locations WHERE event_id = ? AND ${own} AND shared_at IS ${shared})`, params: [id],
  });
  const plan = await planOperation(ctx, {
    access: session, operationId: body.operationId, command: "attendance_location_share", input: { id }, resultRef: id,
    authorize: { sql: ownEvent, params: [id] }, eligible: saved("NULL"), unchanged: saved("NOT NULL"), ineligible: { code: "NOT_FOUND" },
    writes: (guard) => ({ statements: [{ sql: `UPDATE attendance_locations SET shared_at = ? WHERE event_id = ? AND ${guard.sql}
      RETURNING (SELECT v.job_id ${visitAssignments} JOIN visits v ON v.id = sh.visit_id JOIN attendance_events e ON e.assignment_id = a.id
        WHERE e.id = attendance_locations.event_id) AS job_id`, params: [ctx.now, id, ...guard.params ?? []] }] }),
  });
  return withValue(withTopics(plan, null), scopedStatement(session, `SELECT ${savedLocationOf} AS value`, id));
}

export async function removeAttendanceLocation(ctx: Clock, session: SessionAccess, { params: { id }, body }: CommandInput) {
  const plan = await planOperation(ctx, {
    access: session, operationId: body.operationId, command: "attendance_location_remove", input: { id }, resultRef: id,
    // Without a point there is nothing to remove, yet it commits too: a receipt only for real removals would record that one existed.
    authorize: { sql: ownEvent, params: [id] }, eligible: { sql: "1" },
    writes: (guard) => ({ statements: [
      { sql: `DELETE FROM attendance_locations WHERE event_id = ? AND shared_at IS NULL AND ${guard.sql}`, params: [id, ...guard.params ?? []] },
      { sql: `UPDATE attendance_locations SET latitude = NULL, longitude = NULL
        WHERE event_id = ? AND shared_at IS NOT NULL AND ${guard.sql}`, params: [id, ...guard.params ?? []] },
    ] }),
  });
  return withValue(plan, scopedStatement(session, `SELECT json_object('id', ?, 'location', json(${savedLocationOf})) AS value`, id, id));
}
