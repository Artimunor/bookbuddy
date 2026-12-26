import { expect, spyOn, test } from "bun:test";
import {
  departAssignmentRoute, getVisitLiveRoute, getVisitLogRoute, getWorkerFieldShiftRoute, listAttendanceLocationsRoute, listShiftsRoute, notificationsRoute, openLinkRoute, operationIdHeader, recordAssignmentProgressRoute,
  recordAttendanceRoute, removeAttendanceLocationRoute, requestAttendanceCorrectionRoute, resultSchema, shareAttendanceLocationRoute, syncLimits, syncProgressPhotoLimit, syncRoute,
} from "@plannearby/api-contract";
import type { ResponseSchema } from "@plannearby/api-contract";
import { ATTENDANCE_LOCATION_POLICY, ATTENDANCE_REVIEW_POLICY, haversineMeters } from "@plannearby/domain";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { runEffectBatch } from "../src/effects";
import { hashSessionCredential } from "../src/modules/auth/session";
import type { ExpoMessage } from "../src/providers/expo-push";
import { createTestD1 } from "./d1";

const minute = 60_000;
const people = {
  worker: { name: "Diego Torres", credential: `${"A".repeat(42)}A`, role: "worker" },
  lead: { name: "Lucía Martín", credential: `${"A".repeat(42)}E`, role: "worker" },
  foreman: { name: "Mateo Ruiz", credential: `${"A".repeat(42)}I`, role: "foreman" },
  customer: { name: "Claire Jones", credential: `${"A".repeat(42)}M`, role: "customer" },
} as const;
type Person = keyof typeof people;

async function fieldFixture() {
  const db = await createTestD1();
  const app = createApp();
  app.onError((error) => { throw error; });
  const hints: string[] = [];
  const env = { DB: db, SYNC_CURSOR_HMAC_KEY: "field-test-cursor-key-with-enough-bytes", LIVE: { getByName: () => ({
    publishInvalidation: async (name: string) => { hints.push(name); },
  }) } } as unknown as Bindings;
  const execution = { props: {}, waitUntil() {}, passThroughOnException() {} };
  const startsAt = Date.now() - 10 * minute;
  const endsAt = startsAt + 60 * minute;
  const confirmedAt = startsAt - 90 * minute;
  const sessions = await Promise.all(Object.entries(people).map(async ([id, person]) => ({ id, ...person, hash: await hashSessionCredential(person.credential) })));
  try {
    await db.batch([
      ...sessions.map(({ id, name }) => db.prepare("INSERT INTO accounts (id, email_normalized, display_name, verified_at, state) VALUES (?, ?, ?, 1, 'active')")
        .bind(id, `${id}@example.test`, name)),
      db.prepare("INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES ('area', 'Test area', 'Europe/Madrid', '[0]')"),
      db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
        VALUES ('business', 'Provider', 'Provider', 'provider@example.test', 'area', 'approved')`),
      ...sessions.flatMap(({ id, role, hash }) => [
        ...(role === "customer" ? [db.prepare("INSERT INTO account_contexts (id, account_id, role) VALUES ('customer-context', 'customer', 'customer')")] : [
          db.prepare("INSERT INTO memberships (id, business_id, account_id, state) VALUES (?, 'business', ?, 'active')").bind(`${id}-member`, id),
          db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
            VALUES (?, ?, 'business', ?, ?, 1)`).bind(`${id}-grant`, `${id}-member`, id, role),
          db.prepare(`INSERT INTO account_contexts (id, account_id, role, business_id, role_grant_id)
            VALUES (?, ?, ?, 'business', ?)`).bind(`${id}-context`, id, role, `${id}-grant`),
        ]),
        db.prepare(`INSERT INTO sessions (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at)
          VALUES (?, ?, ?, ?, 'device', 1, ?)`).bind(`${id}-session`, id, hash, `${id}-context`, endsAt),
      ]),
      db.prepare(`INSERT INTO places (id, owner_id, alias, normalized_address, state)
        VALUES ('place', 'customer', 'Villa Mar', 'Test address', 'pending_location')`),
      db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'customer', 1, 1)"),
      db.prepare(`UPDATE places SET state = 'active', named_approver_id = 'customer',
        pin = '{"latitude":0,"longitude":0}', safe_arrival_note = 'Call before going in' WHERE id = 'place'`),
      db.prepare(`INSERT INTO jobs (id, reference, business_id, place_id, requester_id, accountable_foreman_membership_id, trade, origin, state)
        VALUES ('job', 'BB-1042', 'business', 'place', 'customer', 'foreman-member', 'joinery', 'plannearby', 'open')`),
      db.prepare("INSERT INTO visits (id, job_id, kind, state) VALUES ('visit', 'job', 'work', 'booked')"),
      db.prepare(`INSERT INTO visit_windows (id, visit_id, starts_at, ends_at, expires_at, provider_authorized, proposed_at, proposed_by,
        confirmed_at, confirmed_by, state) VALUES ('window', 'visit', ?, ?, ?, 1, ?, 'foreman', ?, 'customer', 'confirmed')`)
        .bind(startsAt, endsAt, startsAt - 60 * minute, startsAt - 120 * minute, confirmedAt),
      db.prepare(`INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state)
        VALUES ('shift', 'visit', ?, ?, 'joinery', 'es', 'planned')`).bind(startsAt, endsAt),
      db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('slot', 'shift', 1, 0), ('lead-slot', 'shift', 2, 1)"),
      ...[["assignment", "slot", "worker-member"], ["lead-assignment", "lead-slot", "lead-member"]].map(([id, slot, worker]) => db.prepare(`
        INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
        VALUES (?, ?, ?, 'ordinary', 'confirmed', 'foreman', ?, ?, ?)`).bind(id, slot, worker, confirmedAt, startsAt, endsAt)),
      db.prepare("INSERT INTO safety_holds (id, assignment_id, kind, state) VALUES ('hold', 'assignment', 'briefing', 'active')"),
    ]);
  } catch (error) {
    db.close();
    throw error;
  }

  async function request(person: Person, path: string, method: string, body?: unknown, operationId?: string) {
    return app.request(`https://plannearby.test/api/v1${path}`, {
      method, headers: { Authorization: `Bearer ${people[person].credential}`, "Content-Type": "application/json",
        ...(operationId ? { [operationIdHeader]: operationId } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, env, execution);
  }
  async function batchRequest(person: Person, path: string, body: unknown, operationId?: string) {
    const before = { ...db.calls };
    const response = await request(person, path, "POST", body, operationId);
    expect(db.calls.batch - before.batch).toBe(1);
    expect(db.calls.query - before.query).toBe(0);
    return response;
  }
  return { db, hints, startsAt, endsAt, request, batchRequest,
    fetch: (path: string, init: RequestInit) => app.request(`https://plannearby.test/api/v1${path}`, init, env, execution),
    command: (path: string, operationId: string, payload: unknown, person: Person = "worker", assignment = "assignment") =>
      batchRequest(person, `/assignments/${assignment}/${path}`, { operationId, payload }, operationId),
    sync: (cursor: string | null, operations: readonly unknown[] = [], person: Person = "worker") =>
      batchRequest(person, "/sync", { contextId: `${person}-context`, cursor, operations }),
    async actions(person: Person, assignment: string) {
      const field = await data(await request(person, `/assignments/${assignment}/field`, "GET"), getWorkerFieldShiftRoute.output);
      const agenda = await data(await request(person, "/shifts?segment=upcoming", "GET"), listShiftsRoute.output);
      if (agenda.segment !== "upcoming") throw new Error("Expected upcoming shifts");
      return { attendance: field.attendance, field: field.nextAction, agenda: agenda.rows.find((row) => row.assignment.id === assignment)?.nextAction };
    },
  };
}

const capture = (id: string, kind: "arrival" | "departure", actualAt: number) => ({ id, kind, actualAt, capturedAt: actualAt + 15 });
async function data<Output extends ResponseSchema>(response: Response, schema: Output) {
  const result = resultSchema(schema).parse(await response.json());
  if (!result.ok) throw new Error(`Request failed: ${response.status} ${result.error.code}`);
  expect(response.status).toBe(200);
  return result.data;
}

test("attendance preserves actual, captured and received times without clearing the hold", async () => {
  const f = await fieldFixture();
  try {
    const arrival = capture("arrival-id", "arrival", f.startsAt);
    const recorded = await data(await f.command("attendance", "arrival-op", arrival), recordAttendanceRoute.output);
    expect(recorded).toMatchObject({ outcome: "recorded", event: { ...arrival, source: "self", reviewState: "accepted", recordedByName: "Diego Torres" },
      holds: [{ id: "hold", kind: "briefing", state: "active", instruction: null }] });
    expect(recorded.event.receivedAt).toBeGreaterThan(recorded.event.capturedAt);
    const departure = capture("departure-id", "departure", f.startsAt + minute);
    const receipt = await data(await f.command("attendance", "departure-op", departure), recordAttendanceRoute.output);
    expect(receipt.event).toMatchObject({ ...departure, reviewState: "accepted" });
    expect(receipt.holds).toEqual(recorded.holds);

    let before = { ...f.db.calls };
    const shift = await data(await f.request("worker", "/assignments/assignment/field", "GET"), getWorkerFieldShiftRoute.output);
    expect(f.db.calls.query - before.query).toBe(1);
    expect(f.db.calls.batch - before.batch).toBe(0);
    expect(shift).toMatchObject({ attendance: { arrival: recorded.event, departure: receipt.event, hasPendingReview: false },
      nextAction: null, job: { placeAlias: "Villa Mar" } });
    expect(JSON.stringify(shift)).not.toContain("Test address");
    expect((await f.request("lead", "/assignments/assignment/field", "GET")).status).toBe(404);

    before = { ...f.db.calls };
    const log = await data(await f.request("foreman", "/visits/visit/log?shiftId=shift", "GET"), getVisitLogRoute.output);
    expect(f.db.calls.query - before.query).toBe(1);
    expect(f.db.calls.batch - before.batch).toBe(0);
    if (log.view !== "all") throw new Error("Expected private log");
    expect(log.control?.crew.find(({ assignmentId }) => assignmentId === "assignment")?.holds).toEqual(recorded.holds);
    const stamps = log.stamps.filter((stamp) => stamp.kind === "attendance");
    expect(stamps.map(({ event }) => event.id)).toEqual(["departure-id", "arrival-id"]);
    const preview = await data(await f.request("foreman", "/visits/visit/log?view=customer", "GET"), getVisitLogRoute.output);
    expect(preview).toMatchObject({ view: "customer", stamps: [
      { kind: "on_site", occurredAt: arrival.actualAt, recordedAt: recorded.event.receivedAt },
    ] });
    if (preview.view !== "customer") throw new Error("Expected customer-filtered log");
    expect(Object.keys(preview.stamps[0]!).sort()).toEqual(["id", "kind", "occurredAt", "recordedAt"]);
    expect(stamps[1]?.customerUpdateId).toBe(preview.stamps[0]?.id);
    expect((await f.request("customer", "/visits/visit/log", "GET")).status).toBe(404);
  } finally { f.db.close(); }
});

test("attendance enforces order, named assignment, review bounds and a location-free wire", async () => {
  const f = await fieldFixture();
  try {
    const before = capture("before", "departure", f.startsAt);
    expect((await f.command("attendance", "no-arrival-yet", before)).status).toBe(409);
    expect((await f.command("attendance", "foreign-worker", capture("foreign-id", "arrival", f.startsAt), "lead")).status).toBe(404);
    const early = capture("early-id", "arrival", f.startsAt - ATTENDANCE_REVIEW_POLICY.arrivalBeforeStartMs - 1);
    const reviewed = await data(await f.command("attendance", "review-op", early), recordAttendanceRoute.output);
    expect(reviewed.event).toMatchObject({ ...early, reviewState: "needs_review", reasonCode: "out_of_window" });
    expect(f.hints).not.toContain("customer-visit:visit");

    const arrival = capture("accepted-id", "arrival", f.startsAt + minute);
    await data(await f.command("attendance", "accepted-op", arrival), recordAttendanceRoute.output);
    expect((await f.command("attendance", "inverted-pair", before)).status).toBe(409);
    const late = capture("late-id", "departure", f.endsAt + ATTENDANCE_REVIEW_POLICY.departureAfterEndMs + 1);
    expect((await data(await f.command("attendance", "late-op", late), recordAttendanceRoute.output)).event)
      .toMatchObject({ reviewState: "needs_review", reasonCode: "out_of_window" });
    const disputed = await data(await f.command("request-correction", "dispute-op", {
      id: "dispute", eventId: arrival.id, reasonCode: "disputed",
    }), requestAttendanceCorrectionRoute.output);
    expect(disputed).toMatchObject({ state: "requested", reasonCode: "disputed", requestedByName: "Diego Torres", eventId: arrival.id });
    const shift = await data(await f.request("worker", "/assignments/assignment/field", "GET"), getWorkerFieldShiftRoute.output);
    expect(shift.attendance).toMatchObject({ arrival: { id: arrival.id, reviewState: "accepted" }, departure: null,
      hasPendingReview: true, pendingReviewEventIds: ["early-id", "late-id"] });

    const calls = { ...f.db.calls };
    for (const body of [
      { operationId: "location", payload: { ...arrival, latitude: 0 } },
      { operationId: "location", payload: arrival, longitude: 0 },
    ]) {
      expect((await f.request("worker", "/assignments/assignment/attendance", "POST", body, "location")).status).toBe(422);
    }
    expect((await f.request("worker", "/sync", "POST", { contextId: "worker-context", cursor: null, operations: [
      { kind: "attendance", operationId: "location", payload: { ...arrival, assignmentId: "assignment", latitude: 0 } },
    ] })).status).toBe(422);
    expect(f.db.calls).toEqual(calls);
    expect(await f.db.prepare("SELECT count(*) AS events FROM attendance_events").first()).toEqual({ events: 3 });
  } finally { f.db.close(); }
});

const flaggedArrival = (id: string, startsAt: number) => capture(id, "arrival", startsAt - ATTENDANCE_REVIEW_POLICY.arrivalBeforeStartMs - 1);

test("a flagged arrival allows one departure, recorded for review, and never counts as accepted attendance", async () => {
  const f = await fieldFixture();
  try {
    const command = (id: string, payload: unknown) => f.command("attendance", id, payload, "lead", "lead-assignment");
    const actions = () => f.actions("lead", "lead-assignment");
    const departure = capture("flagged-out", "departure", f.startsAt);
    expect((await command("no-arrival", departure)).status).toBe(409);
    const arrival = flaggedArrival("flagged-in", f.startsAt);
    await data(await command("in-op", arrival), recordAttendanceRoute.output);
    expect(await actions()).toMatchObject({ field: "check_out", agenda: "check_out" });

    expect((await command("before-arrival", capture("too-early", "departure", arrival.actualAt - 1))).status).toBe(409);
    expect((await data(await command("out-op", departure), recordAttendanceRoute.output)).event)
      .toMatchObject({ ...departure, reviewState: "needs_review", reasonCode: "missing_arrival" });
    expect(await actions()).toMatchObject({ field: null, agenda: "view_shift", attendance: {
      arrival: null, departure: null, hasPendingReview: true, pendingReviewEventIds: ["flagged-in", "flagged-out"] } });
    expect((await command("second-out", capture("second-out", "departure", f.startsAt + minute))).status).toBe(409);
    expect(f.hints).not.toContain("customer-visit:visit");
    expect(await f.db.prepare("SELECT count(*) AS updates FROM customer_updates").first("updates")).toBe(0);

    // An accepted arrival puts the assignment back on the ordinary path, whatever was flagged before it.
    await data(await command("accepted-in", capture("accepted-in", "arrival", f.startsAt + minute)), recordAttendanceRoute.output);
    expect(await actions()).toMatchObject({ field: "check_out", agenda: "check_out" });
    expect((await command("inverted-out", capture("inverted-out", "departure", f.startsAt + minute - 1))).status).toBe(409);
    expect((await data(await command("accepted-out", capture("accepted-out", "departure", f.startsAt + 2 * minute)),
      recordAttendanceRoute.output)).event).toMatchObject({ reviewState: "accepted", reasonCode: null });
    expect(await actions()).toMatchObject({ field: null, agenda: "view_shift", attendance: {
      arrival: { id: "accepted-in" }, departure: { id: "accepted-out" } } });
  } finally { f.db.close(); }
});

test("a safety hold stays the next action after a flagged arrival but does not block the departure", async () => {
  const f = await fieldFixture();
  try {
    await data(await f.command("attendance", "in-op", flaggedArrival("flagged-in", f.startsAt)), recordAttendanceRoute.output);
    expect(await f.actions("worker", "assignment")).toMatchObject({ field: "view_briefing", agenda: "check_briefing" });
    // The missing accepted arrival is the reason even when the departure is also outside its own window.
    const late = capture("late-out", "departure", f.endsAt + ATTENDANCE_REVIEW_POLICY.departureAfterEndMs + 1);
    const receipt = await data(await f.command("attendance", "out-op", late), recordAttendanceRoute.output);
    expect(receipt).toMatchObject({ event: { reviewState: "needs_review", reasonCode: "missing_arrival" }, holds: [{ id: "hold", state: "active" }] });
    expect(await f.actions("worker", "assignment")).toMatchObject({ field: null, agenda: "view_shift" });
  } finally { f.db.close(); }
});

test("an offline flagged arrival and departure sync together and replay without writes", async () => {
  const f = await fieldFixture();
  try {
    const arrival = { kind: "attendance", operationId: "in-op", payload: { ...flaggedArrival("flagged-in", f.startsAt), assignmentId: "assignment" } };
    const departure = { kind: "attendance", operationId: "out-op",
      payload: { ...capture("flagged-out", "departure", f.startsAt), assignmentId: "assignment" } };
    const second = { ...departure, operationId: "second-op", payload: { ...departure.payload, id: "second-out" } };
    const page = await data(await f.sync(null, [arrival, departure, departure, second]), syncRoute.output);
    expect(page.outcomes).toMatchObject([
      { operationId: "in-op", status: "committed", resultRef: "flagged-in" },
      { operationId: "out-op", status: "committed", resultRef: "flagged-out" },
      { operationId: "out-op", status: "replayed", resultRef: "flagged-out" },
      { operationId: "second-op", status: "rejected", error: { code: "CONFLICT" } },
    ]);
    expect(page.upserts.find(({ kind }) => kind === "worker_field_shift")).toMatchObject({ value: {
      nextAction: null, attendance: { arrival: null, departure: null, pendingReviewEventIds: ["flagged-in", "flagged-out"] },
    } });
    const replay = await data(await f.sync(page.cursor, [arrival, departure, { ...departure, operationId: "same-event" }]), syncRoute.output);
    expect(replay.outcomes.map(({ status }) => status)).toEqual(["replayed", "replayed", "unchanged"]);
    expect(replay.upserts).toEqual([]);
    expect(await f.db.prepare("SELECT id, review_state, reason_code FROM attendance_events ORDER BY id").all()).toMatchObject({ results: [
      { id: "flagged-in", review_state: "needs_review", reason_code: "out_of_window" },
      { id: "flagged-out", review_state: "needs_review", reason_code: "missing_arrival" },
    ] });
  } finally { f.db.close(); }
});

test("an arrival stamped by a clock that ran ahead does not hold back the departure", async () => {
  const f = await fieldFixture();
  try {
    // Both times are still ahead of the server when the worker leaves with a corrected clock.
    const arrival = capture("ahead-in", "arrival", f.endsAt);
    expect((await data(await f.command("attendance", "in-op", arrival), recordAttendanceRoute.output)).event)
      .toMatchObject({ reviewState: "needs_review", reasonCode: "out_of_window" });
    const departure = capture("out", "departure", f.startsAt + minute);
    expect((await data(await f.command("attendance", "out-op", departure), recordAttendanceRoute.output)).event)
      .toMatchObject({ ...departure, reviewState: "needs_review", reasonCode: "missing_arrival" });
    expect((await f.command("attendance", "second-op", capture("second", "departure", f.startsAt + 2 * minute))).status).toBe(409);
  } finally { f.db.close(); }
});

test("a closed job still tells a flagged arrival apart from a flagged pair", async () => {
  const f = await fieldFixture();
  try {
    const command = (id: string, payload: unknown) => f.command("attendance", id, payload, "lead", "lead-assignment");
    await data(await command("in-op", flaggedArrival("flagged-in", f.startsAt)), recordAttendanceRoute.output);
    await f.db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'job'").bind(Date.now()).run();
    expect(await f.actions("lead", "lead-assignment")).toMatchObject({ field: "check_out" });
    expect((await data(await command("out-op", capture("flagged-out", "departure", f.startsAt)), recordAttendanceRoute.output)).event)
      .toMatchObject({ reviewState: "needs_review", reasonCode: "missing_arrival" });
    expect(await f.actions("lead", "lead-assignment")).toMatchObject({ field: null });
  } finally { f.db.close(); }
});

test("future arrival does not publish on site; a delayed valid capture still can", async () => {
  const f = await fieldFixture();
  try {
    const future = f.startsAt + 30 * minute; // Inside the shift's arrival window, well after receipt.
    const arrival = await data(await f.command("attendance", "future-op", capture("future-arrival", "arrival", future)), recordAttendanceRoute.output);
    expect(arrival.event).toMatchObject({ actualAt: future, reviewState: "needs_review", reasonCode: "out_of_window" });
    expect(f.hints).not.toContain("customer-visit:visit");
    expect(await f.db.prepare("SELECT count(*) AS updates FROM customer_updates").first("updates")).toBe(0);

    const offline = await data(await f.command("attendance", "offline-op", capture("offline-arrival", "arrival", f.startsAt)),
      recordAttendanceRoute.output);
    expect(offline.event).toMatchObject({ actualAt: f.startsAt, reviewState: "accepted" });
    expect(await f.db.prepare("SELECT kind, occurred_at FROM customer_updates").first())
      .toEqual({ kind: "on_site", occurred_at: f.startsAt });
    const clockAhead = { ...capture("future-capture", "departure", f.startsAt + minute), capturedAt: future };
    const departure = await data(await f.command("attendance", "future-capture-op", clockAhead), recordAttendanceRoute.output);
    expect(departure.event).toMatchObject({ reviewState: "needs_review", reasonCode: "out_of_window" });
  } finally { f.db.close(); }
});

test("a tolerated future arrival becomes customer-visible at its occurrence, without a second write", async () => {
  const receiptAt = Date.now();
  const clock = spyOn(Date, "now").mockReturnValue(receiptAt);
  const f = await fieldFixture();
  try {
    const actualAt = receiptAt + minute;
    const recorded = await data(await f.command("attendance", "tolerated-op", capture("tolerated-arrival", "arrival", actualAt)),
      recordAttendanceRoute.output);
    expect(recorded.event).toMatchObject({ actualAt, receivedAt: receiptAt, reviewState: "accepted" });
    expect(f.hints).not.toContain("customer-visit:visit");
    const visit = () => f.request("customer", "/visits/visit/live", "GET").then((response) => data(response, getVisitLiveRoute.output));
    const preview = () => f.request("foreman", "/visits/visit/log?view=customer", "GET").then((response) => data(response, getVisitLogRoute.output));
    clock.mockReturnValue(actualAt - 1);
    expect(await visit()).toMatchObject({ live: { status: null }, moments: [] });
    expect(await preview()).toMatchObject({ stamps: [] });
    clock.mockReturnValue(actualAt);
    expect(await visit()).toMatchObject({ live: { status: "on_site", since: actualAt },
      moments: [{ kind: "on_site", occurredAt: actualAt, recordedAt: receiptAt }] });
    expect(await preview()).toMatchObject({ stamps: [{ kind: "on_site", occurredAt: actualAt }] });
  } finally { f.db.close(); clock.mockRestore(); }
});

test("sync applies attendance and snapshots in one batch and replays the same receipt without writes", async () => {
  const f = await fieldFixture();
  try {
    const arrival = { kind: "attendance", operationId: "sync-arrival", payload: { ...capture("sync-event", "arrival", f.startsAt), assignmentId: "assignment" } };
    const departure = { kind: "attendance", operationId: "sync-departure", payload: { ...capture("sync-out", "departure", f.startsAt + minute), assignmentId: "assignment" } };
    const review = { ...arrival, operationId: "review-op", payload: { ...arrival.payload, id: "review-event", actualAt: f.startsAt + 1 } };
    const page = await data(await f.sync(null, [arrival, arrival, departure, review]), syncRoute.output);
    expect(page.outcomes).toEqual([
      { operationId: "sync-arrival", status: "committed", resultRef: "sync-event" },
      { operationId: "sync-arrival", status: "replayed", resultRef: "sync-event" },
      { operationId: "sync-departure", status: "committed", resultRef: "sync-out" },
      { operationId: "review-op", status: "committed", resultRef: "review-event" },
    ]);
    const upserts = page.upserts.filter(({ kind }) => kind === "worker_field_shift");
    expect(upserts).toHaveLength(1);
    expect(upserts[0]).toMatchObject({ resourceId: "assignment", value: { attendance: {
      arrival: { id: "sync-event", reviewState: "accepted" }, departure: { id: "sync-out", reviewState: "accepted" },
      pendingReviewEventIds: ["review-event"],
    } } });
    expect(JSON.stringify(upserts)).not.toMatch(/placeAlias|Villa Mar|Test address|Call before going in|lead-assignment/);
    const other = { ...arrival, payload: { ...arrival.payload, actualAt: arrival.payload.actualAt + 1 } };
    const replay = await data(await f.sync(page.cursor, [arrival, other]), syncRoute.output);
    expect(replay.outcomes).toMatchObject([{ status: "replayed" }, { status: "rejected", error: { code: "OPERATION_ID_REUSED" } }]);
    expect(replay.upserts).toEqual([]);
    const { assignmentId: _assignmentId, ...payload } = arrival.payload;
    expect((await data(await f.command("attendance", arrival.operationId, payload), recordAttendanceRoute.output)).outcome).toBe("existing");
    expect(await f.db.prepare(`SELECT (SELECT count(*) FROM attendance_events) AS events,
      (SELECT count(*) FROM sync_changes WHERE kind = 'worker_field_shift') AS changes,
      (SELECT count(*) FROM customer_updates) AS updates, (SELECT count(*) FROM operation_receipts) AS receipts`).first())
      .toEqual({ events: 3, changes: 3, updates: 1, receipts: 3 });
    expect(f.hints.filter((hint) => hint === "customer-visit:visit")).toHaveLength(1);
  } finally { f.db.close(); }
});

test("departure publishes only where a current lead previewed the customer audience", async () => {
  const f = await fieldFixture();
  try {
    const band = { startsAt: f.endsAt - 30 * minute, endsAt: f.endsAt - 15 * minute };
    const privateSend = { id: "private-trip", band, expectedAudience: "crew_only" };
    expect((await f.command("depart", "bad-preview", { ...privateSend, expectedAudience: "crew_and_customer" })).status).toBe(409);
    expect((await data(await f.command("depart", "worker-trip", privateSend), departAssignmentRoute.output)).audience).toBe("crew_only");
    expect(f.hints).not.toContain("customer-visit:visit");
    const leadSend = { id: "lead-trip", band, expectedAudience: "crew_and_customer" };
    expect((await data(await f.command("depart", "lead-trip-op", leadSend, "lead", "lead-assignment"), departAssignmentRoute.output)).audience)
      .toBe("crew_and_customer");
    await data(await f.command("attendance", "worker-on-site", capture("worker-arrival", "arrival", f.startsAt)), recordAttendanceRoute.output);
    await data(await f.command("attendance", "lead-on-site", capture("lead-arrival", "arrival", f.startsAt), "lead", "lead-assignment"), recordAttendanceRoute.output);
    expect((await f.db.prepare("SELECT kind, actor_id FROM customer_updates ORDER BY rowid").all()).results)
      .toEqual([{ kind: "on_the_way", actor_id: "lead" }, { kind: "on_site", actor_id: null }]);
  } finally { f.db.close(); }
});

const estimate = (f: { endsAt: number }) => ({ startsAt: f.endsAt - 30 * minute, endsAt: f.endsAt - 15 * minute });
const notices = async (f: Awaited<ReturnType<typeof fieldFixture>>) => (await f.db.prepare(`SELECT n.context_id, n.kind,
  (SELECT count(*) FROM effect_outbox e WHERE e.resource_ref = n.id AND e.kind = 'notification_push') AS pushes,
  (SELECT count(*) FROM sync_changes c WHERE c.kind = 'notification' AND c.resource_id = n.id) AS changes
  FROM notifications n ORDER BY n.context_id`).all()).results;
const crewDeparted = { context_id: "customer-context", kind: "crew_departed", pushes: 1, changes: 1 };

test.each(["worker", "lead"] as const)("the %s setting off first gives the customer the visit's only departure notice", async (first) => {
  const f = await fieldFixture();
  try {
    const band = estimate(f);
    const trips = {
      worker: (id: string) => f.command("depart", `${id}-op`, { id, band, expectedAudience: "crew_only" }),
      lead: (id: string) => f.command("depart", `${id}-op`, { id, band, expectedAudience: "crew_and_customer" }, "lead", "lead-assignment"),
    };
    await data(await trips[first]("first"), departAssignmentRoute.output);
    expect(await notices(f)).toEqual([crewDeparted]);
    await data(await trips[first]("first"), departAssignmentRoute.output); // The phone retries an unanswered send.
    expect(await f.db.prepare("SELECT count(*) AS total FROM visit_activity_events WHERE kind = 'setting_off'").first("total")).toBe(1);
    await data(await trips[first]("changed-estimate"), departAssignmentRoute.output);
    await data(await trips[first === "worker" ? "lead" : "worker"]("second"), departAssignmentRoute.output);
    expect(await notices(f)).toEqual([crewDeparted]);
  } finally { f.db.close(); }
});

test("only a departure from three hours before the booked start until three hours after its end tells the customer, or counts as the first", async () => {
  const fixtures = [await fieldFixture(), await fieldFixture()] as const;
  const clock = spyOn(Date, "now");
  const trip = async (f: typeof fixtures[number]) => {
    const opens = f.startsAt - 3 * 60 * minute, closes = f.endsAt + 3 * 60 * minute;
    await f.db.batch([
      f.db.prepare("UPDATE visit_windows SET proposed_at = 1, confirmed_at = ?").bind(opens - 60 * minute),
      f.db.prepare("UPDATE assignments SET confirmed_at = ?").bind(opens - 60 * minute),
      f.db.prepare("UPDATE sessions SET expires_at = ?").bind(closes + 60 * minute),
    ]);
    const depart = (id: string, moment: number) => {
      clock.mockReturnValue(moment);
      return f.command("depart", `${id}-op`, { id, band: { startsAt: moment + minute, endsAt: moment + 10 * minute }, expectedAudience: "crew_only" });
    };
    const departAt = async (id: string, moment: number) => {
      const receipt = await data(await depart(id, moment), departAssignmentRoute.output);
      expect(receipt).toMatchObject({ at: moment });
      return (await notices(f)).length;
    };
    return { opens, closes, depart, departAt };
  };
  try {
    const late = await trip(fixtures[0]);
    expect(await late.departAt("early", late.opens - 1)).toBe(0);
    for (const moment of [late.closes, late.closes + 1]) expect((await late.depart(`refused-${moment}`, moment)).status).toBe(409);
    expect(await notices(fixtures[0])).toEqual([]);
    expect(await late.departAt("last", late.closes - 1)).toBe(1);
    const prompt = await trip(fixtures[1]);
    expect(await prompt.departAt("opening", prompt.opens)).toBe(1);
    expect(await prompt.departAt("next", prompt.opens + 1)).toBe(1);
  } finally { clock.mockRestore(); for (const f of fixtures) f.db.close(); }
});

test("a lead's tap before the trip opens stays with the crew, and the next one in the window tells the customer", async () => {
  const f = await fieldFixture();
  const clock = spyOn(Date, "now");
  try {
    const opens = f.startsAt - 180 * minute;
    await f.db.batch([
      f.db.prepare("UPDATE visit_windows SET proposed_at = 1, confirmed_at = 2"),
      f.db.prepare("UPDATE assignments SET confirmed_at = 2"),
    ]);
    const depart = async (id: string, moment: number) => {
      clock.mockReturnValue(moment);
      return data(await f.command("depart", `${id}-op`, { id, band: { startsAt: moment + minute, endsAt: moment + 10 * minute },
        expectedAudience: "crew_and_customer" }, "lead", "lead-assignment"), departAssignmentRoute.output);
    };
    const published = async () => (await f.db.prepare("SELECT kind FROM customer_updates ORDER BY rowid").all()).results;
    expect((await depart("early", opens - 1)).audience).toBe("crew_only");
    expect([await published(), await notices(f)]).toEqual([[], []]);
    expect(f.hints).toEqual(["provider-job:job"]);
    // Setting off is still ahead, so neither read may move on to the check-in.
    expect(await f.actions("lead", "lead-assignment")).toMatchObject({ field: "depart", agenda: "view_shift" });
    expect((await depart("real", opens)).audience).toBe("crew_and_customer");
    expect(await published()).toEqual([{ kind: "on_the_way" }]);
    expect(await notices(f)).toEqual([crewDeparted]);
    expect(f.hints).toContain("customer-visit:visit");
    expect(await f.actions("lead", "lead-assignment")).toMatchObject({ field: "check_in", agenda: "check_in" });
  } finally { clock.mockRestore(); f.db.close(); }
});

test("a late worker keeps the shift in Upcoming until the trip closes or they check out", async () => {
  const f = await fieldFixture();
  const clock = spyOn(Date, "now");
  try {
    const closes = f.endsAt + 180 * minute, late = f.endsAt + 30 * minute;
    await f.db.prepare("UPDATE sessions SET expires_at = ?").bind(closes + 60 * minute).run();
    const segments = async (person: "worker" | "lead", moment: number) => {
      clock.mockReturnValue(moment);
      const ids = async (segment: string) => (await data(await f.request(person, `/shifts?segment=${segment}`, "GET"), listShiftsRoute.output))
        .rows.map((row) => row.kind === "shift" ? row.assignment.id : row.id);
      return { upcoming: await ids("upcoming"), past: await ids("past") };
    };
    const open = { upcoming: ["assignment"], past: [] }, over = { upcoming: [], past: ["assignment"] };
    expect(await segments("worker", f.endsAt)).toEqual(open);
    expect(await segments("worker", closes - 1)).toEqual(open);
    expect(await segments("worker", closes)).toEqual(over);

    clock.mockReturnValue(late);
    await data(await f.command("depart", "late-op", { id: "late", band: { startsAt: late + minute, endsAt: late + 10 * minute },
      expectedAudience: "crew_only" }), departAssignmentRoute.output);
    await data(await f.command("attendance", "in-op", capture("in", "arrival", late)), recordAttendanceRoute.output);
    expect(await segments("worker", late + minute)).toEqual(open);
    await data(await f.command("attendance", "out-op", capture("out", "departure", late + minute)), recordAttendanceRoute.output);
    expect(await segments("worker", late + 2 * minute)).toEqual(over);
    // The offline copy follows the same rule.
    const { upserts } = await data(await f.sync(null, [], "lead"), syncRoute.output);
    expect(upserts.find(({ kind }) => kind === "shift_agenda")).toMatchObject({ value: { rows: [{ assignment: { id: "lead-assignment" } }] } });
  } finally { clock.mockRestore(); f.db.close(); }
});

test("nobody is told of a departure once a crew member is on site", async () => {
  const f = await fieldFixture();
  try {
    await data(await f.command("attendance", "lead-on-site", capture("lead-arrival", "arrival", f.startsAt), "lead", "lead-assignment"), recordAttendanceRoute.output);
    await data(await f.command("depart", "late-op", { id: "late", band: estimate(f), expectedAudience: "crew_only" }), departAssignmentRoute.output);
    expect(await notices(f)).toEqual([]);
  } finally { f.db.close(); }
});

test("a sole non-lead worker's departure notice opens the live visit without a name, and only for those who may still see it", async () => {
  const f = await fieldFixture();
  try {
    const guest = `${"A".repeat(42)}Q`;
    await f.db.batch([
      f.db.prepare("DELETE FROM assignments WHERE id = 'lead-assignment'"),
      f.db.prepare("DELETE FROM shift_slots WHERE id = 'lead-slot'"),
      f.db.prepare("INSERT INTO accounts (id, email_normalized, display_name, verified_at, state) VALUES ('guest', 'g@example.test', 'Guest', 1, 'active')"),
      f.db.prepare("INSERT INTO account_contexts (id, account_id, role) VALUES ('guest-context', 'guest', 'customer')"),
      f.db.prepare(`INSERT INTO sessions (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at)
        VALUES ('guest-session', 'guest', ?, 'guest-context', 'device', 1, ?)`).bind(await hashSessionCredential(guest), f.endsAt),
      f.db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'guest', 1, 1)"),
      f.db.prepare(`INSERT INTO requests (job_id, original_text, original_language, arrival_arrangement, submitted_at)
        VALUES ('job', 'Request', 'en', 'requester', 2)`),
      f.db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
        VALUES ('viewer', 'place', 'guest', 'view', 'customer', 1)`),
    ]);
    await data(await f.command("depart", "sole-op", { id: "sole", band: estimate(f), expectedAudience: "crew_only" }), departAssignmentRoute.output);
    expect(await notices(f)).toEqual([crewDeparted, { ...crewDeparted, context_id: "guest-context" }]);

    const get = async (path: string, credential: string) => {
      const response = await f.fetch(path, { headers: { Authorization: `Bearer ${credential}` } });
      return { response, text: await response.clone().text() };
    };
    const open = async (credential: string, context: string) => {
      const inbox = await get(`/notifications?contextId=${context}&include=subject`, credential);
      const { items } = await data(inbox.response, notificationsRoute.output);
      return { inbox: inbox.text, items };
    };
    const { inbox, items } = await open(people.customer.credential, "customer-context");
    expect(items).toMatchObject([{ kind: "crew_departed", subject: { reference: "BB-1042" } }]);
    expect(inbox).not.toMatch(/Diego|worker/);
    const link = await get(`/links/${items[0]!.linkToken}`, people.customer.credential);
    expect(await data(link.response, openLinkRoute.output)).toMatchObject({ kind: "job", record: { audience: "customer",
      job: { view: "today", jobId: "job", visit: { visitId: "visit" } } } });

    const token = (await open(guest, "guest-context")).items[0]!.linkToken;
    await f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE id = 'viewer'").bind(Date.now()).run();
    expect((await open(guest, "guest-context")).items).toEqual([]);
    expect(await data((await get(`/links/${token}`, guest)).response, openLinkRoute.output)).toMatchObject({ kind: "unavailable" });
  } finally { f.db.close(); }
});

test.each([["active", 1], ["revoked", 0]] as const)("with push %s on the customer's phone, %i generic departure alert is sent", async (state, sent) => {
  const f = await fieldFixture();
  try {
    await f.db.prepare(`INSERT INTO push_installations (id, account_id, device_id, session_id, token, token_epoch, platform, state, updated_at)
      VALUES ('phone', 'customer', 'device', 'customer-session', 'ExpoPushToken[phone]', 1, 'ios', ?, 1)`).bind(state).run();
    await data(await f.command("depart", "push-op", { id: "push-trip", band: estimate(f), expectedAudience: "crew_only" }), departAssignmentRoute.output);
    const effect = await f.db.prepare("SELECT id, expires_at FROM effect_outbox").first<{ id: string; expires_at: number }>();
    expect(effect?.expires_at).toBe(estimate(f).endsAt);
    const messages: ExpoMessage[] = [];
    await runEffectBatch({ DB: f.db, PUBLIC_APP_ORIGIN: "https://plannearby.test", EXPO_ACCESS_TOKEN: "fake" } as unknown as Bindings,
      [effect!.id], Date.now(), async (_url, request) => {
        messages.push(...JSON.parse(request.body as string) as ExpoMessage[]);
        return Response.json({ data: [{ status: "ok", id: "ticket" }] });
      });
    expect(messages.map(({ title, body }) => ({ title, body }))).toEqual(Array(sent).fill(
      { title: "Plan Nearby", body: "The crew is on the way. Open Plan Nearby to follow the visit." }));
    expect(await notices(f)).toEqual([crewDeparted]); // The inbox row does not depend on push.
  } finally { f.db.close(); }
});

test("assisted attendance and corrections require verified authority and keep the actual actor", async () => {
  const f = await fieldFixture();
  try {
    const arrival = { ...capture("assisted-arrival", "arrival", f.startsAt), source: "assisted" };
    expect((await f.command("attendance", "unverified", arrival, "foreman")).status).toBe(404);
    await f.db.batch([
      f.db.prepare(`INSERT INTO authority_verifications (id, business_id, subject_account_id, kind, verified_by, verified_at)
        VALUES ('verification', 'business', 'foreman', 'business_grant', 'customer', 1)`),
      f.db.prepare(`INSERT INTO business_grants (id, business_id, membership_id, capability, issuer_id, approval_verification_id, valid_from)
        VALUES ('correction-grant', 'business', 'foreman-member', 'schedule_correction', 'customer', 'verification', 1)`),
    ]);
    const event = await data(await f.command("attendance", "assisted-op", arrival, "foreman"), recordAttendanceRoute.output);
    expect(event.event).toMatchObject({ assignmentId: "assignment", source: "assisted", recordedByName: "Mateo Ruiz" });
    const request = await data(await f.command("request-correction", "assisted-correction", { id: "correction", eventId: arrival.id,
      reasonCode: "wrong_time", proposedActualAt: arrival.actualAt + minute }, "foreman"), requestAttendanceCorrectionRoute.output);
    expect(request).toMatchObject({ state: "requested", assignmentId: "assignment", requestedByName: "Mateo Ruiz" });
    await f.db.prepare("UPDATE business_grants SET revoked_at = ? WHERE id = 'correction-grant'").bind(Date.now()).run();
    expect((await f.command("attendance", "assisted-op", arrival, "foreman")).status).toBe(404);
  } finally { f.db.close(); }
});

const near = { latitude: 0.0004, longitude: -0.0003 };

async function presenceFixture() {
  const f = await fieldFixture();
  // Every real account has a customer context; share and remove run in it.
  await f.db.batch((["worker", "lead", "foreman"] as const).map((id) =>
    f.db.prepare("INSERT INTO account_contexts (id, account_id, role) VALUES (?, ?, 'customer')").bind(`${id}-own`, id)));
  const operation = (id: string, kind: "arrival" | "departure", actualAt: number, location?: unknown, assignmentId = "assignment") => ({
    kind: "attendance", operationId: `${id}-op`, payload: { ...capture(id, kind, actualAt), assignmentId, ...(location === undefined ? {} : { location }) },
  });
  return { ...f, operation,
    at: (actualAt: number, change = {}) => ({ ...near, accuracyMeters: 12.5, fixedAt: actualAt + 1_000, ...change }),
    statuses: async (operations: readonly unknown[], person: Person = "worker") =>
      (await data(await f.sync(null, operations, person), syncRoute.output)).outcomes.map(({ status }) => status),
    list: async (person: Person = "worker", cursor?: string) => data(await f.request(person,
      `/account/attendance-locations${cursor ? `?cursor=${cursor}` : ""}`, "GET"), listAttendanceLocationsRoute.output),
    decide: (action: "share" | "remove", id: string, person: Person = "worker", operationId = `${action}-${id}`) =>
      f.batchRequest(person, `/account/attendance-locations/${id}/${action}`, { operationId, payload: {} }, operationId),
    async log(flag = "?locations=1") {
      const log = await data(await f.request("foreman", `/visits/visit/log${flag}`, "GET"), getVisitLogRoute.output);
      if (log.view !== "all") throw new Error("Expected private log");
      return log.stamps.filter((stamp) => stamp.kind === "attendance");
    },
    points: async () => (await f.db.prepare("SELECT event_id AS id, latitude, distance_meters AS distance FROM attendance_locations ORDER BY 1").all()).results,
  };
}

test("a saved location is the worker's alone: the site log is the same for none, unshared and removed", async () => {
  const f = await presenceFixture();
  try {
    expect(await f.statuses([f.operation("in", "arrival", f.startsAt, f.at(f.startsAt))])).toEqual(["committed"]);
    expect(await f.statuses([f.operation("lead-in", "arrival", f.startsAt, undefined, "lead-assignment")], "lead")).toEqual(["committed"]);
    const saved = { id: "in", kind: "arrival", actualAt: f.startsAt, jobReference: "BB-1042", siteZone: "Europe/Madrid", point: near,
      distanceMeters: Math.round(haversineMeters(near, { latitude: 0, longitude: 0 })), sharedDistanceMeters: 60, accuracyMeters: 12.5,
      fixedAt: f.startsAt + 1_000, sharedAt: null };
    expect(await f.list()).toEqual({ locations: [saved], page: { cursor: null, hasMore: false } } as never);

    const read = async () => (await (await f.request("foreman", "/visits/visit/log?locations=1", "GET")).json() as { data: unknown }).data;
    const unshared = await read();
    const [first, second] = await f.log();
    expect(Object.keys(first!)).toEqual(Object.keys(second!));
    expect(JSON.stringify(unshared)).not.toMatch(/ocation|istance/);
    const hints = f.hints.length;
    expect(await data(await f.decide("remove", "in"), removeAttendanceLocationRoute.output)).toEqual({ id: "in", location: null } as never);
    expect(f.hints).toHaveLength(hints);
    expect(await f.points()).toEqual([]);
    expect(JSON.stringify(await read())).toBe(JSON.stringify(unshared));

    // A lost answer: the same removal again, and a check-in that is sent again, change nothing.
    expect(await data(await f.decide("remove", "in"), removeAttendanceLocationRoute.output)).toEqual({ id: "in", location: null } as never);
    expect(await f.statuses([f.operation("in", "arrival", f.startsAt, f.at(f.startsAt))])).toEqual(["replayed"]);
    expect(await f.points()).toEqual([]);
    expect((await f.decide("share", "in")).status).toBe(404);
    // The stored receipt does not tell either whether there was a point to remove.
    await data(await f.decide("remove", "lead-in", "lead"), removeAttendanceLocationRoute.output);
    expect((await f.db.prepare("SELECT account_id FROM operation_receipts WHERE command = 'attendance_location_remove' ORDER BY 1").all()).results)
      .toEqual([{ account_id: "lead" }, { account_id: "worker" }]);
  } finally { f.db.close(); }
});

test("sharing gives the foreman the distance and never the point; erasing the point afterwards leaves the distance", async () => {
  const f = await presenceFixture();
  try {
    await f.statuses([f.operation("in", "arrival", f.startsAt, f.at(f.startsAt))]);
    const hints = f.hints.length;
    const shared = await data(await f.decide("share", "in"), shareAttendanceLocationRoute.output);
    expect(shared).toMatchObject({ id: "in", point: near, sharedAt: expect.any(Number) });
    expect(f.hints.slice(hints)).toEqual(["provider-job:job"]);
    expect(await data(await f.decide("share", "in", "worker", "share-again"), shareAttendanceLocationRoute.output)).toEqual(shared);
    const unflagged = await f.log("");
    expect(unflagged).toHaveLength(1);
    expect(unflagged[0]).not.toHaveProperty("sharedLocation");
    const [entry] = await f.log();
    expect(shared).toMatchObject({ distanceMeters: 56, sharedDistanceMeters: 60 });
    expect(entry).toEqual({ ...unflagged[0]!, sharedLocation: {
      distanceMeters: 60, accuracyMeters: 12.5, fixedAt: shared.fixedAt } } as never);
    expect(JSON.stringify(entry)).not.toMatch(/latitude|longitude|0\.000/);
    const customer = await (await f.request("foreman", "/visits/visit/log?view=customer&locations=1", "GET")).text();
    expect(customer).not.toMatch(/ocation|istance/);

    expect(await data(await f.decide("remove", "in"), removeAttendanceLocationRoute.output)).toEqual({ id: "in", location: { ...shared, point: null } });
    expect(await f.log()).toEqual([entry!]);
    expect((await f.list()).locations).toEqual([{ ...shared, point: null }]);
  } finally { f.db.close(); }
});

test("attendance is accepted whatever is wrong with its location", async () => {
  const f = await presenceFixture();
  try {
    const { maxAccuracyMeters, maxFixOffsetMs } = ATTENDANCE_LOCATION_POLICY;
    const captured = f.startsAt + 15;
    const left = [null, [0, 0], "here", { ...near }, f.at(0, { latitude: 91 }), f.at(captured, { accuracyMeters: -1 }), f.at(captured, { mocked: true }),
      f.at(0, { fixedAt: captured + maxFixOffsetMs + 1 }), f.at(0, { fixedAt: captured - maxFixOffsetMs - 1 }),
      f.at(captured, { accuracyMeters: maxAccuracyMeters + 0.1 })];
    const operations = left.map((location, index) => f.operation(`left-${index}`, "arrival", f.startsAt, location));
    // The first is accepted; later ones with their own time are duplicates, recorded for review.
    operations.forEach(({ payload }, index) => { payload.actualAt += index; });
    for (const part of [operations.slice(0, 5), operations.slice(5)]) expect(await f.statuses(part)).toEqual(part.map(() => "committed"));
    expect(await f.points()).toEqual([]);

    const edge = { accuracyMeters: maxAccuracyMeters, fixedAt: captured + 100 + maxFixOffsetMs };
    expect(await f.statuses([f.operation("edge", "arrival", f.startsAt + 100, f.at(0, edge))])).toEqual(["committed"]);
    expect(await f.db.prepare("SELECT review_state FROM attendance_events WHERE id = 'edge'").first("review_state")).toBe("needs_review");
    expect(await f.points()).toMatchObject([{ id: "edge" }]);
    await f.db.prepare("UPDATE jobs SET site_address = 'Elsewhere', site_pin = NULL").run();
    expect(await f.statuses([f.operation("out", "departure", f.startsAt + minute, f.at(f.startsAt + minute))])).toEqual(["committed"]);
    expect(await f.points()).toMatchObject([{ id: "edge" }]);
  } finally { f.db.close(); }
});

test("the first location sent with an event stays, and eight of them fit one sync", async () => {
  const f = await presenceFixture();
  try {
    const first = f.operation("in", "arrival", f.startsAt, f.at(f.startsAt));
    const other = { ...first, payload: { ...first.payload, location: f.at(f.startsAt, { latitude: 1 }) } };
    expect(await f.statuses([first, other, { ...other, operationId: "other-op" }])).toEqual(["committed", "replayed", "unchanged"]);
    expect(await f.points()).toMatchObject([{ id: "in", latitude: near.latitude }]);
    const before = f.db.calls.prepare;
    const many = Array.from({ length: syncLimits.operations }, (_, i) => f.operation(`more-${i}`, "arrival", f.startsAt + 1 + i, f.at(f.startsAt)));
    expect(await f.statuses(many)).toEqual(many.map(() => "committed"));
    expect(f.db.calls.prepare - before).toBeLessThanOrEqual(7 * syncLimits.operations + 3);
    expect(await f.points()).toHaveLength(1 + syncLimits.operations);
    const receipts = await f.db.prepare("SELECT input_hash FROM operation_receipts WHERE operation_id = 'in-op'").first("input_hash");
    const bare = await presenceFixture();
    try {
      await bare.statuses([{ ...first, payload: { ...first.payload, location: undefined } }]);
      expect(await bare.db.prepare("SELECT input_hash FROM operation_receipts WHERE operation_id = 'in-op'").first("input_hash")).toBe(receipts);
    } finally { bare.db.close(); }
  } finally { f.db.close(); }
});

test("the distance is taken from the job's own pin at receipt", async () => {
  const f = await presenceFixture();
  try {
    await f.statuses([f.operation("in", "arrival", f.startsAt, f.at(f.startsAt))]);
    const [arrival] = await f.points();
    await f.db.prepare("UPDATE jobs SET state = 'closed', closed_at = ?").bind(Date.now()).run();
    await f.db.prepare(`UPDATE places SET normalized_address = 'Moved', address_revision = 1, pin = '{"latitude":10,"longitude":10}'`).run();
    await f.statuses([f.operation("out", "departure", f.startsAt + minute, f.at(f.startsAt + minute))]);
    expect(await f.points()).toEqual([arrival, { ...arrival, id: "out" }]);
  } finally { f.db.close(); }
});

test("only the account that saved a location reaches it, also after leaving the business", async () => {
  const f = await presenceFixture();
  try {
    await f.statuses([f.operation("in", "arrival", f.startsAt, f.at(f.startsAt)), f.operation("out", "departure", f.startsAt + minute, f.at(f.startsAt + minute))]);
    for (const person of ["lead", "foreman", "customer"] as const) {
      expect((await f.list(person)).locations).toEqual([]);
      for (const action of ["share", "remove"] as const) expect((await f.decide(action, "in", person)).status).toBe(404);
    }
    expect((await f.decide("remove", "missing")).status).toBe(404);
    expect(await f.points()).toHaveLength(2);

    await f.db.batch([
      f.db.prepare("UPDATE membership_roles SET revoked_at = ?, revoked_by = 'foreman' WHERE id = 'worker-grant'").bind(Date.now()),
      f.db.prepare("UPDATE memberships SET state = 'revoked' WHERE id = 'worker-member'"),
    ]);
    expect((await f.list()).locations.map(({ id }) => id)).toEqual(["out", "in"] as never);
    await data(await f.decide("share", "in"), shareAttendanceLocationRoute.output);
    await data(await f.decide("remove", "out"), removeAttendanceLocationRoute.output);
    expect((await f.log()).map(({ sharedLocation }) => sharedLocation !== undefined)).toEqual([false, true]);
  } finally { f.db.close(); }
});

test("assisted attendance never carries a location", async () => {
  const f = await presenceFixture();
  try {
    const assisted = { ...capture("assisted", "arrival", f.startsAt), source: "assisted", location: f.at(f.startsAt) };
    expect((await f.request("foreman", "/assignments/assignment/attendance", "POST", { operationId: "op", payload: assisted }, "op")).status).toBe(422);
    expect((await f.request("worker", "/sync", "POST", { contextId: "worker-context", cursor: null, operations: [
      { kind: "attendance", operationId: "op", payload: { ...assisted, assignmentId: "assignment" } }] })).status).toBe(422);
    expect(await f.points()).toEqual([]);
  } finally { f.db.close(); }
});

test("saved locations are read fifty at a time, newest first", async () => {
  const f = await presenceFixture();
  try {
    await f.db.batch([
      f.db.prepare(`INSERT INTO attendance_events (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at, review_state, reason_code)
        SELECT 'e-' || value, 'assignment', 'worker', 'arrival', 'self', 1, 1, 1, 'needs_review', 'duplicate_event' FROM json_each(?)`)
        .bind(JSON.stringify(Array.from({ length: 51 }, (_, index) => 100 + index))),
      f.db.prepare(`INSERT INTO attendance_locations (event_id, account_id, latitude, longitude, accuracy_meters, fixed_at, distance_meters)
        SELECT id, actor_id, 0, 0, 1, 1, 1 FROM attendance_events`),
    ]);
    const page = await f.list();
    expect(page.locations.map(({ id }) => String(id))).toEqual(Array.from({ length: 50 }, (_, index) => `e-${150 - index}`));
    expect(page.page.hasMore).toBe(true);
    expect(await f.list("worker", page.page.cursor!)).toMatchObject({ locations: [{ id: "e-100" }], page: { hasMore: false, cursor: null } });
  } finally { f.db.close(); }
});

test("a shared distance is rounded to ten metres below a kilometre and to a hundred from there", async () => {
  const f = await presenceFixture();
  try {
    const rounded = [[0, 0], [4, 0], [5, 10], [994, 990], [995, 1000], [999, 1000], [1000, 1000], [1049, 1000], [1050, 1100], [123_456, 123_500]] as const;
    await f.db.batch([
      ...rounded.flatMap(([exact], index) => [
        f.db.prepare(`INSERT INTO attendance_events (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at, review_state, reason_code)
          VALUES (?, 'assignment', 'worker', 'arrival', 'self', ?, 1, 1, 'needs_review', 'duplicate_event')`).bind(`e-${index}`, 100 - index),
        f.db.prepare(`INSERT INTO attendance_locations (event_id, account_id, latitude, longitude, accuracy_meters, fixed_at, distance_meters)
          VALUES (?, 'worker', 0, 0, 1, ?, ?)`).bind(`e-${index}`, 100 - index, exact),
      ]),
      f.db.prepare("UPDATE attendance_locations SET shared_at = 200"),
    ]);
    expect((await f.list()).locations.map(({ distanceMeters, sharedDistanceMeters }) => [distanceMeters, sharedDistanceMeters]))
      .toEqual(rounded.map((pair) => [...pair]));
    expect((await f.log()).map(({ sharedLocation }) => sharedLocation?.distanceMeters)).toEqual(rounded.map(([, shown]) => shown));
  } finally { f.db.close(); }
});

test("progress links only ready photos for the named worker and remains private until deliberately shared", async () => {
  const f = await fieldFixture();
  try {
    await data(await f.command("attendance", "lead-on-site", capture("lead-arrival", "arrival", f.startsAt), "lead", "lead-assignment"),
      recordAttendanceRoute.output);
    await f.db.batch([
      f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, actor_id, kind, at)
        VALUES ('start', 'visit', 'foreman', 'work_started', ?)`).bind(f.startsAt + minute),
      f.db.prepare(`INSERT INTO media_stages (id, context_id, caller, parent_scope_id, created_at, expires_at)
        VALUES ('stage', 'lead-context', 'progress', 'lead-assignment', ?, ?)`).bind(f.startsAt + minute, f.endsAt),
      f.db.prepare(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, state, etag, retention_class, delete_after)
        VALUES ('ready-photo', 'stage', 'object-ready', 'image/jpeg', 1024, 'ready', 'etag', 'unlinked', ?),
          ('unverified-photo', 'stage', 'object-unverified', 'image/jpeg', 2048, 'uploading', NULL, 'unlinked', ?)`).bind(f.endsAt, f.endsAt),
    ]);
    const photo = { id: "photo-stamp", attachmentId: "ready-photo", capturedAt: f.startsAt + 2 * minute,
      caption: { language: "es", text: "Listo" } };
    const command = (id: string, payload: unknown) => f.command("progress", id, payload, "lead", "lead-assignment");
    expect((await command("mixed", { photos: [photo, { ...photo, id: "bad-stamp", attachmentId: "unverified-photo" }] })).status).toBe(422);
    expect((await f.command("progress", "foreign-photo", { photos: [photo] }, "worker", "lead-assignment")).status).toBe(404);
    expect((await command("dated", { photos: [photo] })).status).toBe(422);
    await f.db.prepare("UPDATE attachments SET delete_after = NULL").run();
    const result = await data(await command("private-photo", { photos: [photo] }), recordAssignmentProgressRoute.output);
    expect(result).toMatchObject({ assignmentId: "lead-assignment",
      receipts: [{ id: "photo-stamp", attachmentId: "ready-photo", receivedAt: expect.any(Number) }] });
    expect(await data(await command("private-photo", { photos: [photo] }), recordAssignmentProgressRoute.output)).toEqual(result);
    expect(await f.db.prepare(`SELECT (SELECT count(*) FROM shift_evidence) AS links,
      (SELECT count(*) FROM visit_activity_events WHERE kind = 'progress_photo') AS photos,
      (SELECT count(*) FROM operation_receipts WHERE command = 'assignment_progress') AS receipts`).first()).toEqual({ links: 1, photos: 1, receipts: 1 });
    const log = await data(await f.request("foreman", "/visits/visit/log", "GET"), getVisitLogRoute.output);
    if (log.view !== "all") throw new Error("Expected private log");
    expect(log.stamps.find(({ kind }) => kind === "progress_photo")).toMatchObject({ shiftId: "shift", actorName: "Lucía Martín", capturedAt: photo.capturedAt,
      photo: { attachmentId: "ready-photo", availability: "available" }, caption: { original: photo.caption }, customerUpdateId: null,
      canShareWithCustomer: true });
    const preview = await data(await f.request("foreman", "/visits/visit/log?view=customer", "GET"), getVisitLogRoute.output);
    expect(JSON.stringify(preview)).not.toMatch(/ready-photo|Listo/);
  } finally { f.db.close(); }
});

test("sync links each eligible photo once and returns an exact receipt, rejection or replay per activity", async () => {
  const f = await fieldFixture();
  try {
    await data(await f.command("attendance", "lead-arrival-op", capture("lead-arrival", "arrival", f.startsAt),
      "lead", "lead-assignment"), recordAttendanceRoute.output);
    await f.db.batch([
      f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, actor_id, kind, at)
        VALUES ('start', 'visit', 'foreman', 'work_started', ?)`).bind(f.startsAt + minute),
      f.db.prepare(`INSERT INTO media_stages (id, context_id, caller, parent_scope_id, created_at, expires_at)
        VALUES ('mine', 'lead-context', 'progress', 'lead-assignment', ?, ?),
          ('other-stage', 'worker-context', 'progress', 'assignment', ?, ?)`)
        .bind(f.startsAt + minute, f.endsAt, f.startsAt + minute, f.endsAt),
      f.db.prepare(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, state, etag, retention_class)
        VALUES ('ready', 'mine', 'obj-ready', 'image/jpeg', 1024, 'ready', 'etag', 'unlinked'),
          ('pending', 'mine', 'obj-pending', 'image/jpeg', 1024, 'uploading', NULL, 'unlinked'),
          ('other', 'other-stage', 'obj-other', 'image/jpeg', 1024, 'ready', 'etag', 'unlinked')`),
    ]);
    const capturedAt = f.startsAt + 2 * minute;
    const ready = { activityId: "photo-ready", attachmentId: "ready", capturedAt, caption: { language: "es", text: "Listo" } };
    const pending = { activityId: "photo-pending", attachmentId: "pending", capturedAt };
    const other = { activityId: "photo-other", attachmentId: "other", capturedAt };
    const operation = { kind: "attachment_link", operationId: "offline-photos", payload: { assignmentId: "lead-assignment",
      photos: [pending, ready, other] } };
    const denied = await data(await f.sync(null, [operation]), syncRoute.output);
    expect(denied.outcomes[0]).toMatchObject({ status: "rejected", error: { code: "NOT_FOUND" }, photoOutcomes:
      [pending, ready, other].map(({ activityId }) => ({ activityId, status: "rejected", error: { code: "NOT_FOUND" } })) });

    const page = await data(await f.sync(null, [operation, operation], "lead"), syncRoute.output);
    const [committed, replayed] = page.outcomes;
    expect(committed).toMatchObject({ operationId: operation.operationId, status: "committed", resultRef: operation.operationId, photoOutcomes: [
      { activityId: pending.activityId, status: "rejected", error: { code: "VALIDATION_FAILED" } },
      { activityId: ready.activityId, status: "committed", receivedAt: expect.any(Number) },
      { activityId: other.activityId, status: "rejected", error: { code: "VALIDATION_FAILED" } },
    ] });
    const receipt = committed?.photoOutcomes?.[1];
    if (!receipt || receipt.status === "rejected") throw new Error("Missing committed photo");
    expect(replayed).toEqual({ ...committed, status: "replayed", photoOutcomes: [
      committed?.photoOutcomes?.[0], { ...receipt, status: "replayed" }, committed?.photoOutcomes?.[2],
    ] });
    const { activityId, ...fields } = ready;
    const online = await data(await f.command("progress", "online-same-photo", { photos: [{ id: activityId, ...fields }] },
      "lead", "lead-assignment"), recordAssignmentProgressRoute.output);
    expect(online.receipts).toEqual([{ id: activityId, attachmentId: ready.attachmentId, receivedAt: receipt.receivedAt }]);
    const changed = { ...operation, payload: { ...operation.payload, photos: [{ ...ready, capturedAt: ready.capturedAt + 1 }] } };
    const consumed = { ...operation, operationId: "new-id-same-photo", payload: { ...operation.payload, photos: [ready] } };
    const conflictingId = { ...changed, operationId: "new-id-changed-photo" };
    const reconciliation = await data(await f.sync(page.cursor, [changed, consumed, conflictingId], "lead"), syncRoute.output);
    expect(reconciliation.outcomes).toMatchObject([
      { status: "rejected", error: { code: "OPERATION_ID_REUSED" }, photoOutcomes: [{ activityId, status: "rejected" }] },
      { status: "unchanged", photoOutcomes: [{ activityId, status: "replayed", receivedAt: receipt.receivedAt }] },
      { status: "rejected", error: { code: "VALIDATION_FAILED" }, photoOutcomes: [{ activityId, status: "rejected" }] },
    ]);
    await f.db.batch([
      f.db.prepare("UPDATE attachments SET state = 'verifying' WHERE id = 'pending'"),
      f.db.prepare("UPDATE attachments SET state = 'ready', etag = 'etag' WHERE id = 'pending'"),
    ]);
    const retry = { ...operation, operationId: "retry-pending", payload: { ...operation.payload, photos: [pending] } };
    const reconciled = await data(await f.sync(reconciliation.cursor, [operation, retry], "lead"), syncRoute.output);
    expect(reconciled.outcomes).toMatchObject([
      { status: "replayed", photoOutcomes: [{ status: "rejected" }, { status: "replayed" }, { status: "rejected" }] },
      { status: "committed", photoOutcomes: [{ activityId: pending.activityId, status: "committed", receivedAt: expect.any(Number) }] },
    ]);
    const log = await data(await f.request("foreman", "/visits/visit/log", "GET"), getVisitLogRoute.output);
    if (log.view !== "all") throw new Error("Expected private log");
    expect(log.stamps.filter(({ kind }) => kind === "progress_photo")).toMatchObject([
      { id: expect.any(String), shiftId: "shift" }, { id: expect.any(String), shiftId: "shift" },
    ]);
    const preview = await data(await f.request("foreman", "/visits/visit/log?view=customer", "GET"), getVisitLogRoute.output);
    expect(JSON.stringify(preview)).not.toMatch(/photo-ready|photo-pending|Listo/);
    expect(await f.db.prepare(`SELECT (SELECT count(*) FROM shift_evidence) AS links,
      (SELECT count(*) FROM visit_activity_events WHERE kind = 'progress_photo') AS photos,
      (SELECT count(*) FROM operation_receipts WHERE command = 'assignment_progress') AS receipts`).first())
      .toEqual({ links: 2, photos: 2, receipts: 2 });
  } finally { f.db.close(); }
});

test("eight five-photo operations fit a single sync batch and cannot exceed the six-photo shift cap", async () => {
  const f = await fieldFixture();
  try {
    await data(await f.command("attendance", "lead-arrival-op", capture("lead-arrival", "arrival", f.startsAt),
      "lead", "lead-assignment"), recordAttendanceRoute.output);
    await f.db.batch([
      f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, actor_id, kind, at)
        VALUES ('start', 'visit', 'foreman', 'work_started', ?)`).bind(f.startsAt + minute),
      f.db.prepare(`INSERT INTO media_stages VALUES ('mine', 'lead-context', 'progress', 'lead-assignment', ?, ?)`)
        .bind(f.startsAt + minute, f.endsAt),
      f.db.prepare(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, state, etag, retention_class)
        SELECT 'photo-' || value, 'mine', 'object-' || value, 'image/jpeg', 1024, 'ready', 'etag', 'unlinked' FROM json_each(?)`)
        .bind(JSON.stringify(Array.from({ length: syncProgressPhotoLimit * syncLimits.operations }, (_, index) => index))),
    ]);
    const operations = Array.from({ length: syncLimits.operations }, (_, i) => ({
      operationId: `op-${i}`, kind: "attachment_link",
      payload: { assignmentId: "lead-assignment", photos: Array.from({ length: syncProgressPhotoLimit }, (_, j) => {
        const slot = i * syncProgressPhotoLimit + j;
        return { activityId: `activity-${slot}`, attachmentId: `photo-${slot}`, capturedAt: f.startsAt + 2 * minute };
      }) },
    }));
    const before = { ...f.db.calls };
    const page = await data(await f.sync(null, operations, "lead"), syncRoute.output);
    expect(f.db.calls.prepare - before.prepare).toBeLessThanOrEqual(7 * syncLimits.operations + 3);
    expect(page.outcomes.flatMap(({ photoOutcomes }) => photoOutcomes ?? []).map(({ status }) => status)).toEqual([
      ...Array<string>(6).fill("committed"), ...Array<string>(syncProgressPhotoLimit * syncLimits.operations - 6).fill("rejected"),
    ]);
    expect(await f.db.prepare("SELECT count(*) AS links FROM shift_evidence").first()).toEqual({ links: 6 });
    const first = operations[0]!;
    const invalidPayloads = [
      { assignmentId: "lead-assignment", attachmentIds: ["photo-0"] },
      { ...first.payload, photos: [...first.payload.photos, { activityId: "extra", attachmentId: "extra", capturedAt: f.startsAt }] },
    ];
    for (const payload of invalidPayloads) {
      const rejected = await f.request("lead", "/sync", "POST", { contextId: "lead-context", cursor: page.cursor,
        operations: [{ ...first, payload }] });
      expect(rejected.status).toBe(422);
    }
  } finally { f.db.close(); }
});
