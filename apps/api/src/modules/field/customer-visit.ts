import { VISIT_TRIP_LATE_MS, VISIT_TRIP_LEAD_MS } from "@plannearby/domain";
import { scalar } from "../../db/subquery";
import type { CommandStatement } from "../../db/commit";
import { at, scopedStatement } from "../access/policy";
import type { SessionAccess } from "../auth/session";
import { createLinkTarget, linkTokenFor } from "../links";
import { placeCapability } from "../places/policy";
import { confirmedWindow, customer } from "../schedule/policy";

export const liveCustomer = (scope: string) => `(${customer(scope)} AND (j.owner_id = ${scope}.account_id
  OR ${placeCapability("j.place_id", `${scope}.account_id`, "view")}))`;

// "On my way" can be tapped days ahead. Only near the visit does it mean that somebody is coming, so only then may the
// customer be told or anybody's position be shared. Expects the confirmed-window alias (booked).
export const withinTrip = (moment: string) =>
  `${moment} >= booked.starts_at - ${VISIT_TRIP_LEAD_MS} AND ${moment} < booked.ends_at + ${VISIT_TRIP_LATE_MS}`;

// The customer follows the crew until anyone checks in. This ignores the clock: a check-in that commits while another
// request waits must count for that request too.
export const crewUnderway = (visit: string) => `(NOT EXISTS (SELECT 1 FROM customer_updates cu WHERE cu.visit_id = ${visit}
    AND cu.kind IN ('on_site', 'working', 'finished'))
  AND NOT EXISTS (SELECT 1 FROM shifts sh JOIN shift_slots slot ON slot.shift_id = sh.id JOIN assignments a ON a.slot_id = slot.id
    JOIN attendance_events arrival ON arrival.assignment_id = a.id
    WHERE sh.visit_id = ${visit} AND arrival.kind = 'arrival' AND arrival.review_state = 'accepted'))`;

// When the first member of the crew who has not arrived set off, while the trip of the visit is open and nobody is
// there; NULL otherwise. A departure is a fact on its own: whether the worker shares a position changes nothing here.
// `underway` is SQL for whether the reader may still be told of one: a customer no longer once anyone checked in.
// Expects the visit and confirmed-window aliases of the caller.
export const crewDepartedAt = (visit: string, window: string, underway = crewUnderway(`${visit}.id`)) => scalar(`SELECT min(d.at) FROM visit_activity_events d
  JOIN assignments a ON a.id = d.assignment_id JOIN shift_slots slot ON slot.id = a.slot_id JOIN shifts sh ON sh.id = slot.shift_id
  WHERE sh.visit_id = ${visit}.id AND d.kind = 'setting_off' AND d.at <= ${at} AND d.at >= ${window}.starts_at - ${VISIT_TRIP_LEAD_MS} AND a.state = 'confirmed' AND a.confirmed_at <= ${at}
    AND sh.state IN ('planned', 'active') AND ${underway}
    AND ${at} >= ${window}.starts_at - ${VISIT_TRIP_LEAD_MS} AND ${at} < ${window}.ends_at + ${VISIT_TRIP_LATE_MS}
    AND NOT EXISTS (SELECT 1 FROM attendance_events arrival WHERE arrival.assignment_id = a.id AND arrival.kind = 'arrival'
      AND (arrival.review_state = 'accepted' OR arrival.received_at >= d.at))`);

const linkKind = "'visit_live'";
const day = 86_400_000;
const linkMinExpiry = `${at} + ${day / 24}`;
const linkExpiry = `max(booked.ends_at, ${at}) + ${day}`;

interface VisitNotice {
  /** SQL for the visit ID, for a key that no other notice shares, and for an optional condition on v, j and booked. */
  visit: string; eventKey: string; when?: string;
  kind: "visit_live" | "crew_departed";
  /** After this a push would no longer be true. */
  pushUntil?: string;
}

// Tells everyone who may open the live page of a visit, in the caller's own batch. The inbox row is the only synced
// value; the page itself stays online-only.
export function customerVisitNotice(access: SessionAccess, guard: CommandStatement,
  { visit, eventKey, kind, when = "1", pushUntil = `${at} + ${day}` }: VisitNotice) {
  const audience: SessionAccess = { ...access, sql: `${access.sql}, live_audience AS MATERIALIZED (
    SELECT scope.context_id, v.id AS resource_id, ${linkExpiry} AS expires_at FROM visits v
    JOIN (SELECT j.*, p.owner_id, p.named_approver_id, p.state AS place_state, r.submitted_at
      FROM jobs j JOIN places p ON p.id = j.place_id LEFT JOIN requests r ON r.job_id = j.id) j ON j.id = v.job_id
    ${confirmedWindow("v")}
    JOIN place_people person ON person.place_id = j.place_id
    JOIN accounts viewer ON viewer.id = person.account_id AND viewer.state = 'active'
    JOIN (SELECT id AS context_id, account_id, role, business_id FROM account_contexts WHERE role = 'customer') scope
      ON scope.account_id = viewer.id
    WHERE v.id = ${visit} AND booked.id IS NOT NULL AND v.state IN ('booked', 'finished') AND j.state <> 'cancelled'
      AND j.place_state <> 'restricted' AND ${liveCustomer("scope")} AND (${when})
  )` };
  const token = linkTokenFor(linkKind, "r.resource_id", "r.context_id", linkMinExpiry);
  return {
    statements: [
      createLinkTarget(scopedStatement(audience, `SELECT ${linkKind} AS kind, r.resource_id, r.context_id AS required_scope, r.expires_at
        FROM live_audience r WHERE ${token} IS NULL`), guard),
      scopedStatement(audience, `INSERT INTO notifications (id, context_id, event_key, kind, link_token, created_at)
        SELECT lower(hex(randomblob(16))), r.context_id, ${eventKey}, '${kind}', ${token}, ${at}
        FROM live_audience r WHERE ${guard.sql}`, ...guard.params ?? []),
    ],
    changeRows: `SELECT 'notification' AS kind, n.id AS resource_id, n.context_id AS partition_key,
      'upsert' AS op, ${at} AS at FROM notifications n WHERE n.event_key = ${eventKey}`,
    effects: scopedStatement(access, `SELECT lower(hex(randomblob(16))) AS id, 'notification_push' AS kind,
      'notification_push:' || n.id AS dedupe_key, n.id AS resource_ref, ${at} AS due_at, ${pushUntil} AS expires_at
      FROM notifications n WHERE n.event_key = ${eventKey}`),
  };
}
