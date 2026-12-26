import { afterAll, expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPlatformProxy } from "wrangler";
import {
  cachedAssignmentBriefingSchema, customerLiveVisitSchema, foremanVisitControlSchema, getHomeRoute, getJobRoute, getJobsRoute, listShiftsRoute,
  operationIdHeader, resultSchema, syncRoute,
} from "@plannearby/api-contract";
import type { SyncPage, SyncRequest } from "@plannearby/api-contract";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { randomToken } from "../src/modules/auth/crypto";
import { hashSessionCredential } from "../src/modules/auth/session";
import type { LivePositionDelivery } from "../src/realtime/live-topic";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";
// The phone decides which shift the worker's Now shows and how far it is; that rule is tested here on what the API answers.
import { currentShift, nowProgress } from "../../mobile/src/screens/w-01/progress";

const origin = "https://plannearby.test";
const now = Date.parse("2026-11-24T08:00:00Z");
const minute = 60_000;
const start = now - minute;
const end = now + 60 * minute;
const roles = { customer: "customer", outside: "customer", foreman: "foreman", worker: "worker", helper: "worker", candidate: "worker", admin: "provider_admin" } as const;
type Actor = keyof typeof roles;

async function fixture(target?: D1Database & Pick<TestD1, "calls" | "close">) {
  const db = target ?? await createTestD1();
  const app = createApp().onError((error) => { throw error; });
  const topics: string[] = [];
  const positions: LivePositionDelivery[][] = [];
  const wakes: (readonly string[])[] = [];
  const env = {
    DB: db,
    SYNC_CURSOR_HMAC_KEY: "field-live-test-cursor-key-with-more-than-32-bytes",
    LIVE: { getByName: () => ({
      async publishInvalidation(name: string) { topics.push(name); },
      async publishPosition(deliveries: LivePositionDelivery[]) { positions.push(structuredClone(deliveries)); },
    }) },
    EFFECTS: { async send({ workKeys }: { workKeys: readonly string[] }) { wakes.push(workKeys); } },
  } as unknown as Bindings;
  const execution = { waitUntil() {}, passThroughOnException() {} };
  const credentials = await Promise.all((Object.keys(roles) as Actor[]).map(async (actor) => {
    const token = randomToken();
    return { actor, token, digest: await hashSessionCredential(token) };
  }));
  try {
    await db.batch([
      db.prepare("INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES ('area', 'Area', 'Europe/Madrid', '[0]')"),
      db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
        VALUES ('business', 'Provider', 'Provider', 'provider@example.test', 'area', 'approved')`),
      ...credentials.flatMap(({ actor, digest }) => {
        const role = roles[actor];
        return [
          db.prepare("INSERT INTO accounts (id, email_normalized, display_name, verified_at, setup_at, state) VALUES (?, ?, ?, 1, 1, 'active')")
            .bind(actor, `${actor}@example.test`, `${actor} name`),
          ...(role === "customer" ? [db.prepare("INSERT INTO account_contexts (id, account_id, role) VALUES (?, ?, 'customer')")
            .bind(`${actor}-context`, actor)] : [
            db.prepare("INSERT INTO memberships VALUES (?, 'business', ?, 'active')").bind(`${actor}-member`, actor),
            db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
              VALUES (?, ?, 'business', ?, ?, 1)`).bind(`${actor}-role`, `${actor}-member`, actor, role),
            db.prepare("INSERT INTO account_contexts VALUES (?, ?, ?, 'business', ?)").bind(`${actor}-context`, actor, role, `${actor}-role`),
          ]),
          db.prepare(`INSERT INTO sessions (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at)
            VALUES (?, ?, ?, ?, 'device', 1, ?)`).bind(`${actor}-session`, actor, digest, `${actor}-context`, end + minute),
        ];
      }),
      db.prepare(`INSERT INTO business_grants (id, business_id, membership_id, capability, issuer_id, valid_from)
        VALUES ('manage', 'business', 'admin-member', 'membership_admin', 'admin', 1)`),
      db.prepare("INSERT INTO member_languages VALUES ('worker-member', 'es')"),
      db.prepare(`INSERT INTO places (id, owner_id, alias, normalized_address, state)
        VALUES ('place', 'customer', 'Villa', 'Private address', 'pending_location')`),
      db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'customer', 1, 1)"),
      db.prepare(`UPDATE places SET state = 'active', named_approver_id = 'customer',
        pin = '{"latitude":12,"longitude":34}' WHERE id = 'place'`),
      db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
        VALUES ('approved', 'place', 'customer', 'approve', 'customer', 1)`),
      db.prepare(`INSERT INTO jobs (id, reference, business_id, place_id, requester_id, accountable_foreman_membership_id, trade, origin, state)
        VALUES ('job', 'BB-1', 'business', 'place', 'customer', 'foreman-member', 'carpentry', 'plannearby', 'open')`),
      db.prepare(`INSERT INTO requests (job_id, original_text, original_language, arrival_arrangement, safe_note, submitted_at)
        VALUES ('job', 'Private request', 'es', 'requester', 'Private arrival note', 2)`),
      db.prepare("INSERT INTO visits (id, job_id, kind, state) VALUES ('visit', 'job', 'work', 'booked')"),
      db.prepare(`INSERT INTO visit_windows (id, visit_id, starts_at, ends_at, expires_at, provider_authorized, proposed_at, proposed_by,
        confirmed_at, confirmed_by, state) VALUES ('window', 'visit', ?, ?, ?, 1, 1, 'foreman', 2, 'customer', 'confirmed')`)
        .bind(start, end, start - minute),
      db.prepare(`INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state)
        VALUES ('shift', 'visit', ?, ?, 'carpentry', 'es', 'planned')`).bind(start, end),
      db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('lead', 'shift', 1, 1), ('second', 'shift', 2, 0)"),
      db.prepare(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
        VALUES ('assignment', 'lead', 'worker-member', 'ordinary', 'confirmed', 'foreman', 3, ?, ?),
          ('second-assignment', 'second', 'helper-member', 'ordinary', 'confirmed', 'foreman', 3, ?, ?)`)
        .bind(start, end, start, end),
      db.prepare(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at,
        starts_at, ends_at, dropped_at, dropout_reported_by, dropout_source, dropout_reason) VALUES
        ('old-assignment', 'lead', 'candidate-member', 'ordinary', 'dropped', 'foreman', 2, ?, ?, 3, 'candidate', 'self', 'transport')`).bind(start, end),
      db.prepare(`INSERT INTO customer_updates (id, visit_id, actor_id, kind, recorded_at)
        VALUES ('crew-confirmed', 'visit', 'foreman', 'crew_confirmed', 4)`),
      db.prepare("INSERT INTO chat_threads (id, job_id, audience, write_state) VALUES ('job-thread', 'job', 'job', 'open'), ('worker-chat', 'job', 'crew', 'open')"),
      db.prepare("INSERT INTO chat_members (thread_id, context_id, can_send, visible_from) VALUES ('job-thread', 'customer-context', 1, 1), ('worker-chat', 'customer-context', 0, 1)"),
    ]);
  } catch (error) {
    db.close();
    throw error;
  }
  async function call(actor: Actor, path: string, body?: { operationId: string; payload: unknown; expectedRevision?: number } | SyncRequest) {
    const { batch, query } = db.calls;
    const response = await app.request(`${origin}/api/v1${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${credentials.find(({ actor: id }) => id === actor)!.token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(body && "operationId" in body ? { [operationIdHeader]: body.operationId } : {}),
      },
      body: body && JSON.stringify(body),
    }, env, execution);
    expect(db.calls.batch - batch).toBe(body ? 1 : 0);
    expect(db.calls.query - query).toBe(body ? 0 : 1);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    return { status: response.status, body: await response.json() };
  }
  async function rawCall(actor: Actor | null, method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, operationId?: string) {
    const response = await app.request(`${origin}/api/v1${path}`, {
      method,
      headers: {
        ...(actor ? { Authorization: `Bearer ${credentials.find(({ actor: id }) => id === actor)!.token}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(operationId ? { [operationIdHeader]: operationId } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }, env, execution);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    return { status: response.status, body: await response.json() };
  }
  async function sync(actor: Actor, cursor: string | null = null) {
    const response = await call(actor, "/sync", { contextId: `${actor}-context`, cursor, operations: [] });
    expect(response.status).toBe(200);
    const result = resultSchema(syncRoute.output).parse(response.body);
    if (!result.ok) throw new Error(`Sync failed: ${result.error.code}`);
    return result.data;
  }
  // One point costs one statement and at most one Durable Object call.
  async function ping(actor: Actor, latitude = 12.01) {
    const query = db.calls.query, published = positions.length;
    const response = await rawCall(actor, "PUT", locationPath, { latitude, longitude: 34.01 });
    expect(positions.length - published).toBe(response.status === 200 ? 1 : 0);
    expect(db.calls.query - query).toBe(response.status === 200 ? 1 : 2);
    return { status: response.status, deliveries: response.status === 200 ? positions.at(-1)! : [] };
  }
  async function setOff(actor: Actor, assignment: string, expectedAudience: "crew_only" | "crew_and_customer") {
    const at = Date.now(), id = `${assignment}-departed-${at}`;
    const response = await rawCall(actor, "POST", `/assignments/${assignment}/depart`,
      { operationId: id, payload: { id, band: { startsAt: at + minute, endsAt: at + 10 * minute }, expectedAudience } }, id);
    expect(response.status).toBe(200);
  }
  async function map(actor: "customer" | "foreman") {
    const response = await rawCall(actor, "GET", livePath);
    return actor === "customer" ? customerLiveVisitSchema.parse(response.body.data).arrivalMap
      : foremanVisitControlSchema.parse(response.body.data).arrivalMap;
  }
  const rows = async () => (await db.prepare("SELECT account_id FROM visit_live_locations ORDER BY account_id").all<{ account_id: string }>())
    .results.map(({ account_id }) => account_id);
  const dropout = (actor: Actor, assignment: string) => rawCall(actor, "POST", `/assignments/${assignment}/dropout`,
    { operationId: `drop-${assignment}`, payload: { source: "self" } }, `drop-${assignment}`);
  const revokeRole = (actor: Actor) => rawCall("admin", "POST", `/members/${actor}-member/revoke`,
    { operationId: `revoke-${actor}`, payload: { roleGrantId: `${actor}-role` } }, `revoke-${actor}`);
  return { db, env, call, rawCall, sync, wakes, topics, positions, ping, setOff, map, rows, dropout, revokeRole };
}

const updatePath = "/visits/visit/updates";
const workPath = "/visits/visit/start-work";
const livePath = "/visits/visit/live";
const locationPath = "/visits/visit/live-location";
const safetyPath = "/safety/instruction";
const briefingPath = "/assignments/assignment/briefing";
const operation = (operationId: string, payload: unknown, expectedRevision?: number) => ({ operationId, payload, expectedRevision });

test("live arrival corrections append and customer read never contains private roster or attendance", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  try {
    await f.db.prepare(`INSERT INTO attendance_events (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at,
      review_state, reason_code) VALUES ('private-attendance-id', 'assignment', 'worker', 'arrival', 'self', ?, ?, ?, 'needs_review', 'disputed')`)
      .bind(now, now, now).run();
    const band = { startsAt: now + 5 * minute, endsAt: now + 10 * minute };
    const original = operation("publish-estimate", { id: "estimate", kind: "on_the_way", band }, 0);
    expect((await f.call("helper", updatePath, original)).status).toBe(404);
    expect((await f.call("worker", updatePath, original)).body).toMatchObject({ data: { revision: 1, update: { id: "estimate", band } } });
    const revised = { startsAt: now + 10 * minute, endsAt: now + 17 * minute };
    const correction = operation("correct-estimate", { id: "corrected", kind: "arrival_revised", correctsId: "estimate", band: revised }, 1);
    expect((await f.call("foreman", updatePath, correction)).body).toMatchObject({ data: { revision: 2, update: { correctsId: "estimate", band: revised } } });
    expect((await f.call("foreman", updatePath, correction)).status).toBe(200);
    expect((await f.call("foreman", updatePath,
      operation("stale-estimate", { id: "stale", kind: "arrival_withdrawn", correctsId: "estimate" }, 2))).status).toBe(409);
    expect((await f.call("foreman", updatePath,
      operation("photo", { id: "photo", kind: "photo", attachmentId: "arbitrary" }, 2))).status).toBe(422);
    expect((await f.call("outside", livePath)).status).toBe(404);
    await f.db.prepare(`INSERT INTO account_preferences (account_id, display_zone, two_clock) VALUES ('customer', 'Europe/London', 1)`).run();
    const customer = customerLiveVisitSchema.parse((await f.call("customer", livePath)).body.data);
    expect(customer.confirmedCrewNames).toEqual(["helper name", "worker name"]);
    expect(customer.siteZone).toBe("Europe/Madrid");
    expect(customer).not.toHaveProperty("customerZone");
    expect(customer.jobThreadId).toBe("job-thread");
    expect(customer.window).toEqual({ id: "window", startsAt: start, endsAt: end });
    expect(customer.live.arrival).toMatchObject({ kind: "arrival_revised", band: revised });
    expect(customer.moments.map(({ id }) => id)).toEqual(["estimate", "corrected", "crew-confirmed"]);
    expect(JSON.stringify(customer)).not.toMatch(/latitude|longitude|candidate name|transport|private-attendance-id|Private address|Private arrival note|assignment/i);
    clock.mockReturnValue(revised.endsAt);
    expect((await f.call("customer", livePath)).body).toMatchObject({ data: { live: { status: null, arrival: null } } });
    clock.mockReturnValue(now);
    const control = foremanVisitControlSchema.parse((await f.call("foreman", livePath)).body.data);
    expect(control.customerZone).toBe("Europe/London");
    await f.db.prepare("UPDATE account_preferences SET two_clock = 0 WHERE account_id = 'customer'").run();
    expect((await f.call("foreman", livePath)).body).toMatchObject({ data: { customerZone: null } });
    expect(control.crew.find(({ assignmentId }) => assignmentId === "assignment")?.attendance.hasPendingReview).toBe(true);
    const withdrawal = operation("withdraw-estimate", { id: "withdrawn", kind: "arrival_withdrawn", correctsId: "corrected" }, 2);
    expect((await f.call("foreman", updatePath, withdrawal)).body).toMatchObject({ data: { revision: 3,
      customerPreview: { live: { step: "confirmed", arrival: null } } } });
    expect(f.topics).toEqual(Array.from({ length: 3 }, () => ["customer-visit:visit", "provider-job:job"]).flat());
    expect(f.wakes.map((keys) => keys.length)).toEqual([1, 1, 1]);
    const notices = await f.db.prepare(`SELECT n.context_id, n.link_token, t.kind, t.resource_id FROM notifications n
      JOIN link_targets t ON t.token = n.link_token ORDER BY n.event_key`).all();
    expect(notices.results).toHaveLength(3);
    expect(new Set(notices.results.map((row) => row.link_token)).size).toBe(1);
    for (const notice of notices.results) expect(notice).toMatchObject({ context_id: "customer-context", kind: "visit_live", resource_id: "visit" });
    expect((await f.db.prepare("SELECT DISTINCT kind FROM sync_changes WHERE partition_key = 'customer-context'").all()).results)
      .toEqual([{ kind: "notification" }]);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("a live visit says on request what its reader may do to it, exactly as the visit times page does", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(start - 30 * minute);
  try {
    await f.db.batch([
      f.db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'outside', 1, 1)"),
      f.db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
        VALUES ('outside-view', 'place', 'outside', 'view', 'customer', 1)`),
    ]);
    const reads = async (actor: "customer" | "outside", canCancelFeeFree: boolean, canRequestReschedule: boolean) => {
      const actions = { canCancelFeeFree, canRequestReschedule };
      expect(customerLiveVisitSchema.parse((await f.call(actor, `${livePath}?include=actions`)).body.data).actions).toEqual(actions);
      expect((await f.call(actor, "/jobs/job/windows")).body).toMatchObject({ data: { visits: [{ actions }] } });
    };
    await reads("customer", true, true);
    await reads("outside", false, false);
    // Installed apps do not ask, and refuse a visit with a key they do not know.
    expect((await f.call("customer", livePath)).body.data).not.toHaveProperty("actions");
    expect(foremanVisitControlSchema.parse((await f.call("foreman", `${livePath}?include=actions`)).body.data)).not.toHaveProperty("actions");
    expect((await f.call("customer", "/visits/visit/request-reschedule",
      operation("ask", { id: "request", bookedWindowId: "window" }, 0))).status).toBe(200);
    await reads("customer", true, false);
    clock.mockReturnValue(start);
    await reads("customer", false, false);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("work start and resume require the active version's human teach-back and named acknowledgement", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  try {
    await f.db.batch([
      f.db.prepare(`INSERT INTO safety_holds (id, assignment_id, kind, state) VALUES ('initial-hold', 'assignment', 'briefing', 'active')`),
      f.db.prepare(`INSERT INTO attendance_events (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at, review_state)
        VALUES ('private-checkin', 'assignment', 'worker', 'arrival', 'self', ?, ?, ?, 'accepted')`).bind(start, start, start),
      f.db.prepare(`INSERT INTO customer_updates (id, visit_id, kind, occurred_at, recorded_at) VALUES ('crew-on-site', 'visit', 'on_site', ?, ?)`)
        .bind(start, start),
    ]);
    const startWork = operation("start-work", { id: "work-start", bookedWindowId: "window" }, 0);
    const instruction = { language: "es", text: "Brief the crew about the restricted doorway." };
    const issue = (id: string, expectedVersionId: string | null) => f.call("foreman", `${safetyPath}/issue`,
      operation(`issue-${id}`, { id, assignmentId: "assignment", expectedVersionId, original: instruction }));
    const teach = (id: string, versionId: string, progress: { language?: string; passed?: boolean } = {}) => f.call("foreman", `${safetyPath}/teach-back`,
      operation(`teach-${id}`, { id, versionId, language: progress.language ?? "es",
        outcome: progress.passed === false ? "not_understood" : "passed",
        checklist: { hazard: true, control: true, response: progress.passed !== false } }));
    const acknowledge = (actor: Actor, id: string, versionId: string, teachBackId: string) => f.call(actor, `${safetyPath}/acknowledge`,
      operation(id, { versionId, teachBackId }));
    expect((await f.call("foreman", workPath, startWork)).status).toBe(409);
    expect((await issue("v1", null)).body).toMatchObject({ data: { version: { no: 1 }, state: "awaiting_teach_back", holds: [{ state: "active" }] } });
    expect((await f.call("customer", safetyPath)).status).toBe(404);
    expect((await f.call("helper", briefingPath)).status).toBe(404);
    expect((await f.call("worker", briefingPath)).body).toMatchObject({ data: { shift: { id: "assignment" }, instruction: { version: { id: "v1" } } } });
    expect((await acknowledge("worker", "ack-v1", "v1", "proof-v1")).status).toBe(409);
    expect((await teach("wrong-language", "v1", { language: "fr" })).status).toBe(409);
    expect((await teach("a-failed", "v1", { passed: false })).body).toMatchObject({ data: { state: "awaiting_teach_back" } });
    expect((await acknowledge("worker", "ack-failed", "v1", "a-failed")).status).toBe(409);
    expect((await teach("proof-v1", "v1")).body).toMatchObject({ data: { state: "awaiting_acknowledgement", holds: [{ state: "active" }] } });
    expect((await f.call("foreman", workPath, startWork)).status).toBe(409);
    expect((await acknowledge("helper", "wrong-worker", "v1", "proof-v1")).status).toBe(404);
    expect((await acknowledge("worker", "ack-v1", "v1", "proof-v1")).body)
      .toMatchObject({ data: { state: "acknowledged", holds: [{ state: "cleared" }] } });
    expect((await f.call("worker", workPath, startWork)).body).toMatchObject({ data: { revision: 1, published: { kind: "working" } } });
    expect((await f.call("foreman", updatePath, operation("pause", { id: "pause", kind: "paused", nextUpdateAt: now + minute }, 1))).body)
      .toMatchObject({ data: { revision: 2, customerPreview: { live: { step: "working", status: "paused", nextUpdateAt: now + minute } } } });
    expect((await issue("v2", "v1")).body).toMatchObject({ data: { version: { no: 2 }, state: "awaiting_teach_back", holds: [{ state: "active" }] } });
    const question = { id: "q", versionId: "v2", original: { language: "es", text: "Could you show me the alternative route?" } };
    expect((await f.call("worker", `${safetyPath}/question`, operation("ask", question))).body).toMatchObject({ data: question });
    expect((await f.call("foreman", safetyPath)).body).toMatchObject({ data: { questions: [question] } });
    expect((await f.call("worker", `${safetyPath}?versionId=v1`)).body).toMatchObject({ data: { state: "superseded", replacedBy: { id: "v2" } } });
    expect((await acknowledge("worker", "stale-v1", "v1", "proof-v1")).status).toBe(409);
    const resume = operation("resume", { id: "work-resume", bookedWindowId: "window" }, 2);
    expect((await f.call("foreman", workPath, resume)).status).toBe(409);
    expect((await f.call("foreman", livePath)).body).toMatchObject({ data: { workGate: { status: "held", blockedAssignments: ["assignment"] } } });
    expect((await teach("proof-v2", "v2")).status).toBe(200);
    expect((await acknowledge("worker", "wrong-proof", "v2", "proof-v1")).status).toBe(409);
    expect((await acknowledge("worker", "ack-v2", "v2", "proof-v2")).status).toBe(200);
    expect((await f.call("foreman", workPath, resume)).status).toBe(200);
    const beforeFinish = await f.sync("worker");
    expect((await f.call("foreman", "/visits/visit/finish-work", operation("finish", { id: "finish", bookedWindowId: "window" }, 3))).body)
      .toMatchObject({ data: { revision: 4, published: { kind: "finished" } } });
    expect((await f.sync("worker", beforeFinish.cursor)).removals).toContainEqual({ kind: "assignment_briefing", resourceId: "assignment" });
    const customer = customerLiveVisitSchema.parse((await f.call("customer", livePath)).body.data);
    expect(customer.live.status).toBe("finished");
    expect(customer.moments.find(({ kind }) => kind === "on_site")).toEqual({ id: "crew-on-site", kind: "on_site", occurredAt: start, recordedAt: start });
    expect(JSON.stringify(customer)).not.toMatch(/brief|private-checkin|restricted doorway|teachback/i);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("photo stamps require a ready attachment with the exact visit scope", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  try {
    await f.db.batch([
      f.db.prepare(`INSERT INTO media_stages VALUES
        ('mine', 'foreman-context', 'update', 'visit', ?, ?),
        ('wrong-visit', 'foreman-context', 'update', 'other-visit', ?, ?),
        ('wrong-context', 'worker-context', 'update', 'visit', ?, ?),
        ('progress', 'worker-context', 'progress', 'shift', ?, ?)`)
        .bind(start, end, start, end, start, end, start, end),
      f.db.prepare(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, state, etag, retention_class)
        VALUES ('ready', 'mine', 'private-object', 'image/jpeg', 1024, 'ready', 'etag', 'unlinked'),
          ('pending', 'mine', 'private-pending', 'image/jpeg', 1024, 'uploading', NULL, 'unlinked'),
          ('wrong-place', 'wrong-visit', 'private-other', 'image/jpeg', 1024, 'ready', 'etag', 'unlinked'),
          ('wrong-scope', 'wrong-context', 'private-context', 'image/jpeg', 1024, 'ready', 'etag', 'unlinked'),
          ('dated', 'mine', 'private-dated', 'image/jpeg', 1024, 'ready', 'etag', 'unlinked'),
          ('progress-photo', 'progress', 'private-progress', 'image/jpeg', 1024, 'ready', 'etag', 'progress')`),
      f.db.prepare("UPDATE attachments SET delete_after = ? WHERE id = 'dated'").bind(end),
      f.db.prepare(`INSERT INTO visit_activity_events
        (id, visit_id, assignment_id, actor_id, kind, at, captured_at, safe_detail, detail_language) VALUES
        ('progress-note', 'visit', 'assignment', 'worker', 'progress_photo', ?, ?, 'Private caption', 'es')`).bind(start, start),
      f.db.prepare("INSERT INTO shift_evidence VALUES ('shift', 'progress-photo', 'progress-note')"),
    ]);
    for (const attachmentId of ["pending", "dated", "wrong-place", "wrong-scope", "progress-photo"]) {
      expect((await f.call("foreman", updatePath, operation(`try-${attachmentId}`,
        { id: `update-${attachmentId}`, kind: "photo", attachmentId }, 0))).status).toBe(422);
    }
    const caption = { language: "es", text: "Surface prepared." };
    const saved = await f.call("foreman", updatePath,
      operation("share-ready", { id: "photo", kind: "photo", attachmentId: "ready", caption }, 0));
    expect(saved.body).toMatchObject({ data: { revision: 1, update: {
      kind: "photo", photo: { attachmentId: "ready", availability: "available" }, caption: { original: caption, reading: null },
    } } });
    expect((await f.call("foreman", updatePath, operation("share-progress",
      { id: "shared-progress", kind: "photo", attachmentId: "progress-photo", progressEventId: "progress-note" }, 1))).status).toBe(200);
    await f.db.prepare("UPDATE attachments SET state = 'expired' WHERE id = 'ready'").run();
    const customer = customerLiveVisitSchema.parse((await f.call("customer", livePath)).body.data);
    expect(customer.moments.filter(({ kind }) => kind === "photo").map(({ photo }) => photo)).toEqual([
      { attachmentId: "progress-photo", availability: "available" }, { attachmentId: "ready", availability: "unavailable" },
    ]);
    expect(JSON.stringify(customer)).not.toMatch(/private-object|private-progress|progress-note|Private caption|etag/);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("dropout removes live details and briefing access while preserving the worker's Past receipt", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  try {
    const arrivalPlan = "Use the unlocked side gate.";
    await f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, actor_id, kind, at, safe_detail, detail_language)
      VALUES ('arrival-plan', 'visit', 'foreman', 'arrival_plan_set', ?, ?, 'en')`).bind(start, arrivalPlan).run();
    const briefings = (page: SyncPage) => page.upserts.filter(({ kind }) => kind === "assignment_briefing");
    const briefing = (page: SyncPage) => cachedAssignmentBriefingSchema.parse(briefings(page).find(({ resourceId }) => resourceId === "assignment")?.value);
    const initial = await f.sync("worker");
    expect(briefing(initial)).toEqual({
      assignmentId: "assignment", siteZone: "Europe/Madrid", bookedWindow: { id: "window", startsAt: start, endsAt: end },
      hasActiveHold: false, instruction: null,
    });
    expect(briefings(await f.sync("candidate"))).toEqual([]);
    expect(briefings(await f.sync("customer"))).toEqual([]);
    expect(briefings(await f.sync("helper")).map(({ resourceId }) => resourceId)).toEqual(["second-assignment"]);
    expect((await f.call("worker", briefingPath)).body).toMatchObject({ data: { site: { address: "Private address",
      arrivalPlan: { original: { text: arrivalPlan } } } } });
    expect((await f.call("candidate", "/assignments/old-assignment/briefing")).status).toBe(404);
    expect(initial.upserts).toContainEqual(expect.objectContaining({ kind: "worker_field_shift", resourceId: "assignment" }));

    const original = { language: "es", text: "Peligro: polvo. Control: usa la mascarilla. Si falla, avisa al encargado." };
    const reviewedHumanReadingAid = { language: "en", text: "Dust hazard. Wear a mask. If it fails, alert the foreman." };
    const issue = (version: string, expectedVersionId: string | null) => f.call("foreman", `${safetyPath}/issue`,
      operation(`issue-${version}`, { id: version, assignmentId: "assignment", expectedVersionId, original,
        ...(expectedVersionId === null ? { reviewedHumanReadingAid } : {}) }));
    expect((await issue("v1", null)).status).toBe(200);
    const issued = await f.sync("worker", initial.cursor);
    expect(briefing(issued)).toEqual({
      assignmentId: "assignment", siteZone: "Europe/Madrid", bookedWindow: { id: "window", startsAt: start, endsAt: end },
      hasActiveHold: true, instruction: { instructionId: "instruction", state: "awaiting_teach_back", original, reviewedHumanReadingAid,
        version: { id: "v1", no: 1, issuedAt: now, issuedByName: "foreman name" } },
    });
    expect(JSON.stringify(briefings(issued))).not.toMatch(/Private address|Private arrival note|side gate|9876|latitude|longitude/);
    expect(briefing(await f.sync("worker"))).toEqual(briefing(issued));
    expect((await f.call("foreman", `${safetyPath}/teach-back`, operation("teach-v1", {
      id: "private-proof", versionId: "v1", language: "es", outcome: "passed", checklist: { hazard: true, control: true, response: true },
    }))).status).toBe(200);
    const taught = await f.sync("worker", issued.cursor);
    expect(briefing(taught)).toMatchObject({ hasActiveHold: true, instruction: { state: "awaiting_acknowledgement" } });
    expect(JSON.stringify(briefings(taught))).not.toContain("private-proof");
    expect((await f.call("worker", `${safetyPath}/acknowledge`, operation("ack-v1", { versionId: "v1", teachBackId: "private-proof" }))).status).toBe(200);
    const acknowledged = await f.sync("worker", taught.cursor);
    expect(briefing(acknowledged)).toMatchObject({ hasActiveHold: false, instruction: { state: "acknowledged" } });
    expect((await issue("v2", "v1")).status).toBe(200);
    const replaced = await f.sync("worker", acknowledged.cursor);
    expect(briefing(replaced)).toMatchObject({ hasActiveHold: true, instruction: { version: { id: "v2", no: 2 },
      state: "awaiting_teach_back", reviewedHumanReadingAid: null } });

    expect((await f.call("worker", "/assignments/assignment/dropout", operation("drop", { source: "self" }))).status).toBe(200);
    clock.mockReturnValue(now + minute);
    await f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, actor_id, kind, at)
      VALUES ('post-drop-work', 'visit', 'foreman', 'work_started', ?)`).bind(now + minute).run();
    expect((await f.call("helper", "/assignments/second-assignment/field")).body).toMatchObject({
      data: { work: { id: "post-drop-work", byName: "foreman name" } },
    });
    expect((await f.call("worker", "/assignments/assignment/field")).status).toBe(404);
    expect((await f.call("worker", "/shifts/shift")).status).toBe(404);
    expect((await f.call("worker", briefingPath)).status).toBe(404);
    const afterDrop = await f.sync("worker", replaced.cursor);
    expect(afterDrop.upserts.some(({ resourceId }) => resourceId === "assignment")).toBe(false);
    expect(afterDrop.removals).toEqual(expect.arrayContaining([
      { kind: "assignment_briefing", resourceId: "assignment" },
      { kind: "worker_field_shift", resourceId: "assignment" },
    ]));
    expect((await f.sync("worker")).upserts.some(({ resourceId }) => resourceId === "assignment")).toBe(false);
    const past = await f.call("worker", "/shifts?segment=past");
    expect(past.body).toMatchObject({ data: { segment: "past", rows: [
      { kind: "shift", assignment: { id: "assignment", state: "dropped" }, outcome: "dropped", endedAt: now, shift: { placeAlias: null } },
    ] } });
    expect(JSON.stringify(past.body)).not.toMatch(/post-drop-work|Private address|side gate/);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("2-way live arrival map enforces foreman-represents-crew visibility, auto-purge on check-in/finish, and 15m TTL", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  try {
    // Before anyone opts in, zero coordinates are exposed on either projection.
    const initialCustomer = customerLiveVisitSchema.parse((await f.call("customer", livePath)).body.data);
    const initialForeman = foremanVisitControlSchema.parse((await f.call("foreman", livePath)).body.data);
    expect(initialCustomer.arrivalMap).toBeNull();
    expect(initialForeman.arrivalMap).toBeNull();

    // Outside actor cannot publish location on this visit.
    expect((await f.rawCall("outside", "PUT", locationPath, { latitude: 12.01, longitude: 34.01 })).status).toBe(404);

    // A sole non-lead worker is the crew for the customer, without a name; the foreman sees who it is.
    await f.setOff("helper", "second-assignment", "crew_only");
    expect((await f.rawCall("helper", "PUT", locationPath, { latitude: 12.02, longitude: 34.02, heading: 90, accuracyMeters: 12 })).status).toBe(200);
    const crewMarker = { id: "crew:visit", role: "crew", label: "Provider", initials: "P", isViewer: false };
    expect((await f.map("customer"))?.travelers).toMatchObject([{ ...crewMarker, latitude: 12.02, longitude: 34.02, heading: 90, accuracyMeters: 12,
      updatedAt: now, expiresAt: now + 15 * minute }]);
    expect((await f.map("foreman"))?.travelers).toMatchObject([{ id: "worker:helper", role: "worker", label: "helper name", isViewer: false }]);

    // The lead shares too and takes over the single crew marker.
    await f.setOff("worker", "assignment", "crew_and_customer");
    expect((await f.rawCall("worker", "PUT", locationPath, { latitude: 12.015, longitude: 34.015, heading: 180 })).status).toBe(200);
    const customerWithLead = await f.map("customer");
    expect(customerWithLead?.destination).toEqual({ latitude: 12, longitude: 34, label: "Villa" });
    expect(customerWithLead?.travelers).toHaveLength(1);
    expect(customerWithLead?.travelers).toMatchObject([{ ...crewMarker, latitude: 12.015, longitude: 34.015 }]);

    // Foreman opts in: foreman represents the crew for the customer (1 crew marker), while foreman sees all 3 individually.
    expect((await f.rawCall("foreman", "PUT", locationPath, { latitude: 12.008, longitude: 34.006, heading: 45 })).status).toBe(200);
    const customerWithForeman = customerLiveVisitSchema.parse((await f.call("customer", livePath)).body.data);
    expect(customerWithForeman.arrivalMap?.travelers).toHaveLength(1);
    expect(customerWithForeman.arrivalMap?.travelers[0]).toMatchObject({
      role: "crew", label: "Provider", latitude: 12.008, longitude: 34.006, isViewer: false,
    });
    expect(JSON.stringify(customerWithForeman.arrivalMap)).not.toMatch(/helper|worker name/i);

    // 2-way: Customer opts in while heading to the site.
    expect((await f.rawCall("customer", "PUT", locationPath, { latitude: 11.994, longitude: 33.991, heading: 300 })).status).toBe(200);
    const customerTwoWay = customerLiveVisitSchema.parse((await f.call("customer", livePath)).body.data);
    expect(customerTwoWay.arrivalMap?.viewerSharing).toBe(true);
    expect(customerTwoWay.arrivalMap?.travelers.map((t) => ({ role: t.role, isViewer: t.isViewer }))).toEqual([
      { role: "crew", isViewer: false },
      { role: "customer", isViewer: true },
    ]);
    const foremanTwoWay = foremanVisitControlSchema.parse((await f.call("foreman", livePath)).body.data);
    expect(foremanTwoWay.arrivalMap?.viewerSharing).toBe(true);
    expect(foremanTwoWay.arrivalMap?.travelers.map((t) => t.label)).toEqual([
      "customer name",
      "foreman name",
      "worker name",
      "helper name",
    ]);

    // Customer stops sharing while crew is still en route -> disappears immediately from both views.
    expect((await f.rawCall("customer", "DELETE", locationPath)).status).toBe(200);
    const customerAfterStop = customerLiveVisitSchema.parse((await f.call("customer", livePath)).body.data);
    expect(customerAfterStop.arrivalMap?.viewerSharing).toBe(false);
    expect(customerAfterStop.arrivalMap?.travelers.map((t) => t.role)).toEqual(["crew"]);

    // Worker checks in on site -> SQLite trigger immediately purges worker's live location row,
    // and customer stops seeing crew GPS automatically once crew is on site.
    await f.db.prepare(`INSERT INTO attendance_events (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at, review_state)
      VALUES ('arrived-worker', 'assignment', 'worker', 'arrival', 'self', ?, ?, ?, 'accepted')`).bind(now, now, now).run();
    const foremanAfterCheckIn = foremanVisitControlSchema.parse((await f.call("foreman", livePath)).body.data);
    expect(foremanAfterCheckIn.arrivalMap?.travelers.map((t) => t.label)).toEqual([
      "foreman name",
      "helper name",
    ]);
    expect(customerLiveVisitSchema.parse((await f.call("customer", livePath)).body.data).arrivalMap).toBeNull();

    // 15-minute TTL expires remaining locations automatically.
    clock.mockReturnValue(now + 16 * minute);
    expect(foremanVisitControlSchema.parse((await f.call("foreman", livePath)).body.data).arrivalMap).toBeNull();

    // Fresh location row is auto-purged when visit finishes.
    clock.mockReturnValue(now);
    expect((await f.rawCall("foreman", "PUT", locationPath, { latitude: 12.001, longitude: 34.001 })).status).toBe(200);
    await f.db.prepare("UPDATE visits SET state = 'finished' WHERE id = 'visit'").run();
    const remaining = await f.db.prepare("SELECT count(*) AS n FROM visit_live_locations WHERE visit_id = 'visit'").first<{ n: number }>();
    expect(remaining?.n).toBe(0);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("the visit, its map and the crew's pages follow a corrected name and pin; a reopened job keeps its name and follows only the pin of its own address", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  try {
    await f.setOff("worker", "assignment", "crew_and_customer");
    expect((await f.ping("worker")).status).toBe(200);
    const correct = (alias: string, latitude: number) => f.db.prepare("UPDATE places SET alias = ?, pin = json_object('latitude', ?, 'longitude', 34) WHERE id = 'place'")
      .bind(alias, latitude).run();
    const read = async (actor: Actor, path: string) => {
      const { status, body } = await f.rawCall(actor, "GET", path);
      expect({ path, status }).toEqual({ path, status: 200 });
      return body.data;
    };
    const shown = async () => ({
      destinations: [(await f.map("customer"))?.destination, (await f.map("foreman"))?.destination],
      aliases: [(await read("customer", livePath)).job.placeAlias, (await read("foreman", livePath)).job.placeAlias,
        (await read("worker", "/assignments/assignment/field")).job.placeAlias, (await read("worker", briefingPath)).shift.job.placeAlias,
        (await read("worker", "/shifts/shift")).shift.placeAlias, (await read("foreman", "/shifts/shift")).shift.placeAlias,
        (await read("worker", "/shifts?segment=upcoming")).rows[0].shift.placeAlias],
      address: (await read("worker", briefingPath)).site.address,
    });
    const at = (label: string, latitude: number) => ({ destinations: [{ latitude, longitude: 34, label }, { latitude, longitude: 34, label }],
      aliases: Array(7).fill(label), address: "Private address" });
    await correct("Villa Sol", 12.5);
    expect(await shown()).toEqual(at("Villa Sol", 12.5));

    // A payment correction leaves a job in this state: open again, with the copy taken when it first ended.
    await f.db.batch([f.db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'job'").bind(now),
      f.db.prepare("UPDATE jobs SET state = 'open', closed_at = NULL WHERE id = 'job'")]);
    await correct("Later owner's villa", 13);
    expect(await shown()).toEqual(at("Villa Sol", 13));

    await f.db.batch([f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE place_id = 'place'").bind(now),
      f.db.prepare("UPDATE places SET normalized_address = 'New address', address_revision = 1 WHERE id = 'place'")]);
    await correct("Later owner's villa", 50);
    expect(await shown()).toEqual(at("Villa Sol", 12.5));
  } finally { clock.mockRestore(); f.db.close(); }
});

test("a job reopened by a payment correction before 0022 has a map for its visit until the place moves", async () => {
  const db = await createTestD1(undefined, { before: "0022" });
  const f = await fixture(db);
  const clock = spyOn(Date, "now").mockReturnValue(now);
  try {
    await db.batch([
      `INSERT INTO business_grants (id, business_id, membership_id, capability, issuer_id, valid_from)
        VALUES ('paid', 'business', 'admin-member', 'record_paid', 'foreman', 1)`,
      `INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
        VALUES ('sign-off', 'place', 'customer', 'sign_off', 'customer', 1)`,
      "INSERT INTO terms_versions VALUES ('terms', 'business', 1, 'Provider', 'Terms', 'es', 'Consent', 'hash')",
      "INSERT INTO quotes VALUES ('quote', 'job')",
      `INSERT INTO quote_versions (id, quote_id, job_id, business_id, no, author_id, terms_id, original_locale, scope, exclusions,
        net_minor, tax_minor, total_minor, currency, state) VALUES ('version', 'quote', 'job', 'business', 1, 'foreman', 'terms', 'es', 'Work', '', 100, 0, 100, 'EUR', 'draft')`,
      "INSERT INTO quote_items VALUES ('version', 1, 'Work', 1, 100, 0, 'Photo', NULL)",
      "UPDATE quote_versions SET state = 'issued', publisher_id = 'admin', issued_at = 11, expires_at = 99",
      `INSERT INTO approvals (id, quote_version_id, account_id, grant_id, terms_hash, decision, at)
        VALUES ('approval', 'version', 'customer', 'approved', 'hash', 'approve', 12)`,
      "UPDATE quote_versions SET state = 'approved'",
      `INSERT INTO completions (id, job_id, base_quote_version_id, no, submitter_id, finished_at, submitted_at, state)
        VALUES ('completion', 'job', 'version', 1, 'foreman', 20, 21, 'submitted')`,
      `INSERT INTO completion_items (id, completion_id, quote_version_id, line_no, outcome, original_language, result_note)
        VALUES ('item', 'completion', 'version', 1, 'done', 'es', 'Done')`,
      "INSERT INTO sign_offs VALUES ('signed', 'job', 'completion', 'customer', 'sign-off', 'hash', 30)",
      `INSERT INTO bills (id, job_id, business_id, number, version, net_minor, tax_minor, total_minor, currency, line_items, issued_at, due_at, state)
        VALUES ('bill', 'job', 'business', 'N-1', 1, 100, 0, 100, 'EUR', '[1]', 31, 99, 'issued')`,
      `INSERT INTO paid_records (id, bill_id, actor_id, kind, amount_minor, verified_reference, at)
        VALUES ('matched', 'bill', 'admin', 'matched', 100, 'bank', 40)`,
      "UPDATE jobs SET state = 'closed', closed_at = 40 WHERE id = 'job'",
      `INSERT INTO paid_records (id, bill_id, actor_id, kind, prior_id, reason, at)
        VALUES ('corrected', 'bill', 'admin', 'corrected', 'matched', 'Wrong transfer', 50)`,
      "UPDATE jobs SET state = 'open', closed_at = NULL WHERE id = 'job'",
    ].map((sql) => db.prepare(sql)));
    db.applyHeldMigrations();
    expect(await db.prepare("SELECT site_pin, site_fixed_at FROM jobs WHERE id = 'job'").first()).toEqual({ site_pin: null, site_fixed_at: 40 });
    await f.setOff("worker", "assignment", "crew_and_customer");
    expect((await f.ping("worker")).status).toBe(200);
    const destinations = async () => [(await f.map("customer"))?.destination, (await f.map("foreman"))?.destination];
    const at = (latitude: number) => Array(2).fill({ latitude, longitude: 34, label: "Villa" });
    expect(await destinations()).toEqual(at(12));
    await db.prepare(`UPDATE places SET pin = '{"latitude":12.5,"longitude":34}' WHERE id = 'place'`).run();
    expect(await destinations()).toEqual(at(12.5));

    await db.batch([db.prepare("UPDATE place_grants SET revoked_at = ? WHERE place_id = 'place'").bind(now),
      db.prepare(`UPDATE places SET normalized_address = 'New address', address_revision = 1, pin = '{"latitude":50,"longitude":34}' WHERE id = 'place'`)]);
    expect(await destinations()).toEqual([undefined, undefined]);
    const briefing = await f.rawCall("worker", "GET", briefingPath);
    expect(briefing.body.data.site.address).toBe("Private address");
  } finally { clock.mockRestore(); f.db.close(); }
});

test("nobody shares or sees a position earlier than three hours before the booked start, or from three hours after its end", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const sharers = ["foreman", "worker", "customer"] as const;
  try {
    const opens = start - 180 * minute, closes = end + 180 * minute;
    await f.db.prepare("UPDATE sessions SET expires_at = ?").bind(closes + 60 * minute).run();
    clock.mockReturnValue(opens - minute);
    await f.setOff("worker", "assignment", "crew_and_customer");
    const pings = async () => [await f.ping("foreman"), await f.ping("worker"), await f.ping("customer")].map(({ status }) => status);
    const seen = async () => [(await f.map("customer"))?.travelers.length ?? 0, (await f.map("foreman"))?.travelers.length ?? 0];
    for (const [moment, open] of [[opens - 1, false], [opens, true], [opens + 1, true], [end, true], [closes - 1, true], [closes, false], [closes + 1, false]] as const) {
      clock.mockReturnValue(moment);
      expect({ moment, statuses: await pings() }).toEqual({ moment, statuses: sharers.map(() => open ? 200 : 404) });
      expect({ moment, seen: await seen() }).toEqual({ moment, seen: open ? [2, 3] : [0, 0] });
    }
    // Hidden, not deleted: the stored points have not even expired yet.
    expect(await f.rows()).toEqual(["customer", "foreman", "worker"]);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("an early tap can be followed by sharing in the window and by a restart after a stop, with one notice to the customer", async () => {
  const f = await fixture();
  const opens = start - 180 * minute;
  const clock = spyOn(Date, "now").mockReturnValue(opens - 5 * minute);
  const notices = async () => (await f.db.prepare("SELECT context_id, kind FROM notifications").all()).results;
  const told = [{ context_id: "customer-context", kind: "crew_departed" }];
  try {
    await f.setOff("worker", "assignment", "crew_and_customer");
    expect(await notices()).toEqual([]);
    const before = customerLiveVisitSchema.parse((await f.rawCall("customer", "GET", livePath)).body.data);
    expect(before.live).toMatchObject({ status: "confirmed", arrival: null });
    clock.mockReturnValue(opens);
    await f.setOff("worker", "assignment", "crew_and_customer");
    expect((await f.ping("worker")).status).toBe(200);
    expect(await notices()).toEqual(told);
    expect((await f.rawCall("worker", "DELETE", locationPath)).status).toBe(200);
    expect(await f.map("customer")).toBeNull();
    clock.mockReturnValue(opens + 10 * minute);
    await f.setOff("worker", "assignment", "crew_and_customer");
    expect((await f.ping("worker")).status).toBe(200);
    expect((await f.map("customer"))?.travelers).toHaveLength(1);
    expect(await notices()).toEqual(told);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("a worker who sets off after the booked end tells the customer and shares, until a check-in or cancellation", async () => {
  const f = await fixture();
  const late = end + 30 * minute;
  const clock = spyOn(Date, "now").mockReturnValue(late);
  try {
    await f.db.prepare("UPDATE sessions SET expires_at = ?").bind(late + 60 * minute).run();
    await f.setOff("helper", "second-assignment", "crew_only");
    expect((await f.db.prepare("SELECT context_id, kind FROM notifications").all()).results)
      .toEqual([{ context_id: "customer-context", kind: "crew_departed" }]);
    await f.setOff("worker", "assignment", "crew_and_customer");
    expect((await f.ping("worker")).deliveries).toHaveLength(2);
    expect((await f.ping("helper")).status).toBe(200);
    expect((await f.map("customer"))?.travelers).toMatchObject([{ id: "crew:visit" }]);
    expect((await f.map("foreman"))?.travelers).toHaveLength(2);

    // This late, a check-in waits for review. It ends the worker's own trip all the same.
    const checkIn = await f.rawCall("worker", "POST", "/assignments/assignment/attendance", { operationId: "late-check-in",
      payload: { id: "late-check-in", kind: "arrival", source: "self", actualAt: late, capturedAt: late } }, "late-check-in");
    expect(checkIn.body.data.event).toMatchObject({ reviewState: "needs_review" });
    expect((await f.ping("worker")).status).toBe(404);
    expect((await f.map("foreman"))?.travelers.map(({ id }) => id)).toEqual(["worker:helper"]);
    await f.db.prepare("UPDATE jobs SET state = 'cancelled' WHERE id = 'job'").run();
    expect((await f.ping("helper")).status).toBe(404);
    for (const actor of ["customer", "foreman"] as const) expect((await f.rawCall(actor, "GET", livePath)).status).toBe(404);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("a worker's point needs a recorded departure and every refusal leaves no row", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const refused = async (actor: Actor) => {
    expect((await f.ping(actor)).status).toBe(404);
    expect(await f.rows()).toEqual([]);
  };
  const arrive = (id: string, assignment: string, actor: Actor, at: number, state = "accepted") => f.db.prepare(`INSERT INTO attendance_events
    (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at, review_state, reason_code) VALUES (?, ?, ?, 'arrival', 'self', ?, ?, ?, ?, ?)`)
    .bind(id, assignment, actor, at, at, at, state, state === "accepted" ? null : "out_of_window").run();
  try {
    await refused("worker");
    await refused("candidate"); // Dropped from the visit.
    await f.setOff("worker", "assignment", "crew_and_customer");
    await f.setOff("helper", "second-assignment", "crew_only");
    expect((await f.ping("worker")).status).toBe(200);

    // The check-in commits after this point's request took its clock, and before its write.
    await arrive("checked-in", "assignment", "worker", now + 5);
    await refused("worker");

    // A check-in under review also ends the trip; a new departure starts another.
    clock.mockReturnValue(now + minute);
    await arrive("flagged", "second-assignment", "helper", now + minute, "needs_review");
    await refused("helper");
    clock.mockReturnValue(now + 2 * minute);
    await f.setOff("helper", "second-assignment", "crew_only");
    expect((await f.ping("helper")).status).toBe(200);
    expect((await f.rawCall("helper", "DELETE", locationPath)).status).toBe(200);
    await f.db.prepare("UPDATE membership_roles SET revoked_at = ?, revoked_by = 'foreman' WHERE id = 'helper-role'").bind(now).run();
    await refused("helper");

    expect((await f.ping("customer")).status).toBe(200);
    expect((await f.ping("foreman")).status).toBe(200);
    await f.db.prepare("UPDATE visits SET state = 'finished' WHERE id = 'visit'").run();
    for (const actor of ["customer", "foreman"] as const) await refused(actor);
    await f.db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = 'worker-session'").bind(now).run();
    expect((await f.ping("worker")).status).toBe(401);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("the customer follows one unnamed crew marker, and each point reaches only those who may read it", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const customerFrame = (deliveries: LivePositionDelivery[]) => deliveries.find(({ topicName }) => topicName === "customer-visit:visit");
  try {
    // A second shift gives the visit a second lead.
    await f.db.batch([
      f.db.prepare(`INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state)
        VALUES ('late-shift', 'visit', ?, ?, 'carpentry', 'es', 'planned')`).bind(start, end),
      f.db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('late-lead', 'late-shift', 1, 1)"),
      f.db.prepare(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
        VALUES ('late-assignment', 'late-lead', 'candidate-member', 'ordinary', 'confirmed', 'foreman', 3, ?, ?)`).bind(start, end),
    ]);
    await f.setOff("helper", "second-assignment", "crew_only");
    const sole = await f.ping("helper", 12.05);
    const point = { kind: "position", visitId: "visit", latitude: 12.05, longitude: 34.01, heading: null, accuracyMeters: null,
      updatedAt: now, expiresAt: now + 15 * minute };
    expect(sole.deliveries).toEqual([
      { topicName: "provider-job:job", scopeIds: ["foreman-context"], frame: { ...point, travelerId: "worker:helper" } },
      { topicName: "customer-visit:visit", scopeIds: ["customer-context"], frame: { ...point, travelerId: "crew:visit" } },
    ] as LivePositionDelivery[]);
    expect(JSON.stringify([customerFrame(sole.deliveries), await f.map("customer")])).not.toContain("helper");

    // Of two leads the one who set off first stays the marker, whoever reported last.
    clock.mockReturnValue(now + minute);
    await f.setOff("candidate", "late-assignment", "crew_and_customer");
    expect(customerFrame((await f.ping("candidate", 12.04)).deliveries)).toBeDefined();
    clock.mockReturnValue(now + 2 * minute);
    await f.setOff("worker", "assignment", "crew_and_customer");
    expect(customerFrame((await f.ping("worker", 12.03)).deliveries)).toBeUndefined();
    expect((await f.map("customer"))?.travelers).toMatchObject([{ id: "crew:visit", latitude: 12.04 }]);
    expect((await f.map("foreman"))?.travelers).toHaveLength(3);

    // The foreman comes first, until their phone has been quiet for five minutes.
    expect(customerFrame((await f.ping("foreman", 12.02)).deliveries)?.frame).toMatchObject({ travelerId: "crew:visit", latitude: 12.02 });
    expect(customerFrame((await f.ping("candidate", 12.04)).deliveries)).toBeUndefined();
    clock.mockReturnValue(now + 7 * minute);
    expect(customerFrame((await f.ping("candidate", 12.035)).deliveries)?.frame).toMatchObject({ travelerId: "crew:visit", latitude: 12.035 });
    expect((await f.map("customer"))?.travelers).toMatchObject([{ latitude: 12.035 }]);
    expect(customerFrame((await f.ping("foreman", 12.015)).deliveries)).toBeDefined();

    // Only the end of the followed marker concerns the customer.
    f.topics.length = 0;
    await f.rawCall("helper", "DELETE", locationPath);
    expect(f.topics).toEqual(["provider-job:job"]);
    f.topics.length = 0;
    await f.rawCall("foreman", "DELETE", locationPath);
    expect(f.topics).toEqual(["provider-job:job", "customer-visit:visit"]);

    // A customer's own point goes to the foreman and back to that customer alone, even with others at the place.
    await f.db.batch([
      f.db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'outside', 1, 1)"),
      f.db.prepare("INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from) VALUES ('viewer', 'place', 'outside', 'view', 'customer', 1)"),
    ]);
    const own = (await f.ping("customer")).deliveries;
    expect(own.map(({ topicName, scopeIds, frame }) => [topicName, scopeIds, frame.travelerId])).toEqual([
      ["provider-job:job", ["foreman-context"], "customer:customer"], ["customer-visit:visit", ["customer-context"], "customer:customer"],
    ]);
    expect(customerFrame((await f.ping("candidate")).deliveries)?.scopeIds.toSorted()).toEqual(["customer-context", "outside-context"]);
    await f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE id = 'viewer'").bind(now).run();
    expect(customerFrame((await f.ping("candidate")).deliveries)?.scopeIds).toEqual(["customer-context"]);

    // The first check-in of anyone closes the crew marker; the foreman keeps following the rest.
    await f.rawCall("worker", "POST", "/assignments/assignment/attendance", { operationId: "check-in",
      payload: { id: "check-in", kind: "arrival", source: "self", actualAt: now + 7 * minute, capturedAt: now + 7 * minute } }, "check-in");
    expect(await f.rows()).toEqual(["candidate", "customer"]);
    expect((await f.ping("candidate")).deliveries.map(({ topicName }) => topicName)).toEqual(["provider-job:job"]);
    expect((await f.map("customer"))?.travelers.map(({ id }) => id)).toEqual(["customer:customer"]);
    expect((await f.map("foreman"))?.travelers.map(({ id }) => id)).toEqual(["customer:customer", "worker:candidate"]);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("a dropout or a removed role hides the point at once, and the replacement becomes the marker", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const ids = async (actor: "customer" | "foreman") => (await f.map(actor))?.travelers.map(({ id, latitude }) => [id, latitude]) ?? null;
  try {
    await f.setOff("helper", "second-assignment", "crew_only");
    await f.setOff("worker", "assignment", "crew_and_customer");
    await f.ping("helper", 12.02);
    await f.ping("worker", 12.03);
    expect(await ids("customer")).toEqual([["crew:visit", 12.03]]);
    f.topics.length = 0;
    expect((await f.dropout("worker", "assignment")).status).toBe(200);
    expect(f.topics.filter((topic) => /customer-visit|provider-job/.test(topic)).sort()).toEqual(["customer-visit:visit", "provider-job:job"]);
    expect(await ids("customer")).toEqual([["crew:visit", 12.02]]);
    expect(await ids("foreman")).toEqual([["worker:helper", 12.02]]);
    // The hidden point no longer outranks the replacement's next one either.
    expect((await f.ping("helper", 12.01)).deliveries.map(({ topicName }) => topicName)).toEqual(["provider-job:job", "customer-visit:visit"]);

    f.topics.length = 0;
    expect((await f.revokeRole("helper")).status).toBe(200);
    expect(f.topics).toEqual(expect.arrayContaining(["customer-visit:visit", "provider-job:job"]));
    expect([await f.map("customer"), await f.map("foreman")]).toEqual([null, null]);
    expect(await f.rows()).toEqual(["helper", "worker"]);

    // Nobody follows a member without a point, so nothing is sent for them.
    f.topics.length = 0;
    expect((await f.revokeRole("candidate")).status).toBe(200);
    expect(f.topics).toEqual(["scope-inbox:candidate-context"]);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("signing out takes the account's point along, unless another session may be the one sharing", async () => {
  const f = await fixture();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const signOut = async (actor: Actor) => {
    const { batch, query } = f.db.calls;
    expect((await f.rawCall(actor, "POST", "/session/end")).status).toBe(200);
    expect([f.db.calls.batch - batch, f.db.calls.query - query]).toEqual([1, 0]);
  };
  try {
    await f.setOff("helper", "second-assignment", "crew_only");
    await f.setOff("worker", "assignment", "crew_and_customer");
    for (const actor of ["helper", "worker", "customer"] as const) expect((await f.ping(actor)).status).toBe(200);
    f.topics.length = 0;
    await signOut("worker");
    expect(f.topics).toEqual(["provider-job:job", "customer-visit:visit"]);
    expect(await f.rows()).toEqual(["customer", "helper"]);

    const copySession = (id: string, actor: Actor, expiresAt: number) => f.db.prepare(`INSERT INTO sessions
      (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at)
      SELECT ?, account_id, ?, active_context_id, 'tablet', 1, ? FROM sessions WHERE id = ?`).bind(id, id, expiresAt, `${actor}-session`).run();
    await copySession("customer-tablet", "customer", end);
    await signOut("customer");
    expect(await f.rows()).toEqual(["customer", "helper"]);

    // The phone's stored proof signs out later; an expired session on another device shares nothing.
    await copySession("helper-tablet", "helper", now - 1);
    const proof = `r1.${randomToken()}`;
    await f.db.prepare("UPDATE sessions SET revocation_hash = ? WHERE id = 'helper-session'").bind(await hashSessionCredential(proof)).run();
    expect((await f.rawCall(null, "POST", "/session/revoke", { sessionId: "helper-session", proof })).status).toBe(200);
    expect(await f.rows()).toEqual(["customer"]);
  } finally { clock.mockRestore(); f.db.close(); }
});

test("a session that loops is limited before D1, while two devices with bursts are not", async () => {
  const f = await fixture();
  let time = now;
  const clock = spyOn(Date, "now").mockImplementation(() => time);
  const config = Bun.JSONC.parse(await Bun.file(new URL("../wrangler.jsonc", import.meta.url)).text()) as Record<"ratelimits", unknown>
    & { env: { production: { ratelimits: unknown } } };
  expect(config.env.production.ratelimits).toEqual(config.ratelimits); // Wrangler does not inherit it.
  const [{ simple }] = config.ratelimits as [{ simple: { limit: number; period: number } }];
  const used = new Map<string, number>();
  f.env.LIVE_LOCATION_LIMIT = { async limit({ key }) {
    const slot = `${key}:${Math.floor(time / (simple.period * 1000))}`;
    used.set(slot, (used.get(slot) ?? 0) + 1);
    return { success: used.get(slot)! <= simple.limit };
  } };
  try {
    for (let i = 0; i < 40; i++) {
      for (const actor of ["customer", "foreman"] as const) {
        for (let burst = i % 8 === 0 ? 6 : 1; burst > 0; burst--) expect((await f.ping(actor)).status).toBe(200);
      }
      time += 15_000;
    }
    time += simple.period * 1000;
    for (let i = 0; i < simple.limit; i++) expect((await f.ping("customer")).status).toBe(200);
    const { query } = f.db.calls, published = f.positions.length;
    const limited = await f.rawCall("customer", "PUT", locationPath, { latitude: 12, longitude: 34 });
    expect(limited).toMatchObject({ status: 429, body: { error: { code: "RATE_LIMITED" } } });
    expect([f.db.calls.query - query, f.positions.length - published]).toEqual([0, 0]);
    expect((await f.ping("foreman")).status).toBe(200);
  } finally { clock.mockRestore(); f.db.close(); }
});

type Field = Awaited<ReturnType<typeof fixture>>;

// A check-in or check-out as the phone sends it; outside the accepted times the server keeps it for review.
async function attend(f: Field, actor: Actor, assignment: string, kind: "arrival" | "departure", review = "accepted") {
  const at = Date.now(), id = `${assignment}-${kind}-${at}`;
  const { status, body } = await f.rawCall(actor, "POST", `/assignments/${assignment}/attendance`,
    { operationId: id, payload: { id, kind, actualAt: at, capturedAt: at } }, id);
  expect(status).toBe(200);
  expect(body.data.event.reviewState).toBe(review);
}

async function share(f: Field, actor: Actor, visit: string) {
  expect((await f.rawCall(actor, "PUT", `/visits/${visit}/live-location`, { latitude: 12.01, longitude: 34.01 })).status).toBe(200);
}

/** The job's second visit, "next", with one worker. */
const addVisit = (f: Field, startsAt: number, endsAt: number, worker: Actor) => f.db.batch([
  f.db.prepare("INSERT INTO visits (id, job_id, kind, state) VALUES ('next', 'job', 'work', 'booked')"),
  f.db.prepare(`INSERT INTO visit_windows (id, visit_id, starts_at, ends_at, expires_at, provider_authorized, proposed_at, proposed_by,
    confirmed_at, confirmed_by, state) VALUES ('next-window', 'next', ?1, ?2, ?1, 1, 1, 'foreman', 2, 'customer', 'confirmed')`).bind(startsAt, endsAt),
  f.db.prepare(`INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state)
    VALUES ('next-shift', 'next', ?, ?, 'carpentry', 'es', 'planned')`).bind(startsAt, endsAt),
  f.db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('next-slot', 'next-shift', 1, 1)"),
  f.db.prepare(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
    VALUES ('next-assignment', 'next-slot', ?, 'ordinary', 'confirmed', 'foreman', 3, ?, ?)`).bind(`${worker}-member`, startsAt, endsAt),
  f.db.prepare("INSERT INTO customer_updates (id, visit_id, actor_id, kind, recorded_at) VALUES ('next-crew', 'next', 'foreman', 'crew_confirmed', 4)"),
]);

/**
 * What each person's screens say, visit by visit. `job` is the job page: the visit it follows, then the others it links to,
 * each with what its own live page says and "map" where that page shows somebody. The worker's row ends in the next action.
 */
async function screens(f: Field) {
  const get = async (actor: Actor, path: string, output: Parameters<typeof resultSchema>[0]) => {
    const { status, body } = await f.rawCall(actor, "GET", path);
    expect(status).toBe(200);
    // The job and its visit name the confirmed crew and whoever published an estimate; the lists name nobody.
    if (actor === "customer" && /^\/(home|jobs)$/.test(path)) expect(JSON.stringify(body)).not.toMatch(/(worker|helper) name/);
    return (resultSchema(output).parse(body) as { data: any }).data;
  };
  const now = async (actor: "customer" | "foreman") => {
    const home = await get(actor, "/home", getHomeRoute.output);
    return [...home.liveVisits.map(({ visit }: any) => `${visit.visitId} ${visit.status}`),
      ...(actor === "customer" ? home.upcoming : home.laterVisits).map(({ nextVisit }: any) => `${nextVisit.visitId} later`)].join(", ") || "-";
  };
  const job = async (actor: "customer" | "foreman") => {
    const page = (await get(actor, "/jobs/job", getJobRoute.output)).job;
    const followed = page.tripVisit?.visitId ?? page.todayVisitId;
    const ids: string[] = [...(followed ? [followed] : []), ...(page.otherLiveVisits ?? []).map(({ visitId }: any) => visitId)];
    return (await Promise.all(ids.map(async (id) => {
      const live = await get(actor, `/visits/${id}/live`, actor === "customer" ? customerLiveVisitSchema : foremanVisitControlSchema);
      if (actor === "customer" && id === followed) expect(page.visit).toMatchObject({ visitId: id, status: live.live.status });
      return [id, live.live?.status, live.arrivalMap?.travelers.length && "map"].filter(Boolean).join(" ");
    }))).join(", ") || "-";
  };
  const customer = await now("customer");
  const bookings = (await get("customer", "/jobs", getJobsRoute.output)).live?.visit;
  expect(bookings ? `${bookings.visitId} ${bookings.status}` : "not live").toBe(/later|-/.test(customer) ? "not live" : customer);
  const { rows } = await get("worker", "/shifts?segment=upcoming", listShiftsRoute.output);
  const row = currentShift<any>(rows, Date.now());
  const own = row && (await f.sync("worker")).upserts.find(({ kind, resourceId }) => kind === "worker_field_shift" && resourceId === row.assignment.id)?.value;
  const progress = { 0: "confirmed", 1: "on_the_way", 2: "on_site", 4: "departed" }[nowProgress(own)];
  return { customer, customerJob: await job("customer"), foreman: await now("foreman"), foremanJob: await job("foreman"),
    worker: row ? `${row.shift.visitId} ${progress} ${row.nextAction}` : "-" };
}

type Screens = Awaited<ReturnType<typeof screens>>;
type Clock = (moment: number) => void;
const trip = 180 * minute;
// 01:00 in Madrid.
const nightStart = Date.parse("2026-11-25T00:00:00Z");
const bookNight = (f: Field, startsAt: number) => f.db.batch(["visit_windows", "shifts", "assignments"].map((table) =>
  f.db.prepare(`UPDATE ${table} SET starts_at = ?, ends_at = ?`).bind(startsAt, nightStart + 60 * minute)));
const inAndOut = async (f: Field, at: Clock) => {
  at(start); await attend(f, "worker", "assignment", "arrival");
  at(start + minute); await attend(f, "worker", "assignment", "departure");
};
const twoTrips = async (f: Field, at: Clock) => {
  await addVisit(f, end + 30 * minute, end + 90 * minute, "worker");
  at(end - 20 * minute); await f.setOff("helper", "second-assignment", "crew_only"); await share(f, "helper", "visit");
  at(end - 10 * minute); await f.setOff("worker", "next-assignment", "crew_and_customer"); await share(f, "worker", "next");
};
const twoTripsRead: Screens = { customer: "next on_the_way", customerJob: "next on_the_way map, visit on_the_way map",
  foreman: "next on_the_way", foremanJob: "next map, visit map", worker: "next on_the_way check_in" };

const announce = async (f: Field, startsAt: number, endsAt: number, revision = 0) => expect((await f.rawCall("foreman", "POST", updatePath,
  operation(`announce-${revision}`, { id: `announced-${revision}`, kind: "on_the_way", band: { startsAt, endsAt } }, revision), `announce-${revision}`)).status).toBe(200);
const crewStamp = (f: Field, kind: "cover_arranging" | "crew_confirmed") => f.db.prepare(`INSERT INTO customer_updates
  (id, visit_id, actor_id, kind, next_update_at, recorded_at) VALUES (?1, 'visit', 'foreman', ?1, ?2, ?3)`)
  .bind(kind, kind === "cover_arranging" ? start : null, Date.now()).run();
/** The customer agrees to half an hour later, which releases the crew. */
const moveVisit = (f: Field) => f.db.batch([
  f.db.prepare("UPDATE visit_windows SET state = 'superseded' WHERE id = 'window'"),
  f.db.prepare(`INSERT INTO visit_windows (id, visit_id, replaces_window_id, starts_at, ends_at, expires_at, provider_authorized, proposed_at, proposed_by,
    confirmed_at, confirmed_by, state) VALUES ('moved', 'visit', 'window', ?1, ?2, ?1, 1, ?3, 'foreman', ?3, 'customer', 'confirmed')`)
    .bind(start + 30 * minute, end + 30 * minute, Date.now()),
  f.db.prepare("UPDATE assignments SET state = 'released' WHERE state = 'confirmed'"),
]);

const states: [state: string, arrange: (f: Field, at: Clock) => Promise<void>, expected: Screens][] = [
  ["confirmed", async (_, at) => { at(start - 60 * minute); },
    { customer: "visit later", customerJob: "visit confirmed", foreman: "visit later", foremanJob: "visit", worker: "visit confirmed view_shift" }],
  ["tapped too early", async (f, at) => {
    at(start - trip - minute); await f.setOff("worker", "assignment", "crew_and_customer"); at(start - trip + 20 * minute);
  }, { customer: "visit later", customerJob: "visit confirmed", foreman: "visit later", foremanJob: "visit", worker: "visit confirmed view_shift" }],
  ["on the way without sharing", async (f, at) => { at(start - 60 * minute); await f.setOff("worker", "assignment", "crew_and_customer"); },
    { customer: "visit on_the_way", customerJob: "visit on_the_way", foreman: "visit on_the_way", foremanJob: "visit", worker: "visit on_the_way check_in" }],
  ["on the way and sharing", async (f, at) => {
    at(start - 60 * minute); await f.setOff("worker", "assignment", "crew_and_customer"); await share(f, "worker", "visit");
  }, { customer: "visit on_the_way", customerJob: "visit on_the_way map", foreman: "visit on_the_way", foremanJob: "visit map", worker: "visit on_the_way check_in" }],
  ["late, on the way after the booked end", async (f, at) => {
    at(end + 10 * minute); await f.setOff("worker", "assignment", "crew_and_customer"); await share(f, "worker", "visit");
  }, { customer: "visit on_the_way", customerJob: "visit on_the_way map", foreman: "visit on_the_way", foremanJob: "visit map", worker: "visit on_the_way check_in" }],
  ["announced by its foreman, with nobody recorded as set off", async (f, at) => {
    at(start - 60 * minute); await announce(f, start - 5 * minute, start + 5 * minute); at(start);
  }, { customer: "visit on_the_way", customerJob: "visit on_the_way", foreman: "visit on_the_way", foremanJob: "visit", worker: "visit confirmed check_in" }],
  ["announced by its foreman for a time that has passed", async (f, at) => {
    at(start - 60 * minute); await announce(f, start - 50 * minute, start - 40 * minute); at(start - 40 * minute);
  }, { customer: "visit later", customerJob: "visit", foreman: "visit later", foremanJob: "visit", worker: "visit confirmed view_shift" }],
  ["announced by its foreman before its trip opens", async (f, at) => {
    at(start - trip - 10 * minute); await announce(f, start - 5 * minute, start + 5 * minute); at(start - trip - 1);
  }, { customer: "visit later", customerJob: "visit confirmed", foreman: "visit later", foremanJob: "-", worker: "visit confirmed view_shift" }],
  ["announced by its foreman, then left by everyone within the estimate", async (f, at) => {
    at(start - 60 * minute); await announce(f, start - 5 * minute, end); await inAndOut(f, at);
  }, { customer: "visit confirmed", customerJob: "visit confirmed", foreman: "visit confirmed", foremanJob: "visit", worker: "visit departed view_shift" }],
  ["announced by its foreman, then moved within the same trip", async (f, at) => {
    at(start - 60 * minute); await announce(f, start - 5 * minute, start + 5 * minute); at(start - 50 * minute); await moveVisit(f); at(start - 40 * minute);
  }, { customer: "visit later", customerJob: "visit", foreman: "visit later", foremanJob: "visit", worker: "-" }],
  ["looking for cover, then moved", async (f, at) => {
    at(start - 60 * minute); await crewStamp(f, "cover_arranging"); at(start - 50 * minute); await moveVisit(f); at(start - 40 * minute);
  }, { customer: "visit later", customerJob: "visit", foreman: "visit later", foremanJob: "visit", worker: "-" }],
  ["looking for cover, moved, then given a crew", async (f, at) => {
    at(start - 60 * minute); await crewStamp(f, "cover_arranging"); at(start - 50 * minute); await moveVisit(f); at(start - 40 * minute); await crewStamp(f, "crew_confirmed");
  }, { customer: "visit later", customerJob: "visit confirmed", foreman: "visit later", foremanJob: "visit", worker: "-" }],
  ["looking for cover", async (f, at) => { at(start - 60 * minute); await crewStamp(f, "cover_arranging"); },
    { customer: "visit later", customerJob: "visit cover_arranging", foreman: "visit later", foremanJob: "visit", worker: "visit confirmed view_shift" }],
  ["announced by its foreman, moved, then announced again", async (f, at) => {
    at(start - 60 * minute); await announce(f, start - 5 * minute, start + 5 * minute); at(start - 50 * minute); await moveVisit(f);
    at(start - 40 * minute); await announce(f, start + 25 * minute, start + 35 * minute, 1);
  }, { customer: "visit on_the_way", customerJob: "visit on_the_way", foreman: "visit on_the_way", foremanJob: "visit", worker: "-" }],
  ["on the way past the estimate its lead sent", async (f, at) => {
    at(start - 60 * minute); await f.setOff("worker", "assignment", "crew_and_customer"); at(start - 40 * minute);
  }, { customer: "visit on_the_way", customerJob: "visit on_the_way", foreman: "visit on_the_way", foremanJob: "visit", worker: "visit on_the_way check_in" }],
  ["on the way past the estimate its foreman sent", async (f, at) => {
    at(start - 60 * minute); await announce(f, start - 50 * minute, start - 40 * minute); at(start - 55 * minute); await f.setOff("helper", "second-assignment", "crew_only");
    at(start - 40 * minute);
  }, { customer: "visit on_the_way", customerJob: "visit on_the_way", foreman: "visit on_the_way", foremanJob: "visit", worker: "visit confirmed view_shift" }],
  ["on site before the booked start", async (f, at) => {
    at(start - 25 * minute); await f.setOff("worker", "assignment", "crew_and_customer"); at(start - 20 * minute); await attend(f, "worker", "assignment", "arrival");
  }, { customer: "visit on_site", customerJob: "visit on_site", foreman: "visit on_site", foremanJob: "visit", worker: "visit on_site check_out" }],
  ["on site until the trip closes", async (f, at) => { at(start); await attend(f, "worker", "assignment", "arrival"); at(end + trip - 1); },
    { customer: "visit on_site", customerJob: "visit on_site", foreman: "visit on_site", foremanJob: "visit", worker: "visit on_site check_out" }],
  ["on site past the close of its trip", async (f, at) => { at(start); await attend(f, "worker", "assignment", "arrival"); at(end + trip); },
    { customer: "-", customerJob: "visit confirmed", foreman: "-", foremanJob: "visit", worker: "-" }],
  ["left by one of two on site", async (f, at) => {
    at(start); await attend(f, "helper", "second-assignment", "arrival"); await inAndOut(f, at);
  }, { customer: "visit on_site", customerJob: "visit on_site", foreman: "visit on_site", foremanJob: "visit", worker: "visit departed view_shift" }],
  ["under review after a check-in on the way", async (f, at) => {
    at(start - 60 * minute); await f.setOff("worker", "assignment", "crew_and_customer"); await share(f, "worker", "visit");
    at(start - 55 * minute); await attend(f, "worker", "assignment", "arrival", "needs_review");
  }, { customer: "visit later", customerJob: "visit confirmed", foreman: "visit later", foremanJob: "visit", worker: "visit confirmed check_out" }],
  ["under review after its booked end", async (f, at) => {
    at(end + minute); await f.setOff("worker", "assignment", "crew_and_customer"); at(end + 2 * minute); await attend(f, "worker", "assignment", "arrival", "needs_review");
  }, { customer: "-", customerJob: "visit confirmed", foreman: "-", foremanJob: "visit", worker: "visit confirmed check_out" }],
  ["left by everyone without Finish", inAndOut,
    { customer: "visit confirmed", customerJob: "visit confirmed", foreman: "visit confirmed", foremanJob: "visit", worker: "visit departed view_shift" }],
  ["left by everyone without Finish, after its booked end", async (f, at) => { await inAndOut(f, at); at(end + minute); },
    { customer: "-", customerJob: "visit confirmed", foreman: "-", foremanJob: "visit", worker: "-" }],
  ["left by everyone without Finish while the next visit's crew is on the way", async (f, at) => {
    await addVisit(f, end + 60 * minute, end + 120 * minute, "helper"); await inAndOut(f, at);
    at(end - 10 * minute); await f.setOff("helper", "next-assignment", "crew_and_customer"); await share(f, "helper", "next");
  }, { customer: "next on_the_way", customerJob: "next on_the_way map", foreman: "next on_the_way", foremanJob: "next map", worker: "visit departed view_shift" }],
  ["left by one while another is on the way", async (f, at) => {
    await inAndOut(f, at); at(start + 2 * minute); await f.setOff("helper", "second-assignment", "crew_only"); await share(f, "helper", "visit");
  }, { customer: "visit confirmed", customerJob: "visit confirmed", foreman: "visit on_the_way", foremanJob: "visit map", worker: "visit departed view_shift" }],
  ["finished", async (f, at) => {
    at(start); await attend(f, "worker", "assignment", "arrival"); at(start + 5 * minute);
    await f.db.batch([
      f.db.prepare("INSERT INTO customer_updates (id, visit_id, actor_id, kind, recorded_at) VALUES ('done', 'visit', 'foreman', 'finished', ?)").bind(Date.now()),
      f.db.prepare("UPDATE visits SET state = 'finished' WHERE id = 'visit'"),
    ]);
  }, { customer: "-", customerJob: "visit finished", foreman: "-", foremanJob: "-", worker: "-" }],
  ["cancelled while on the way", async (f, at) => {
    at(start - 60 * minute); await f.setOff("worker", "assignment", "crew_and_customer"); await share(f, "worker", "visit");
    const { revision } = (await f.db.prepare("SELECT revision FROM visits WHERE id = 'visit'").first<{ revision: number }>())!;
    expect((await f.rawCall("foreman", "POST", "/visits/visit/cancel", operation("cancel", { bookedWindowId: "window" }, revision), "cancel")).status).toBe(200);
  }, { customer: "-", customerJob: "-", foreman: "-", foremanJob: "-", worker: "-" }],
  ["without its only worker, released on the way", async (f, at) => {
    await f.db.prepare("DELETE FROM assignments WHERE id = 'second-assignment'").run();
    at(start - 60 * minute); await f.setOff("worker", "assignment", "crew_and_customer"); await share(f, "worker", "visit");
    await f.db.prepare("UPDATE assignments SET state = 'released' WHERE id = 'assignment'").run();
  }, { customer: "visit later", customerJob: "visit confirmed", foreman: "visit later", foremanJob: "visit", worker: "-" }],
  ["missed, with another the same day", async (f, at) => { await addVisit(f, end + 60 * minute, end + 120 * minute, "worker"); at(end + 61 * minute); },
    { customer: "next confirmed", customerJob: "next confirmed", foreman: "next confirmed", foremanJob: "next", worker: "next confirmed check_in" }],
  ["one of two with an open trip", twoTrips, twoTripsRead],
  ["on site while the next visit's crew is on the way", async (f, at) => {
    await addVisit(f, end + 30 * minute, end + 90 * minute, "helper"); at(start); await attend(f, "worker", "assignment", "arrival");
    at(end - 10 * minute); await f.setOff("helper", "next-assignment", "crew_and_customer"); await share(f, "helper", "next");
  }, { customer: "next on_the_way", customerJob: "next on_the_way map, visit on_site", foreman: "next on_the_way", foremanJob: "next map, visit",
    worker: "visit on_site check_out" }],
  ["on the way the evening before its night", async (f, at) => {
    await bookNight(f, nightStart); at(nightStart - 90 * minute); await f.setOff("worker", "assignment", "crew_and_customer"); await share(f, "worker", "visit");
  }, { customer: "visit on_the_way", customerJob: "visit on_the_way map", foreman: "visit on_the_way", foremanJob: "visit map", worker: "visit on_the_way check_in" }],
  ["on site since before midnight", async (f, at) => {
    await bookNight(f, nightStart - 120 * minute); at(nightStart - 120 * minute); await attend(f, "worker", "assignment", "arrival"); at(nightStart + 30 * minute);
  }, { customer: "visit on_site", customerJob: "visit on_site", foreman: "visit on_site", foremanJob: "visit", worker: "visit on_site check_out" }],
];

const staySignedIn = (f: Field) => f.db.prepare("UPDATE sessions SET expires_at = ?").bind(now + 48 * 60 * minute).run();

test.each(states)("a visit %s reads the same for its customer, foreman and worker on every screen", async (_state, arrange, expected) => {
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await staySignedIn(f);
    await arrange(f, (moment) => { clock.mockReturnValue(moment); });
    expect(await screens(f)).toEqual(expected);
  } finally { f.db.close(); clock.mockRestore(); }
}, 15_000);

test("a departure that outlives its estimate tells when the crew set off, not who or when they arrive", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await staySignedIn(f);
    const left = start - 60 * minute;
    clock.mockReturnValue(left); await f.setOff("worker", "assignment", "crew_and_customer");
    clock.mockReturnValue(left + 20 * minute);
    const live = customerLiveVisitSchema.parse((await f.rawCall("customer", "GET", livePath)).body.data);
    expect(live.live).toEqual({ step: "on_the_way", status: "on_the_way", since: left, source: null, arrival: null, nextUpdateAt: null });
    expect(live.arrivalMap?.travelers ?? []).toEqual([]);
    expect((await f.rawCall("customer", "GET", "/jobs/job")).body.data.job.visit)
      .toEqual({ visitId: "visit", status: "on_the_way", step: "on_the_way", arrivalWindow: null, source: null });
    expect((await f.rawCall("customer", "GET", "/home")).body.data.liveVisits)
      .toMatchObject([{ crewName: null, visit: { status: "on_the_way", arrival: null, source: { at: left, by: null } } }]);
    expect((await f.rawCall("outside", "GET", livePath)).status).toBe(404);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("a customer reads the same whether a worker tapped too early, has a check-in under review, or did nothing", async () => {
  const clock = spyOn(Date, "now");
  const at = (moment: number) => { clock.mockReturnValue(moment); };
  const customerReads = async (arrange: (f: Field) => Promise<void>) => {
    at(now);
    const f = await fixture();
    try {
      await staySignedIn(f);
      await arrange(f);
      at(start - 40 * minute);
      return await Promise.all(["/home", "/jobs", "/jobs/job", "/jobs/job?view=today", livePath].map(async (path) => {
        const { status, body } = await f.rawCall("customer", "GET", path);
        expect(status).toBe(200);
        // The departure itself was told to the customer, in a notice.
        return { ...body.data, unreadCount: null };
      }));
    } finally { f.db.close(); }
  };
  try {
    const nothing = await customerReads(async () => {});
    expect(await customerReads(async (f) => { at(start - trip - minute); await f.setOff("worker", "assignment", "crew_and_customer"); })).toEqual(nothing);
    expect(await customerReads(async (f) => {
      at(start - 60 * minute); await f.setOff("helper", "second-assignment", "crew_only");
      at(start - 50 * minute); await attend(f, "helper", "second-assignment", "arrival", "needs_review");
    })).toEqual(nothing);
  } finally { clock.mockRestore(); }
});

const stopWorkerd: (() => Promise<void>)[] = [];
afterAll(async () => { for (const stop of stopWorkerd) await stop(); });

// Production D1 has refused statements that SQLite here accepts, for their size, depth or memory.
async function onWorkerd() {
  const dir = await mkdtemp(join(tmpdir(), "field-live-workerd-"));
  stopWorkerd.push(() => rm(dir, { recursive: true, force: true }));
  const configPath = join(dir, "wrangler.json");
  await Bun.write(configPath, JSON.stringify({ name: "field-live-test", compatibility_date: "2026-11-01",
    d1_databases: [{ binding: "DB", database_name: "test", database_id: "test" }],
    ratelimits: [{ name: "LIMIT", namespace_id: "1", simple: { limit: 3, period: 60 } }] }));
  // In memory only: the developer's own local database under .wrangler is never opened.
  const proxy = await getPlatformProxy<{ DB: D1Database; LIMIT: RateLimit }>({ configPath, persist: false, remoteBindings: false });
  stopWorkerd.unshift(() => proxy.dispose());
  const workerd = proxy.env.DB;
  const migrations = new URL("../migrations/", import.meta.url);
  for (const file of [...new Bun.Glob("*.sql").scanSync(migrations.pathname)].sort()) {
    await workerd.prepare(await Bun.file(new URL(file, migrations)).text()).run();
  }
  const calls = { prepare: 0, batch: 0, query: 0 };
  const f = await fixture({
    prepare(sql: string) { calls.query++; return workerd.prepare(sql); },
    batch(statements: D1PreparedStatement[]) { calls.batch++; calls.query -= statements.length; return workerd.batch(statements); }, calls, close() {},
  } as unknown as D1Database & Pick<TestD1, "calls" | "close">);
  return { f, workerd, limit: proxy.env.LIMIT };
}

test("every read of a job with two open trips runs on workerd, also through its link", async () => {
  const { f } = await onWorkerd();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  try {
    await staySignedIn(f);
    await twoTrips(f, (moment) => { clock.mockReturnValue(moment); });
    await f.db.prepare("INSERT INTO link_targets (token, kind, resource_id, required_scope, expires_at) VALUES ('link', 'job_update', 'job', 'customer-context', ?)")
      .bind(end + trip).run();
    const prepare = spyOn(f.db, "prepare");
    expect(await screens(f)).toEqual(twoTripsRead);
    expect((await f.rawCall("customer", "GET", "/jobs/job?view=today")).body).toMatchObject({ data: { job: { visit: { visitId: "next", status: "on_the_way" } } } });
    expect((await f.rawCall("customer", "GET", "/links/link")).body).toMatchObject({ data: { kind: "job", record: { job: { otherLiveVisits: [{ visitId: "visit" }] } } } });
    expect(Math.max(...prepare.mock.calls.map(([sql]) => Buffer.byteLength(sql)))).toBeLessThanOrEqual(100_000);
  } finally { clock.mockRestore(); }
}, 30_000);

test("the departure notice, the position write, its withdrawal and both maps run on workerd", async () => {
  const { f, workerd, limit } = await onWorkerd();
  const clock = spyOn(Date, "now").mockReturnValue(now);
  try {
    expect((await f.ping("worker")).status).toBe(404);
    await f.setOff("worker", "assignment", "crew_and_customer");
    await f.setOff("helper", "second-assignment", "crew_only");
    expect((await workerd.prepare(`SELECT n.context_id, n.kind, e.kind AS effect FROM notifications n
      JOIN effect_outbox e ON e.resource_ref = n.id`).all()).results)
      .toEqual([{ context_id: "customer-context", kind: "crew_departed", effect: "notification_push" }]);
    expect((await f.ping("helper")).deliveries).toHaveLength(2);
    expect((await f.ping("worker", 12.03)).deliveries).toHaveLength(2);
    expect((await f.ping("helper")).deliveries).toHaveLength(1);
    expect((await f.map("customer"))?.travelers).toMatchObject([{ id: "crew:visit", label: "Provider", latitude: 12.03 }]);
    expect((await f.map("foreman"))?.travelers.map(({ id }) => id)).toEqual(["worker:worker", "worker:helper"]);
    f.topics.length = 0;
    expect((await f.rawCall("worker", "DELETE", locationPath)).status).toBe(200);
    expect(f.topics).toEqual(["provider-job:job", "customer-visit:visit"]);
    expect(await f.rows()).toEqual(["helper"]);

    expect((await f.ping("worker", 12.03)).status).toBe(200);
    expect((await f.rawCall("foreman", "GET", "/visits/visit/log")).status).toBe(200);
    expect((await f.dropout("helper", "second-assignment")).status).toBe(200);
    expect((await f.map("foreman"))?.travelers.map(({ id }) => id)).toEqual(["worker:worker"]);
    expect((await f.revokeRole("candidate")).status).toBe(200);
    expect((await f.rawCall("worker", "POST", "/session/end")).status).toBe(200);
    expect(await f.rows()).toEqual(["helper"]);

    f.env.LIVE_LOCATION_LIMIT = limit;
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await f.rawCall("foreman", "PUT", locationPath, { latitude: 12, longitude: 34 })).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  } finally { clock.mockRestore(); }
}, 30_000);
