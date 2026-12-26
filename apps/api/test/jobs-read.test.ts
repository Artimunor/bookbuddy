import { expect, spyOn, test } from "bun:test";
import type { HomeProjection } from "@plannearby/api-contract";
import { getBusinessOverviewRoute, getHandoffRoute, getHomeRoute, getJobRequestRoute, getJobRoute, getJobsRoute, getPlaceRoute, getVisitLiveRoute, notificationsRoute, operationIdHeader, resultSchema, syncRoute } from "@plannearby/api-contract";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { randomToken } from "../src/modules/auth/crypto";
import { hashSessionCredential } from "../src/modules/auth/session";
import { createCursorCodec } from "../src/modules/sync/cursor";
import { createTestD1, explainStatement, maxStatementCursors } from "./d1";
import type { TestD1 } from "./d1";

const now = Date.UTC(2026, 10, 24, 23, 45);
const minute = 60_000;
const old = now - 60 * minute;
const expiry = now + 30 * minute;
const base = "https://plannearby.test/api/v1";
const execution = { waitUntil() {}, passThroughOnException() {} };
const noAccess = { ok: false, error: { code: "NOT_FOUND" } };
const syncSecret = "test-job-sync-cursor-key-more-than-32-chars";

const users = ["owner", "other", "viewer", "foreman", "recipient", "admin", "backup", "worker", "helper"] as const;
type User = typeof users[number];

async function fixture() {
  const db = await createTestD1();
  const app = createApp().onError((error) => { throw error; });
  const env = { DB: db, SYNC_CURSOR_HMAC_KEY: syncSecret } as unknown as Bindings;
  const credentials = new Map<User, string>();
  try {
    await db.batch([
      db.prepare("INSERT INTO operating_areas(id,name,site_zone,polygon) VALUES ('area','Coarse area','Europe/Madrid','[0]')"),
      db.prepare(`INSERT INTO businesses(id,legal_name,public_name,verified_work_contact,catchment_id,state) VALUES
        ('business','Provider Ltd','Provider','provider@example.test','area','approved'),
        ('outside','Outside Ltd','Outside','outside@example.test','area','approved')`),
      ...users.map((id) => db.prepare(`INSERT INTO accounts(id,email_normalized,display_name,verified_at,state)
        VALUES (?,?,?,1,'active')`).bind(id, `${id}@example.test`, id)),
      ...users.map((id) => db.prepare("INSERT INTO account_contexts(id,account_id,role) VALUES (?,?,'customer')").bind(`${id}-customer`, id)),
      ...([
        ["foreman", "foreman"], ["recipient", "foreman"], ["admin", "provider_admin"], ["backup", "provider_admin"], ["worker", "worker"],
        ["helper", "worker"],
      ] as const).flatMap(([id, role]) => [
        db.prepare("INSERT INTO memberships VALUES (?,'business',?,'active')").bind(`${id}-member`, id),
        db.prepare(`INSERT INTO membership_roles(id,membership_id,business_id,account_id,role,granted_at)
          VALUES (?,?,'business',?,?,1)`).bind(`${id}-role`, `${id}-member`, id, role),
        db.prepare("INSERT INTO account_contexts VALUES (?,?,?,'business',?)").bind(`${id}-staff`, id, role, `${id}-role`),
      ]),
      ...await Promise.all(users.map(async (id) => {
        const credential = randomToken();
        credentials.set(id, credential);
        const contextId = ["owner", "other", "viewer"].includes(id) ? `${id}-customer` : `${id}-staff`;
        return db.prepare(`INSERT INTO sessions(id,account_id,secret_hash,active_context_id,device_id,issued_at,expires_at)
          VALUES (?,?,?,?,'device',1,?)`).bind(`${id}-session`, id, await hashSessionCredential(credential), contextId, now + 24 * 60 * minute);
      })),
      db.prepare(`INSERT INTO places(id,owner_id,alias,normalized_address,state) VALUES
        ('place','owner','Private alias','121 Private Street','pending_location'),
        ('elsewhere','other','Elsewhere','99 Other Street','pending_location')`),
      db.prepare(`INSERT INTO place_people(place_id,account_id,verified_from,history_from) VALUES
        ('place','owner',1,1),('elsewhere','other',1,1),('place','viewer',?,?)`).bind(old + 1, old + 1),
      db.prepare(`UPDATE places SET state='active', named_approver_id=owner_id, pin='{"latitude":0,"longitude":0}'`),
      db.prepare(`INSERT INTO place_grants(id,place_id,account_id,capability,issuer_id,valid_from) VALUES
        ('owner-approve','place','owner','approve','owner',1), ('viewer-view','place','viewer','view','owner',1)`),
      db.prepare(`INSERT INTO jobs(id,reference,business_id,place_id,requester_id,accountable_foreman_membership_id,origin,state) VALUES
        ('mine','BB-1','business','place','owner','foreman-member','plannearby','open'),
        ('unassigned','BB-2','business','place','owner',NULL,'plannearby','open'),
        ('not-mine','BB-3','business','elsewhere','other','recipient-member','plannearby','open'),
        ('other-provider','BB-4','outside','elsewhere','other',NULL,'plannearby','open')`),
      db.prepare(`INSERT INTO requests(job_id,original_text,original_language,arrival_arrangement,safe_note,submitted_at) VALUES
        ('mine','Door needs repair','en','requester','Private arrival note',?),
        ('unassigned','A new repair','en','to_be_arranged',NULL,?), ('not-mine','Elsewhere request','en','requester',NULL,?)`).bind(old, old + 2, old),
      db.prepare(`INSERT INTO job_handoffs(id,job_id,business_id,recipient_id,issuer_id,policy,offered_at,expires_at,state)
        VALUES ('offer','unassigned','business','recipient-member','admin','standard',?,?,'offered')`).bind(old + 3, expiry),
      db.prepare(`INSERT INTO job_grants(job_id,context_id,capability,valid_from,valid_until)
        VALUES ('unassigned','recipient-staff','intake',?,?)`).bind(old + 3, expiry),
      db.prepare(`INSERT INTO visits(id,job_id,kind,state) VALUES ('visit','mine','work','booked')`),
      db.prepare(`INSERT INTO visit_windows(id,visit_id,starts_at,ends_at,expires_at,provider_authorized,proposed_at,proposed_by,
        confirmed_at,confirmed_by,state) VALUES ('window','visit',?,?,?,1,?,'foreman',?,'owner','confirmed')`).bind(
        now + 5 * minute, now + 45 * minute, now + minute, old + minute, old + 2 * minute,
      ),
      db.prepare(`INSERT INTO terms_versions VALUES ('terms','business',1,'Provider Ltd','Terms','en','Consent','hash')`),
      db.prepare(`INSERT INTO quotes VALUES ('quote','unassigned')`),
      db.prepare(`INSERT INTO quote_versions(id,quote_id,job_id,business_id,no,author_id,terms_id,original_locale,scope,exclusions,
        net_minor,tax_minor,total_minor,currency,state) VALUES
        ('issued','quote','unassigned','business',1,'foreman','terms','en','Scope','',100,20,120,'EUR','draft'),
        ('internal','quote','unassigned','business',2,'foreman','terms','en','Private draft','',200,40,240,'EUR','draft')`),
      db.prepare(`UPDATE quote_versions SET state='issued', publisher_id='admin', issued_at=?, expires_at=? WHERE id='issued'`).bind(old + 5, expiry),
      db.prepare(`UPDATE quote_versions SET state='in_review' WHERE id='internal'`),
      db.prepare(`INSERT INTO commercial_reviews(id,quote_version_id,reviewer_id,backup_id,submitted_at,due_at,state)
        VALUES ('review','internal','admin','backup',?,?,'pending')`).bind(old + 6, expiry),
      db.prepare(`INSERT INTO business_grants(id,business_id,membership_id,capability,issuer_id,valid_from) VALUES
        ('review-right','business','admin-member','review_commercial','foreman',1),
        ('backup-right','business','backup-member','review_commercial','foreman',1)`),
      db.prepare(`INSERT INTO job_grants(job_id,context_id,capability,valid_from,valid_until) VALUES
        ('unassigned','admin-staff','reviewer',?,?), ('unassigned','backup-staff','backup',?,?)`)
        .bind(old, expiry + minute, old, expiry + minute),
    ]);
  } catch (error) { db.close(); throw error; }

  async function request(path: string, user: User, body?: unknown) {
    const { batch, query } = db.calls;
    const response = await app.request(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${credentials.get(user)}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(body instanceof Object && "operationId" in body ? { [operationIdHeader]: String(body.operationId) } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, env, execution);
    const exactLiveRead = body === undefined && path.startsWith("/visits/");
    expect(db.calls.batch - batch).toBe(exactLiveRead ? 0 : 1);
    expect(db.calls.query - query).toBe(exactLiveRead ? 1 : 0);
    if (body === undefined) expect(response.headers.get("cache-control")).toBe("private, no-store");
    return { status: response.status, body: await response.json() as unknown };
  }
  return { db, request };
}

test("Now, with and without a chosen place, and a place page stay clear of D1's cursor limit", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const prepare = spyOn(f.db, "prepare");
    for (const path of ["/home", "/home?placeId=place", "/places/place"]) expect((await f.request(path, "owner")).status).toBe(200);
    const statements = prepare.mock.calls.map(([sql]) => sql);
    prepare.mockRestore();
    expect(statements.length).toBeGreaterThan(0);
    for (const sql of statements) expect((await explainStatement(f.db, sql)).cursors).toBeLessThan(maxStatementCursors);
  } finally { f.db.close(); date.mockRestore(); }
});

test("customer pages honor current place access and history, publish only issued facts, and use site day in one D1 call", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const home = await f.request("/home?placeId=place", "owner");
    expect(resultSchema(getHomeRoute.output).parse(home.body)).toMatchObject({ data: { audience: "customer", liveVisits: [],
      upcoming: [{ jobId: "mine", journey: { step: "booked" } }], decisions: [{ jobId: "unassigned", kind: "review_quote", recordId: "issued" }] } });
    expect(JSON.stringify(home.body)).not.toMatch(/internal|Private draft|Private Street|Private arrival note/);
    const jobs = await f.request("/jobs", "owner");
    expect(resultSchema(getJobsRoute.output).parse(jobs.body)).toMatchObject({ data: { activeCount: 2,
      items: [{ jobId: "mine" }, { jobId: "unassigned" }] } });
    const detail = await f.request("/jobs/unassigned", "owner");
    expect(resultSchema(getJobRoute.output).parse(detail.body)).toMatchObject({ data: { job: { view: "whole", quote: { versionId: "issued" } } } });
    expect(JSON.stringify(detail.body)).not.toMatch(/internal|Private draft/);
    expect(resultSchema(getJobRoute.output).parse((await f.request("/jobs/mine?view=today", "owner")).body)).toMatchObject({ data: {
      job: { view: "today", visit: { status: "confirmed", step: null }, crewNames: [] },
    } });
    expect(await f.request("/jobs/not-mine", "owner")).toMatchObject({ status: 404, body: noAccess });
    expect(await f.request("/home?placeId=elsewhere", "owner")).toMatchObject({ status: 404, body: noAccess });
    expect(await f.request("/jobs/mine", "viewer")).toMatchObject({ status: 404, body: noAccess });
    expect((await f.request("/home", "viewer")).body).toMatchObject({ data: { decisions: [], recent: expect.arrayContaining([{ jobId: "unassigned", recordId: "issued", kind: "quote_issued", at: old + 5, by: "admin" }]) } });
    await f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE id = 'viewer-view'").bind(now).run();
    expect(await f.request("/jobs/unassigned", "viewer")).toMatchObject({ status: 404, body: noAccess });
    date.mockReturnValue(expiry);
    expect((await f.request("/home", "owner")).body).toMatchObject({ data: { decisions: [], liveVisits: [{ jobId: "mine" }] } });
  } finally { f.db.close(); date.mockRestore(); }
});

const grant = (db: TestD1, id: string, user: User, capability: string, from: number) => db.prepare(`INSERT INTO place_grants
  (id, place_id, account_id, capability, issuer_id, valid_from) VALUES (?, 'place', ?, ?, 'owner', ?)`).bind(id, user, capability, from);
/** Times proposed for the approved work of 'unassigned', which the business's one carpenter could do. */
const proposeTimes = (db: TestD1) => db.batch([
  db.prepare("UPDATE jobs SET trade = 'carpentry' WHERE id = 'unassigned'"),
  db.prepare(`INSERT INTO approvals(id, quote_version_id, account_id, grant_id, terms_hash, decision, at)
    VALUES ('approval', 'issued', 'owner', 'owner-approve', 'hash', 'approve', ?)`).bind(old + 6),
  db.prepare("UPDATE quote_versions SET state = 'approved' WHERE id = 'issued'"),
  db.prepare("INSERT INTO member_skills VALUES ('worker-member', 'carpentry')"),
  db.prepare("INSERT INTO member_languages VALUES ('worker-member', 'es')"),
  db.prepare(`INSERT INTO eligibility_checks (id, business_id, membership_id, trade, work_language, scope, state, checked_by, checked_at, valid_until)
    VALUES ('check', 'business', 'worker-member', 'carpentry', 'es', 'internal', 'approved', 'admin', 1, ?)`).bind(now + 7 * 24 * 60 * minute),
  db.prepare(`INSERT INTO availability_intervals (id, membership_id, week_day_or_date, starts_at, ends_at, kind, source, open_to_cover, recorded_by, recorded_at)
    VALUES ('hours', 'worker-member', '2026-11-25', ?, ?, 'available', 'worker', 1, 'worker', 1)`).bind(now + 30 * minute, now + 300 * minute),
  db.prepare("INSERT INTO visits (id, job_id, kind, state) VALUES ('planned', 'unassigned', 'assessment', 'planned')"),
  db.prepare(`INSERT INTO visit_windows (id, visit_id, starts_at, ends_at, expires_at, provider_authorized, proposed_at, proposed_by, state)
    VALUES ('proposed', 'planned', ?, ?, ?, 1, ?, 'foreman', 'proposed')`).bind(now + 60 * minute, now + 90 * minute, expiry, old + 7),
]);
const whoMayConfirm: [string, (db: TestD1) => D1PreparedStatement[], User, boolean][] = [
  ["for its named approver, who has no booking grant", () => [], "owner", true],
  ["for a named approver whose approval grant has ended", (db) => [db.prepare("UPDATE place_grants SET revoked_at = ? WHERE id = 'owner-approve'").bind(now)], "owner", false],
  ["for somebody with a booking grant", (db) => [grant(db, "viewer-book", "viewer", "book", 1)], "viewer", true],
  ["for somebody whose booking grant has not started", (db) => [grant(db, "viewer-book", "viewer", "book", now + 1)], "viewer", false],
  ["for somebody who may only look", () => [], "viewer", false],
  ["for the one who proposed them", (db) => [grant(db, "owner-book", "owner", "book", 1), db.prepare("UPDATE visit_windows SET proposed_by = 'owner' WHERE id = 'proposed'")], "owner", false],
  ["after the contract was withdrawn", (db) => [db.prepare(`INSERT INTO contract_notices
    (id, job_id, quote_version_id, account_id, terms_hash, kind, at, notice_text, notice_locale)
    VALUES ('withdrawal', 'unassigned', 'issued', 'owner', 'hash', 'withdrawal', ?, 'I withdraw.', 'en')`).bind(now)], "owner", false],
  ["after another job took the crew", (db) => [
    db.prepare("INSERT INTO visits (id, job_id, kind, state) VALUES ('rival', 'not-mine', 'work', 'booked')"),
    db.prepare(`INSERT INTO visit_windows (id, visit_id, starts_at, ends_at, expires_at, provider_authorized, proposed_at, proposed_by, confirmed_at, confirmed_by, state)
      VALUES ('rival-window', 'rival', ?1, ?2, ?1, 1, ?3, 'foreman', ?3, 'other', 'confirmed')`).bind(now + 75 * minute, now + 120 * minute, old + 8),
    db.prepare("INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state) VALUES ('rival-shift', 'rival', ?, ?, 'carpentry', 'es', 'planned')")
      .bind(now + 75 * minute, now + 120 * minute),
    db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('rival-slot', 'rival-shift', 1, 1)"),
  ], "owner", false],
  ["after another visit took the place", (db) => [db.prepare("UPDATE visit_windows SET ends_at = ? WHERE id = 'window'").bind(now + 61 * minute)], "owner", false],
  ["after the business was suspended", (db) => [db.prepare("UPDATE businesses SET state = 'suspended' WHERE id = 'business'")], "owner", false],
];
test.each(whoMayConfirm)("proposed visit times ask for a decision %s only where confirming them works", async (_case, arrange, user, decides) => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await proposeTimes(f.db);
    await f.db.batch(arrange(f.db));
    expect((await f.request("/home", user)).body).toMatchObject({ data: { decisions: decides
      ? [{ jobId: "unassigned", kind: "pick_window", recordId: "proposed", sent: { by: "foreman" }, dueAt: expiry }] : [] } });
    const { data } = (await f.request("/jobs/unassigned", user)).body as { data: { job: { nextStep: { kind: string } } } };
    expect(data.job.nextStep.kind === "pick_window").toBe(decides);
    const confirmed = await f.request("/windows/proposed/confirm", user, { operationId: "confirm", expectedRevision: 0, payload: { approvedQuoteVersionId: "issued" } });
    expect(confirmed.status === 200).toBe(decides);
  } finally { f.db.close(); date.mockRestore(); }
});

/** Another active place with one job, requested by its owner and booked for the given window. */
const bookAt = (db: TestD1, { place, owner, job, reference, submittedAt = old, startsAt, endsAt }:
  { place: string; owner: User; job: string; reference: string; submittedAt?: number; startsAt: number; endsAt: number }) => db.batch([
  db.prepare("INSERT INTO places(id,owner_id,alias,normalized_address,state) VALUES (?,?,?,?,'pending_location')").bind(place, owner, `Alias ${place}`, `Street ${place}`),
  db.prepare("INSERT INTO place_people(place_id,account_id,verified_from,history_from) VALUES (?,?,1,1)").bind(place, owner),
  db.prepare(`UPDATE places SET state='active', named_approver_id=owner_id, pin='{"latitude":0,"longitude":0}' WHERE id=?`).bind(place),
  db.prepare("INSERT INTO place_grants(id,place_id,account_id,capability,issuer_id,valid_from) VALUES (?,?,?,'approve',?,1)").bind(`${place}-approve`, place, owner, owner),
  db.prepare("INSERT INTO jobs(id,reference,business_id,place_id,requester_id,origin,state) VALUES (?,?,'business',?,?,'plannearby','open')").bind(job, reference, place, owner),
  db.prepare("INSERT INTO requests(job_id,original_text,original_language,arrival_arrangement,submitted_at) VALUES (?,'Repair','en','requester',?)").bind(job, submittedAt),
  db.prepare("INSERT INTO visits(id,job_id,kind,state) VALUES (?,?,'work','booked')").bind(`${job}-visit`, job),
  db.prepare(`INSERT INTO visit_windows(id,visit_id,starts_at,ends_at,expires_at,provider_authorized,proposed_at,proposed_by,
    confirmed_at,confirmed_by,state) VALUES (?,?,?,?,?,1,?,'foreman',?,?,'confirmed')`)
    .bind(`${job}-window`, `${job}-visit`, startsAt, endsAt, startsAt, old + minute, old + 2 * minute, owner),
  db.prepare("INSERT INTO quotes VALUES (?,?)").bind(`${job}-quote`, job),
  db.prepare(`INSERT INTO quote_versions(id,quote_id,job_id,business_id,no,author_id,terms_id,original_locale,scope,exclusions,
    net_minor,tax_minor,total_minor,currency,state) VALUES (?,?,?,'business',1,'foreman','terms','en','Scope','',100,20,120,'EUR','draft')`)
    .bind(`${job}-issued`, `${job}-quote`, job),
  db.prepare("UPDATE quote_versions SET state='issued', publisher_id='admin', issued_at=?, expires_at=? WHERE id=?").bind(old + 6, expiry + minute, `${job}-issued`),
]);

test("Now without a place covers every place of its reader, and a requested place still narrows it", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await bookAt(f.db, { place: "a-idle", owner: "owner", job: "alternate", reference: "BB-5", startsAt: now + 10 * minute, endsAt: now + 30 * minute });
    const home = async (path = "/home") => {
      const { data } = resultSchema(getHomeRoute.output).parse((await f.request(path, "owner")).body) as { data?: HomeProjection };
      if (data?.audience !== "customer") throw new Error("Expected the customer home");
      return { place: data.place?.placeId, live: data.liveVisits.map(({ jobId, place }) => [jobId, place?.alias]),
        decisions: data.decisions.map(({ jobId, place }) => [jobId, place.alias]), upcoming: data.upcoming.map(({ jobId }) => jobId),
        recent: [...new Set(data.recent.map(({ jobId }) => jobId))].sort() };
    };
    const mine = ["mine", "Private alias"], alternate = ["alternate", "Alias a-idle"];
    const decisions = [["unassigned", "Private alias"], alternate], recent = ["alternate", "mine", "unassigned"];
    expect(await home()).toEqual({ place: "place", live: [], decisions, upcoming: ["mine", "alternate"], recent });
    date.mockReturnValue(now + 6 * minute);
    expect(await home()).toEqual({ place: "place", live: [mine], decisions, upcoming: ["alternate"], recent });
    expect(await home("/home?placeId=place")).toEqual({ place: "place", live: [mine], decisions: [decisions[0]], upcoming: [], recent: ["mine", "unassigned"] });
    expect(await home("/home?placeId=a-idle")).toEqual({ place: "a-idle", live: [], decisions: [alternate], upcoming: ["alternate"], recent: ["alternate"] });
    date.mockReturnValue(now + 11 * minute);
    expect(await home()).toMatchObject({ place: "place", live: [mine, alternate], upcoming: [] });
    date.mockReturnValue(now + 46 * minute);
    expect(await home()).toEqual({ place: "a-idle", live: [], decisions: [], upcoming: [], recent });
    // A crew on the way comes first, also past the booked end and before a visit elsewhere that has started.
    await f.db.batch([
      f.db.prepare("INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state) VALUES ('shift', 'alternate-visit', ?, ?, 'carpentry', 'es', 'planned')").bind(now + 10 * minute, now + 30 * minute),
      f.db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('slot', 'shift', 1, 0)"),
      f.db.prepare(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
        VALUES ('assignment', 'slot', 'worker-member', 'ordinary', 'confirmed', 'foreman', 3, ?, ?)`).bind(now + 10 * minute, now + 30 * minute),
      f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, assignment_id, actor_id, kind, at, band_start, band_end)
        VALUES ('off', 'alternate-visit', 'assignment', 'worker', 'setting_off', ?1, ?1, ?2)`).bind(now + minute, now + 11 * minute),
    ]);
    date.mockReturnValue(now + 11 * minute);
    expect(await home()).toMatchObject({ place: "a-idle", live: [alternate, mine] });
    date.mockReturnValue(now + 46 * minute);
    expect(await home()).toMatchObject({ place: "a-idle", live: [alternate] });
  } finally { f.db.close(); date.mockRestore(); }
});

test("Now without a place never shows another account's place, one whose access has ended, or what a limited reader may not see", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const live = { startsAt: now - 5 * minute, endsAt: now + 45 * minute };
    await bookAt(f.db, { place: "foreign", owner: "other", job: "foreign-job", reference: "BB-6", ...live });
    await bookAt(f.db, { place: "shared", owner: "other", job: "shared-job", reference: "BB-7", ...live });
    await f.db.batch([
      f.db.prepare("INSERT INTO place_people(place_id,account_id,verified_from,history_from) VALUES ('shared','viewer',1,1), ('shared','owner',1,?)").bind(now),
      f.db.prepare(`INSERT INTO place_grants(id,place_id,account_id,capability,issuer_id,valid_from) VALUES
        ('shared-viewer','shared','viewer','view','other',1), ('shared-owner','shared','owner','view','other',1)`),
    ]);
    const home = async (user: User) => {
      const { body } = await f.request("/home", user);
      const { data } = resultSchema(getHomeRoute.output).parse(body) as { data?: HomeProjection };
      if (data?.audience !== "customer") throw new Error("Expected the customer home");
      return { text: JSON.stringify(body), place: data.place?.placeId, live: data.liveVisits.map(({ jobId }) => jobId), upcoming: data.upcoming.map(({ jobId }) => jobId),
        decisions: data.decisions.map(({ jobId }) => jobId), recent: [...new Set(data.recent.map(({ jobId }) => jobId))].sort() };
    };
    const hidden = /foreign|not-mine|other-provider|Elsewhere|Alias foreign/;

    // A viewer decides nothing, and reads no job from before their access: 'mine' at the first place.
    const viewer = await home("viewer");
    expect(viewer).toMatchObject({ place: "shared", live: ["shared-job"], upcoming: [], decisions: [], recent: ["shared-job", "unassigned"] });
    expect(viewer.text).not.toMatch(hidden);
    expect(viewer.text).not.toMatch(/"mine"|BB-1"/);
    // The owner of one place was let into the shared one after its job was requested.
    const owner = await home("owner");
    expect(owner).toMatchObject({ place: "place", live: [], upcoming: ["mine"], decisions: ["unassigned"], recent: ["mine", "unassigned"] });
    expect(owner.text).not.toMatch(hidden);
    expect(owner.text).not.toMatch(/shared/);

    const without = { place: "place", live: [], upcoming: [], decisions: [], recent: ["unassigned"] };
    const ended = async () => {
      const read = await home("viewer");
      expect(read).toMatchObject(without);
      expect(read.text).not.toMatch(/shared|BB-7/);
      expect(await f.request("/home?placeId=shared", "viewer")).toMatchObject({ status: 404, body: noAccess });
    };
    await f.db.prepare("UPDATE place_grants SET valid_until = ? WHERE id = 'shared-viewer'").bind(now).run();
    await ended();
    await f.db.prepare("UPDATE place_grants SET valid_until = NULL, valid_from = ? WHERE id = 'shared-viewer'").bind(now + 1).run();
    await ended();
    date.mockReturnValue(now + 1);
    expect(await home("viewer")).toMatchObject({ live: ["shared-job"] });
    date.mockReturnValue(now);
    await f.db.prepare("UPDATE place_grants SET valid_from = 1 WHERE id = 'shared-viewer'").run();
    await f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE id = 'shared-viewer'").bind(now).run();
    await ended();

    await f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE id = 'viewer-view'").bind(now).run();
    expect(await home("viewer")).toMatchObject({ place: undefined, live: [], upcoming: [], decisions: [], recent: [] });
  } finally { f.db.close(); date.mockRestore(); }
});

test("Now shows a reader without approval at one place and with only a view of priced work at another nothing to decide and no price", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await bookAt(f.db, { place: "shared", owner: "other", job: "shared-job", reference: "BB-7", startsAt: now + 10 * minute, endsAt: now + 30 * minute });
    await f.db.batch([
      f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE id = 'owner-approve'").bind(now),
      f.db.prepare("INSERT INTO place_people(place_id,account_id,verified_from,history_from) VALUES ('shared','owner',1,1)"),
      f.db.prepare(`INSERT INTO place_grants(id,place_id,account_id,capability,issuer_id,valid_from) VALUES
        ('viewer-approve','place','viewer','approve','owner',1), ('shared-owner','shared','owner','view','other',1)`),
      f.db.prepare("UPDATE places SET named_approver_id = 'viewer' WHERE id = 'place'"),
      f.db.prepare(`INSERT INTO bills (id, job_id, business_id, number, version, net_minor, tax_minor, total_minor, currency, line_items,
        issued_at, due_at, state) VALUES ('shared-bill', 'shared-job', 'business', 'INV-7', 1, 100, 20, 120, 'EUR',
        '[{"originalLabel":"Door","originalLanguage":"en","netMinor":100,"taxMinor":20}]', ?, ?, 'issued')`).bind(old + 8, expiry),
    ]);
    const { data } = resultSchema(getHomeRoute.output).parse((await f.request("/home", "owner")).body) as { data?: HomeProjection };
    const place = { placeId: "place", alias: "Private alias" }, booked = { step: "booked", cancelled: false, complete: false } as const;
    const common = { title: null, siteZone: "Europe/Madrid", journey: booked, state: "open", finalAt: null, providerName: "Provider", live: false } as const;
    const upcoming = (visitId: string, startsAt: number, endsAt: number) => ({ visitId, window: { startsAt, endsAt } });
    const moment = (jobId: string, recordId: string, kind: string, at: number, by: string | null) => ({ jobId, recordId, kind, at, by });
    expect<unknown>(data).toEqual({
      audience: "customer", unreadCount: 0, unreadMessages: { jobs: 0, sessions: 0 }, place, liveVisits: [], decisions: [],
      upcoming: [
        { ...common, jobId: "mine", reference: "BB-1", place, nextVisit: upcoming("visit", now + 5 * minute, now + 45 * minute),
          nextStep: { kind: "visit", recordId: "visit", at: now + 5 * minute, waitingOn: null } },
        { ...common, jobId: "shared-job", reference: "BB-7", place: { placeId: "shared", alias: "Alias shared" },
          nextVisit: upcoming("shared-job-visit", now + 10 * minute, now + 30 * minute),
          nextStep: { kind: "wait_for_approver", recordId: null, at: null, waitingOn: "other" } },
      ],
      recent: [
        moment("shared-job", "shared-job-window", "visit_booked", old + 2 * minute, "other"), moment("mine", "window", "visit_booked", old + 2 * minute, "owner"),
        moment("shared-job", "shared-job-issued", "quote_issued", old + 6, "admin"), moment("unassigned", "issued", "quote_issued", old + 5, "admin"),
        moment("unassigned", "unassigned", "requested", old + 2, "owner"), moment("mine", "mine", "requested", old, "owner"),
        moment("shared-job", "shared-job", "requested", old, "other"),
      ],
    });
  } finally { f.db.close(); date.mockRestore(); }
});

test("switching context swaps Now between a person's own places and their work, without mixing them", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await f.db.prepare("INSERT INTO account_preferences (account_id) VALUES ('foreman')").run();
    await bookAt(f.db, { place: "own", owner: "foreman", job: "own-job", reference: "BB-8", startsAt: now + 10 * minute, endsAt: now + 30 * minute });
    const home = async () => JSON.stringify((await f.request("/home", "foreman")).body);
    const switchTo = async (contextId: string) => expect((await f.request("/session/context", "foreman",
      { operationId: `to-${contextId}`, payload: { contextId } })).status).toBe(200);
    const atWork = async () => {
      const text = await home();
      expect(JSON.parse(text)).toMatchObject({ data: { audience: "foreman", laterVisits: [{ jobId: "mine" }] } });
      expect(text).not.toMatch(/own-job|Alias own|BB-8/);
    };
    await atWork();
    await switchTo("foreman-customer");
    const text = await home();
    expect(JSON.parse(text)).toMatchObject({ data: { audience: "customer", place: { placeId: "own" }, liveVisits: [], upcoming: [{ jobId: "own-job" }] } });
    expect(text).not.toMatch(/"mine"|BB-1"|unassigned|Private alias/);
    expect(await f.request("/home?placeId=place", "foreman")).toMatchObject({ status: 404, body: noAccess });
    await switchTo("foreman-staff");
    await atWork();
  } finally { f.db.close(); date.mockRestore(); }
});

test("whole-job visit summary selects the site-day visit and is only visible to its requester", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const start = now + 5 * minute, end = now + 15 * minute;
    await f.db.batch([
      f.db.prepare("UPDATE place_people SET history_from = ? WHERE place_id = 'place' AND account_id = 'viewer'").bind(old),
      f.db.prepare(`INSERT INTO customer_updates (id, visit_id, actor_id, kind, band_start, band_end, recorded_at)
        VALUES ('travel', 'visit', 'foreman', 'on_the_way', ?, ?, ?)`).bind(start, end, now),
    ]);
    const summary = { visitId: "visit", status: "on_the_way", step: "on_the_way", arrivalWindow: { start, end, siteZone: "Europe/Madrid" },
      source: { at: now, sharedByName: "foreman" } };
    const mine = await f.request("/jobs/mine", "owner");
    expect(mine.body).toMatchObject({ data: { audience: "customer", job: { view: "whole", hasTodayView: true, visit: summary } } });
    expect(resultSchema(getJobRoute.output).parse(mine.body)).toMatchObject({ data: { job: { visit: summary } } });
    expect((await f.request("/home", "owner")).body).toMatchObject({ data: { upcoming: [], liveVisits: [{ jobId: "mine",
      visit: { status: summary.status, step: summary.step, arrival: null, source: { at: summary.source.at, by: null } } }] } });
    const viewer = await f.request("/jobs/mine", "viewer");
    expect(viewer.body).toMatchObject({ data: { audience: "customer", job: { view: "whole", hasTodayView: true, todayVisitId: "visit" } } });
    expect(viewer.body).not.toHaveProperty("data.job.visit");
    const staff = await f.request("/jobs/mine", "foreman");
    expect(staff.body).toMatchObject({ data: { audience: "foreman", job: { view: "whole" } } });
    expect(staff.body).not.toHaveProperty("data.job.visit");
    date.mockReturnValue(end);
    expect((await f.request("/jobs/mine", "owner")).body).toMatchObject({ data: { job: {
      visit: { status: null, step: null, arrivalWindow: null, source: summary.source },
    } } });
    expect((await f.request("/home", "owner")).body).toMatchObject({ data: { liveVisits: [{ jobId: "mine", visit: { status: "confirmed", step: null } }] } });
    date.mockReturnValue(now - 2 * 60 * minute);
    const earlier = await f.request("/jobs/mine", "owner");
    expect(earlier.body).toMatchObject({ data: { job: { hasTodayView: false } } });
    expect(earlier.body).not.toHaveProperty("data.job.visit");
    expect(earlier.body).not.toHaveProperty("data.job.todayVisitId");
  } finally { f.db.close(); date.mockRestore(); }
});

test("Now identifies the selected visit even when an earlier same-day visit is still unfinished", async () => {
  const midday = Date.UTC(2026, 10, 25, 11);
  const laterStart = midday + 120 * minute, laterEnd = laterStart + 60 * minute;
  const clock = spyOn(Date, "now").mockReturnValue(midday);
  const f = await fixture();
  try {
    await f.db.batch([
      f.db.prepare("UPDATE visit_windows SET starts_at = ?, ends_at = ? WHERE id = 'window'").bind(laterStart, laterEnd),
      f.db.prepare("INSERT INTO visits (id, job_id, kind, state) VALUES ('morning', 'mine', 'work', 'booked')"),
      f.db.prepare(`INSERT INTO visit_windows (id, visit_id, starts_at, ends_at, expires_at, provider_authorized, proposed_at,
        proposed_by, confirmed_at, confirmed_by, state) VALUES ('morning-window', 'morning', ?, ?, ?, 1, ?, 'foreman', ?, 'owner', 'confirmed')`)
        .bind(midday - 180 * minute, midday - 120 * minute, now + minute, old + minute, old + 2 * minute),
    ]);
    const home = async () => resultSchema(getHomeRoute.output).parse((await f.request("/home?placeId=place", "owner")).body);
    expect(await home()).toMatchObject({ data: { liveVisits: [], upcoming: [{
      jobId: "mine", nextVisit: { visitId: "visit", window: { startsAt: laterStart, endsAt: laterEnd } },
    }] } });
    expect((await f.request("/jobs/mine", "owner")).body).toMatchObject({ data: { job: {
      nextVisit: { visitId: "visit" }, todayVisitId: "visit", visit: { visitId: "visit" },
    } } });
    const exact = await f.request("/visits/visit/live", "owner");
    expect(resultSchema(getVisitLiveRoute.output).parse(exact.body)).toMatchObject({ data: {
      visitId: "visit", window: { startsAt: laterStart, endsAt: laterEnd },
    } });
    expect(await f.request("/visits/visit/live", "other")).toMatchObject({ status: 404, body: noAccess });
    clock.mockReturnValue(laterStart);
    expect(await home()).toMatchObject({ data: { upcoming: [], liveVisits: [{ jobId: "mine", visit: { visitId: "visit" } }] } });
  } finally { f.db.close(); clock.mockRestore(); }
});

test("the job read names the visit whose trip is open, from the evening before midnight until three hours after its end", async () => {
  // 01:00 to 02:00 on the 25th in Madrid.
  const start = Date.UTC(2026, 10, 25), end = start + 60 * minute;
  const clock = spyOn(Date, "now");
  const f = await fixture();
  try {
    await f.db.batch([
      f.db.prepare("UPDATE place_people SET verified_from = 1, history_from = 1 WHERE account_id = 'viewer'"),
      f.db.prepare("UPDATE requests SET submitted_at = 2 WHERE job_id = 'mine'"),
      f.db.prepare("UPDATE visit_windows SET proposed_at = 1, confirmed_at = 2, starts_at = ?, ends_at = ? WHERE id = 'window'").bind(start, end),
    ]);
    const tripVisit = { visitId: "visit", window: { startsAt: start, endsAt: end } };
    const read = async (user: User, moment: number) => {
      clock.mockReturnValue(moment);
      const result = resultSchema(getJobRoute.output).parse((await f.request("/jobs/mine", user)).body);
      if (!result.ok || !("view" in result.data.job) || result.data.job.view !== "whole") throw new Error("Expected the whole job");
      return result.data.job;
    };
    for (const user of ["owner", "viewer", "foreman"] as const) {
      for (const moment of [start - 150 * minute, start - 180 * minute]) expect(await read(user, moment)).toMatchObject({ tripVisit, nextVisit: tripVisit });
      for (const moment of [end, end + 180 * minute - 1]) expect(await read(user, moment)).toMatchObject({ tripVisit, nextVisit: null });
      for (const moment of [start - 180 * minute - 1, end + 180 * minute]) expect(await read(user, moment)).not.toHaveProperty("tripVisit");
    }
    for (const moment of [start - 150 * minute, end + minute]) {
      expect(await read("owner", moment)).toMatchObject({ hasTodayView: true, todayVisitId: "visit", visit: { visitId: "visit" } });
      expect((await f.request("/jobs/mine?view=today", "owner")).status).toBe(200);
    }
    await f.db.prepare("UPDATE visits SET state = 'finished' WHERE id = 'visit'").run();
    expect(await read("foreman", end + minute)).not.toHaveProperty("tripVisit");
  } finally { f.db.close(); clock.mockRestore(); }
});

test("staff reads separate accountability, active intake, business oversight, and absent worker assignment", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const foreman = await f.request("/jobs", "foreman");
    expect(resultSchema(getJobsRoute.output).parse(foreman.body)).toMatchObject({ data: { audience: "foreman", activeCount: 1,
      list: { segment: "active", items: [{ jobId: "mine" }] } } });
    expect((await f.request("/home", "foreman")).body).toMatchObject({ data: { gaps: [], laterVisits: [{ jobId: "mine" }] } });
    expect(await f.request("/jobs/not-mine", "foreman")).toMatchObject({ status: 404, body: noAccess });
    expect(await f.request("/jobs/unassigned?view=intake", "foreman")).toMatchObject({ status: 404, body: noAccess });
    expect((await f.request("/jobs?segment=incoming", "recipient")).body).toMatchObject({ data: { incomingCount: 1,
      list: { segment: "incoming", items: [{ jobId: "unassigned", town: "Coarse area" }] } } });
    expect(await f.request("/jobs/unassigned", "recipient")).toMatchObject({ status: 404, body: noAccess });
    const intake = await f.request("/jobs/unassigned?view=intake", "recipient");
    expect(resultSchema(getJobRoute.output).parse(intake.body)).toMatchObject({ data: { job: { reply: "available", request: { originalText: "A new repair" } } } });
    expect(JSON.stringify(intake.body)).not.toMatch(/Private alias|Private Street|Private arrival note/);
    const byHandoff = await f.request("/handoffs/offer", "recipient");
    expect(byHandoff.status).toBe(200);
    const direct = resultSchema(getHandoffRoute.output).parse(byHandoff.body);
    const legacy = resultSchema(getJobRoute.output).parse(intake.body);
    if (!direct.ok || !legacy.ok) throw new Error("Expected both intake views");
    expect(direct.data).toEqual(legacy.data);
    for (const reader of ["foreman", "admin", "owner", "worker"] as const) {
      expect(await f.request("/handoffs/offer", reader)).toMatchObject({ status: 404, body: noAccess });
    }
    expect(await f.request("/handoffs/unknown", "recipient")).toMatchObject({ status: 404, body: noAccess });
    const admin = await f.request("/jobs", "admin");
    expect(resultSchema(getJobsRoute.output).parse(admin.body)).toMatchObject({ data: { audience: "provider_admin", activeCount: 3 } });
    expect((await f.request("/jobs?segment=needs_you", "admin")).body).toMatchObject({ data: { needsYouCount: 1, items: [{ jobId: "unassigned" }] } });
    expect((await f.request("/jobs/unassigned", "admin")).body).toMatchObject({ data: { job: { commercialReview: { versionId: "internal" }, accountableForeman: null } } });
    expect((await f.request("/home", "admin")).body).toMatchObject({ data: { overview: { handoffs: { offeredCount: 1, nextReplyAt: expiry },
      bills: { openCount: 0 }, nextVisit: { jobId: "mine" } } } });
    const overview = await f.request("/businesses/business/overview", "admin");
    expect(resultSchema(getBusinessOverviewRoute.output).parse(overview.body)).toMatchObject({ data: {
      unassignedCount: 1, commercialReviewCount: 1, handoffs: { offeredCount: 1, nextReplyAt: expiry },
    } });
    expect(await f.request("/businesses/business/overview", "foreman")).toMatchObject({ status: 404, body: noAccess });
    expect(await f.request("/businesses/outside/overview", "admin")).toMatchObject({ status: 404, body: noAccess });
    expect(await f.request("/jobs/other-provider", "admin")).toMatchObject({ status: 404, body: noAccess });
    expect((await f.request("/jobs", "worker")).body).toMatchObject({ data: { audience: "worker", items: [] } });
    expect(await f.request("/jobs/mine", "worker")).toMatchObject({ status: 404, body: noAccess });
    date.mockReturnValue(expiry);
    expect(await f.request("/jobs/unassigned?view=intake", "recipient")).toMatchObject({ status: 404, body: noAccess });
    expect(await f.request("/handoffs/offer", "recipient")).toMatchObject({ status: 404, body: noAccess });
    expect((await f.request("/home", "admin")).body).toMatchObject({ data: { overview: { handoffs: { offeredCount: 0,
      stuck: [{ jobId: "unassigned", since: expiry, offeredTo: "recipient" }] } } } });
  } finally { f.db.close(); date.mockRestore(); }
});

test("private review detail and counts recheck the exact job grant and backup deadline", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await f.db.prepare(`UPDATE job_grants SET revoked_at = ?
      WHERE job_id = 'unassigned' AND context_id = 'admin-staff' AND capability = 'reviewer'`).bind(now).run();
    for (const reader of ["admin", "backup"] as const) {
      expect((await f.request("/jobs/unassigned", reader)).body).toMatchObject({ data: { job: { commercialReview: null } } });
      expect((await f.request("/businesses/business/overview", reader)).body).toMatchObject({ data: { commercialReviewCount: 0 } });
    }
    date.mockReturnValue(expiry);
    expect((await f.request("/jobs/unassigned", "backup")).body).toMatchObject({ data: { job: { commercialReview: { versionId: "internal" } } } });
    expect((await f.request("/businesses/business/overview", "backup")).body).toMatchObject({ data: { commercialReviewCount: 1 } });
    date.mockReturnValue(expiry + minute);
    expect((await f.request("/jobs/unassigned", "backup")).body).toMatchObject({ data: { job: { commercialReview: null } } });
  } finally { f.db.close(); date.mockRestore(); }
});

test("job sync snapshots and deltas use the same live role predicates without exposing intake details", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const opening = await f.request("/sync", "recipient", { contextId: "recipient-staff", cursor: null, operations: [] });
    const result = resultSchema(syncRoute.output).parse(opening.body);
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.data.upserts.map(({ kind, resourceId }) => [kind, resourceId])).toEqual([["job", "not-mine"], ["job_handoff", "offer"]]);
    expect(JSON.stringify(result.data.upserts)).not.toMatch(/Private alias|Private Street|A new repair|Private arrival note/);
    await f.db.batch([
      f.db.prepare("UPDATE job_grants SET revoked_at = ? WHERE context_id = 'recipient-staff' AND capability = 'intake'").bind(now + 1),
      f.db.prepare(`INSERT INTO sync_changes(kind,resource_id,partition_key,op,at) VALUES
        ('job','mine','recipient-staff','upsert',?),('job_handoff','offer','recipient-staff','upsert',?)`).bind(now + 1, now + 1),
    ]);
    date.mockReturnValue(now + 1);
    const delta = await f.request("/sync", "recipient", { contextId: "recipient-staff", cursor: result.data.cursor, operations: [] });
    expect(resultSchema(syncRoute.output).parse(delta.body)).toMatchObject({ data: { upserts: [], removals: [
      { kind: "job", resourceId: "mine" }, { kind: "job_handoff", resourceId: "offer" },
    ] } });
  } finally { f.db.close(); date.mockRestore(); }
});

test("a clean delta resets the scope exactly when a backup foreman's grant expires", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  const deadline = now + minute;
  try {
    await f.db.batch([
      f.db.prepare(`INSERT INTO job_grants(job_id,context_id,capability,valid_from,valid_until)
        VALUES ('mine','recipient-staff','backup',1,?)`).bind(deadline + minute),
      f.db.prepare(`INSERT INTO business_grants(id,business_id,membership_id,capability,issuer_id,valid_from,valid_until)
        VALUES ('timed-backup','business','recipient-member','backup_foreman','admin',1,?)`).bind(deadline),
    ]);
    async function sync(cursor: string | null) {
      const response = await f.request("/sync", "recipient", { contextId: "recipient-staff", cursor, operations: [] });
      const envelope = resultSchema(syncRoute.output).parse(response.body);
      if (!envelope.ok) throw new Error(`Sync failed: ${envelope.error.code}`);
      return envelope.data;
    }
    const initial = await sync(null);
    expect(initial.upserts).toContainEqual(expect.objectContaining({ kind: "job", resourceId: "mine" }));
    const codec = await createCursorCodec(syncSecret);
    expect(await codec.read(initial.cursor)).toMatchObject({ phase: "delta", nextExpiry: deadline });
    date.mockReturnValue(deadline - 1);
    const clean = await sync(initial.cursor);
    expect(clean).toMatchObject({ mode: "delta", upserts: [], removals: [] });
    date.mockReturnValue(deadline);
    const reset = await sync(clean.cursor);
    expect(reset).toMatchObject({ mode: "reset", removals: [{ kind: "scope", resourceId: "recipient-staff" }] });
    expect(reset.upserts.filter(({ kind }) => kind === "job").map(({ resourceId }) => resourceId)).toEqual(["not-mine"]);
    expect(await codec.read(reset.cursor)).toMatchObject({ nextExpiry: deadline + minute });
  } finally { f.db.close(); date.mockRestore(); }
});

test("bookings cursor advances within scope without dropping the live capsule", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now + 10 * minute);
  const f = await fixture();
  try {
    await f.db.prepare(`WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM seq WHERE n < 50)
      INSERT INTO jobs(id, reference, business_id, place_id, requester_id, origin, state)
      SELECT 'queued-' || n, 'BB-Q' || n, 'business', 'place', 'owner', 'plannearby', 'open' FROM seq`).run();
    const first = resultSchema(getJobsRoute.output).parse((await f.request("/jobs", "owner")).body);
    if (!first.ok || first.data.audience !== "customer" || !first.data.page.cursor) throw new Error("Missing first page");
    expect(first.data.activeCount).toBe(52);
    expect(first.data.items).toHaveLength(50);
    expect(first.data.live?.jobId).toBe("mine");
    const second = resultSchema(getJobsRoute.output).parse((await f.request(`/jobs?cursor=${first.data.page.cursor}`, "owner")).body);
    if (!second.ok || second.data.audience !== "customer") throw new Error("Missing next page");
    expect(second.data.page).toEqual({ cursor: null, hasMore: false });
    expect(second.data.live?.jobId).toBe("mine");
    expect(new Set([...first.data.items, ...second.data.items].map((job) => job.jobId)).size).toBe(52);
  } finally { f.db.close(); date.mockRestore(); }
});

test("handoff lookup permits the accountable foreman without granting a reply belonging to the recipient", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await f.db.batch([
      f.db.prepare(`INSERT INTO job_handoffs(id,job_id,business_id,incumbent_id,recipient_id,issuer_id,policy,offered_at,expires_at,state)
        VALUES ('transfer','mine','business','foreman-member','recipient-member','admin','standard',?,?,'offered')`).bind(old, expiry),
      f.db.prepare(`INSERT INTO job_grants(job_id,context_id,capability,valid_from,valid_until)
        VALUES ('mine','recipient-staff','intake',?,?)`).bind(old, expiry),
      f.db.prepare(`INSERT INTO link_targets(token,kind,resource_id,required_scope,expires_at)
        VALUES ('transfer-token','job_handoff','transfer','recipient-staff',?)`).bind(expiry),
    ]);
    const incumbent = await f.request("/handoffs/transfer", "foreman");
    expect(incumbent).toMatchObject({ status: 200, body: { data: { job: { jobId: "mine", reply: "closed_elsewhere",
      handoff: { handoffId: "transfer", state: "offered" }, request: { originalText: "Door needs repair" } } } } });
    expect(JSON.stringify(incumbent.body)).not.toMatch(/Private alias|Private Street|Private arrival note/);
    expect((await f.request("/handoffs/transfer", "recipient")).body).toMatchObject({ data: { job: { reply: "available" } } });
    expect((await f.request("/links/transfer-token", "recipient")).body).toMatchObject({
      data: { kind: "job", record: { job: { reply: "available" } } },
    });
    await f.db.prepare("UPDATE job_grants SET revoked_at = ? WHERE job_id = 'mine' AND capability = 'intake'").bind(now).run();
    expect(await f.request("/handoffs/transfer", "recipient")).toMatchObject({ status: 404, body: noAccess });
    await f.db.batch([
      f.db.prepare("UPDATE job_handoffs SET state = 'accepted', ended_at = ? WHERE id = 'transfer'").bind(now),
      f.db.prepare("UPDATE jobs SET accountable_foreman_membership_id = 'recipient-member' WHERE id = 'mine'"),
    ]);
    expect(await f.request("/handoffs/transfer", "foreman")).toMatchObject({ status: 404, body: noAccess });
    expect((await f.request("/handoffs/transfer", "recipient")).body).toMatchObject({
      data: { job: { reply: "closed", handoff: { state: "accepted" } } },
    });
    expect((await f.request("/links/transfer-token", "recipient")).body).toMatchObject({
      data: { kind: "unavailable", reason: "removed" },
    });
  } finally { f.db.close(); date.mockRestore(); }
});

test("after a claim only the job's current foreman reads the request, without the arrival details", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const path = "/jobs/mine/request";
    const mine = await f.request(path, "foreman");
    const request = { submitted: { at: old, by: "owner" }, originalText: "Door needs repair", originalLanguage: "en",
      attachmentIds: [], translation: null, photos: [], originalVoice: null };
    expect(mine).toMatchObject({ status: 200, body: { ok: true } });
    expect((mine.body as { data: unknown }).data).toEqual({ siteZone: "Europe/Madrid", request });
    expect(resultSchema(getJobRequestRoute.output).parse(mine.body)).toMatchObject({ ok: true });
    for (const reader of ["recipient", "worker", "admin", "owner", "other"] as const) {
      expect(await f.request(path, reader)).toMatchObject({ status: 404, body: noAccess });
    }
    expect(await f.request("/jobs/unknown/request", "foreman")).toMatchObject({ status: 404, body: noAccess });

    await f.db.prepare("UPDATE jobs SET accountable_foreman_membership_id = 'recipient-member' WHERE id = 'mine'").run();
    expect(await f.request(path, "foreman")).toMatchObject({ status: 404, body: noAccess });
    expect(await f.request(path, "recipient")).toMatchObject({ status: 200, body: { data: { request: { originalText: "Door needs repair" } } } });
    await f.db.prepare("UPDATE membership_roles SET revoked_at = ?, revoked_by = 'admin' WHERE id = 'recipient-role'").bind(now).run();
    expect(await f.request(path, "recipient")).toMatchObject({ status: 404, body: noAccess });
  } finally { f.db.close(); date.mockRestore(); }
});

async function approveMine(db: TestD1) {
  await db.batch([
    db.prepare("INSERT INTO quotes VALUES ('mine-quote','mine')"),
    db.prepare(`INSERT INTO quote_versions(id,quote_id,job_id,business_id,no,author_id,terms_id,original_locale,scope,exclusions,
      net_minor,tax_minor,total_minor,currency,state) VALUES
      ('mine-base','mine-quote','mine','business',1,'foreman','terms','en','Scope','',100,20,120,'EUR','draft')`),
    db.prepare(`INSERT INTO quote_items (version_id, line_no, original_label, quantity, net_minor, tax_minor, evidence_rule)
      VALUES ('mine-base', 1, 'Door', 1, 100, 20, 'Photo')`),
    db.prepare(`UPDATE quote_versions SET state='issued', publisher_id='admin', issued_at=?, expires_at=? WHERE id='mine-base'`)
      .bind(old + 4, expiry),
    db.prepare(`INSERT INTO approvals(id,quote_version_id,account_id,grant_id,terms_hash,decision,at)
      VALUES ('mine-approval','mine-base','owner','owner-approve','hash','approve',?)`).bind(old + 5),
    db.prepare("UPDATE quote_versions SET state='approved' WHERE id='mine-base'"),
  ]);
}

test("whole job exposes attributed decisions and only confirmed crew facts to the customer", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await approveMine(f.db);
    const start = now + 5 * minute, end = now + 45 * minute;
    await f.db.batch([
      f.db.prepare(`INSERT INTO shifts(id,visit_id,starts_at,ends_at,skill,briefing_language,state)
        VALUES ('shift','visit',?,?,'door repair','en','planned')`).bind(start, end),
      f.db.prepare(`INSERT INTO shift_slots(id,shift_id,number,is_lead)
        VALUES ('lead-slot','shift',1,1), ('helper-slot','shift',2,0)`),
      f.db.prepare(`INSERT INTO assignment_offers(id,slot_id,recipient_id,issued_by,issued_at,expires_at,state)
        VALUES ('lead-offer','lead-slot','worker-member','foreman',?,?,'offered')`).bind(old, start),
      f.db.prepare(`INSERT INTO change_proposals VALUES ('change','mine','mine-base')`),
      f.db.prepare(`INSERT INTO change_versions(id,proposal_id,job_id,business_id,no,author_id,terms_id,original_locale,original_text,
        delta_minor,total_minor,timing,affected_items,created_at,state) VALUES
        ('private-change','change','mine','business',1,'foreman','terms','en','Private revision',10,130,'Same visit','Door',?,'draft')`).bind(old + 7),
      f.db.prepare("UPDATE change_versions SET state = 'in_review' WHERE id = 'private-change'"),
      f.db.prepare(`INSERT INTO commercial_reviews(id,change_version_id,reviewer_id,backup_id,submitted_at,due_at,state)
        VALUES ('change-review','private-change','admin','backup',?,?,'pending')`).bind(old + 8, expiry),
    ]);
    const before = await f.request("/jobs/mine", "owner");
    expect(before.body).toMatchObject({ data: { job: { crew: null, foremanName: null, cancellation: null, change: null,
      quote: { versionId: "mine-base", state: "approved", sent: { at: old + 4, by: "admin" }, approved: { at: old + 5, by: "owner" } },
    } } });
    expect(JSON.stringify(before.body)).not.toMatch(/worker|helper|private-change|Private revision|lead-slot|change_in_review|crew_gap|vacantSlotId/);
    const shifts = [{ shiftId: "shift", slotIds: ["lead-slot", "helper-slot"] }];
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: {
      visits: [{ visitId: "visit", shifts, vacantSlotId: "helper-slot" }], nextStep: { kind: "assign_crew", recordId: "shift" }, flags: ["crew_gap"],
      quote: { versionId: "mine-base", no: 1, state: "approved" }, change: { versionId: "private-change", no: 1, state: "in_review" },
      bill: { state: "none", total: null }, history: { items: expect.arrayContaining([
        { jobId: "mine", recordId: "private-change", kind: "change_in_review", at: old + 8, by: "foreman" },
      ]) },
    } } });
    expect((await f.request("/jobs/mine?view=today", "foreman")).body).toMatchObject({ data: { job: {
      visit: { visitId: "visit", shifts, vacantSlotId: "helper-slot" }, nextStep: { kind: "assign_crew", recordId: "shift" },
    } } });
    await f.db.batch([
      f.db.prepare(`INSERT INTO assignments(id,slot_id,worker_membership_id,source,state,confirmed_by,confirmed_at,starts_at,ends_at)
        VALUES ('lead-assignment','lead-slot','worker-member','ordinary','confirmed','worker',?,?,?),
          ('helper-assignment','helper-slot','helper-member','ordinary','confirmed','helper',?,?,?)`).bind(now, start, end, now, start, end),
      f.db.prepare(`UPDATE assignment_offers SET state = 'confirmed', assignment_id = 'lead-assignment', resolved_at = ? WHERE id = 'lead-offer'`).bind(now),
    ]);
    const confirmed = await f.request("/jobs/mine", "owner");
    expect(confirmed.body).toMatchObject({ data: { job: { crew: { leadName: "worker", count: 2 } } } });
    expect(JSON.stringify(confirmed.body)).not.toMatch(/helper|lead-slot|lead-assignment|private-change/);
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: {
      nextStep: { kind: "visit", recordId: "visit" }, visits: [{ vacantSlotId: null }], flags: [],
    } } });
    await f.db.batch([
      f.db.prepare(`UPDATE assignments SET state = 'dropped', dropped_at = ?, dropout_source = 'self',
        dropout_reported_by = 'helper' WHERE id = 'helper-assignment'`).bind(now),
      f.db.prepare(`INSERT INTO cover_gaps (id, slot_id, prior_assignment_id, safe_cutoff, state)
        VALUES ('cover', 'helper-slot', 'helper-assignment', ?, 'open')`).bind(start),
    ]);
    expect((await f.request("/jobs", "foreman")).body).toMatchObject({ data: { list: { items: [{ jobId: "mine", flags: ["crew_gap"] }] } } });
    await f.db.prepare(`UPDATE cover_gaps SET state = 'closed', closed_at = ? WHERE id = 'cover'`).bind(now).run();
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: {
      visits: [{ vacantSlotId: null }], nextStep: { kind: "visit" }, flags: ["crew_gap"],
    } } });
    date.mockReturnValue(end);
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: { flags: [] } } });
  } finally { f.db.close(); date.mockRestore(); }
});

test("foreman job cards flag only active problem cases with a live viewer grant", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await f.db.prepare(`INSERT INTO problem_cases (id, job_id, reference, reporter_id, case_owner_id, category, provider_audience,
      state, opened_at, acknowledge_by, first_update_by, next_update_at) VALUES
      ('private-case', 'mine', 'BB-PC1', 'viewer', 'other', 'timing', NULL, 'open', 1, 2, 3, 2),
      ('crew-case', 'mine', 'BB-PC2', 'viewer', 'other', 'quality', 'provider_rectification', 'open', 1, 2, 3, 2)`).run();
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: { flags: [] } } });
    await f.db.prepare(`INSERT INTO case_grants (case_id, context_id, capability, valid_from, valid_until)
      VALUES ('crew-case', 'foreman-staff', 'provider_rectification', 1, ?)`).bind(expiry).run();
    const card = { jobId: "mine", flags: ["open_problem"] };
    expect((await f.request("/jobs", "foreman")).body).toMatchObject({ data: { list: { items: [card] } } });
    expect((await f.request("/home", "foreman")).body).toMatchObject({ data: { laterVisits: [card] } });
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: card } });
    expect(JSON.stringify((await f.request("/jobs/mine", "owner")).body)).not.toMatch(/open_problem|crew-case|private-case/);
    await f.db.prepare(`UPDATE problem_cases SET state = 'awaiting_plan' WHERE id = 'crew-case'`).run();
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: card } });
    date.mockReturnValue(expiry);
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: { flags: [] } } });
  } finally { f.db.close(); date.mockRestore(); }
});

test("whole-job history uses a stable cursor at tied timestamps for customers and foremen", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await f.db.prepare(`WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM seq WHERE n < 51)
      INSERT INTO visits(id,job_id,kind,state,cancelled_at,cancelled_by)
      SELECT 'cancel-' || n, 'mine', 'assessment', 'cancelled', ?, 'owner' FROM seq`).bind(now - 1).run();
    for (const actor of ["owner", "foreman"] as const) {
      const first = resultSchema(getJobRoute.output).parse((await f.request("/jobs/mine", actor)).body);
      if (!first.ok || first.data.audience === "worker" || first.data.audience === "provider_admin"
        || first.data.job.view !== "whole" || !first.data.job.history?.page.cursor) throw new Error("Missing job history cursor");
      const history = first.data.job.history;
      expect(history.items).toHaveLength(50);
      expect(history.page.hasMore).toBe(true);
      expect(history.items[0]).toMatchObject({ kind: "cancelled", at: now - 1, by: "owner" });
      if (first.data.audience === "customer") expect(first.data.job).toMatchObject({ cancellation: { at: now - 1, by: "owner" } });
      const second = resultSchema(getJobRoute.output).parse((await f.request(`/jobs/mine?cursor=${history.page.cursor}`, actor)).body);
      if (!second.ok || second.data.audience === "worker" || second.data.audience === "provider_admin"
        || second.data.job.view !== "whole" || !second.data.job.history) throw new Error("Missing remaining job history");
      expect(second.data.job.history.page).toEqual({ hasMore: false, cursor: null });
      const all = [...history.items, ...second.data.job.history.items];
      expect(new Set(all.map(({ kind, recordId }) => `${kind}:${recordId}`)).size).toBe(53);
      expect(all).toHaveLength(53);
    }
  } finally { f.db.close(); date.mockRestore(); }
});

test("a job shows its own copy of the site to its customer and foreman only, and an unprovable address as not recorded", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await f.db.prepare(`INSERT INTO open_requests (id, reference, place_id, requester_id, request_operation_id, original_text, arrival_arrangement, submitted_at)
      VALUES ('waiting', 'BB-9', 'place', 'owner', 'submit', 'Another repair', 'requester', ?)`).bind(old).run();
    const place = (alias: string) => ({ placeId: "place", alias });
    const aliasIn = async (path: string, user: User) => {
      const text = JSON.stringify((await f.request(path, user)).body);
      return ["Private alias", "Renamed", "New name"].filter((alias) => text.includes(alias));
    };
    const synced = async () => {
      const page = resultSchema(syncRoute.output).parse((await f.request("/sync", "owner", { contextId: "owner-customer", cursor: null, operations: [] })).body);
      return page.ok && page.data.upserts.flatMap((row) => row.kind === "job" && row.resourceId === "mine" ? [(row.value as { place: unknown }).place] : []);
    };
    for (const user of ["other", "viewer", "recipient"] as const) expect(await f.request("/jobs/mine", user)).toMatchObject({ status: 404, body: noAccess });

    await f.db.prepare("UPDATE places SET alias = 'Renamed' WHERE id = 'place'").run();
    const recorded = { place: place("Renamed"), siteAddress: "121 Private Street" };
    expect(await hub(f, "owner")).toMatchObject(recorded);
    expect(await hub(f, "foreman")).toMatchObject({ ...recorded, address: "121 Private Street" });

    await f.db.batch([
      f.db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'mine'").bind(now),
      f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE id = 'owner-approve'").bind(now),
      f.db.prepare("UPDATE places SET alias = 'New name', normalized_address = '7 Later Road', address_revision = 1 WHERE id = 'place'"),
    ]);
    expect(await hub(f, "owner")).toMatchObject(recorded);
    expect(await hub(f, "foreman")).toMatchObject({ ...recorded, address: "121 Private Street" });
    for (const user of ["owner", "foreman", "admin"] as const) expect({ user, seen: await aliasIn("/jobs?segment=past", user) }).toEqual({ user, seen: ["Renamed"] });
    expect(await synced()).toEqual([place("Renamed")]);
    expect(await aliasIn("/jobs?segment=active", "owner")).toEqual(["New name"]);
    const waiting = (await f.request("/jobs/waiting", "owner")).body as { data: { job: object } };
    expect(waiting).toMatchObject({ data: { job: { place: place("New name"), providerName: null } } });
    expect(waiting.data.job).not.toHaveProperty("siteAddress");
    expect(JSON.stringify((await f.request("/jobs/mine", "admin")).body)).not.toMatch(/Private Street|Later Road|siteAddress/);

    // What 0022 leaves behind when it cannot prove the old address.
    await f.db.prepare("UPDATE jobs SET site_address = NULL, site_fixed_at = 1, state = 'closed' WHERE id = 'unassigned'").run();
    await f.db.prepare("UPDATE jobs SET accountable_foreman_membership_id = 'foreman-member' WHERE id = 'unassigned'").run();
    expect((await f.request("/jobs/unassigned", "owner")).body).toMatchObject({ data: { job: { siteAddress: null } } });
    expect(resultSchema(getJobRoute.output).parse((await f.request("/jobs/unassigned", "foreman")).body))
      .toMatchObject({ data: { job: { address: "—", siteAddress: null } } });

    await f.db.prepare("UPDATE jobs SET accountable_foreman_membership_id = 'recipient-member' WHERE id = 'mine'").run();
    await f.db.batch([
      f.db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'other', ?1, ?1)").bind(now),
      f.db.prepare("UPDATE places SET owner_id = 'other', named_approver_id = 'other' WHERE id = 'place'"),
      f.db.prepare("UPDATE place_people SET ends_at = ? WHERE place_id = 'place' AND account_id = 'owner'").bind(now),
    ]);
    for (const user of ["owner", "other", "viewer", "foreman"] as const) {
      expect({ user, result: await f.request("/jobs/mine", user) }).toMatchObject({ user, result: { status: 404, body: noAccess } });
    }
  } finally { f.db.close(); date.mockRestore(); }
});

test("foreman bill status follows the current invoice and attributed payment corrections", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await approveMine(f.db);
    const total = { minor: 120, currency: "EUR" };
    await f.db.prepare(`INSERT INTO completions(id,job_id,base_quote_version_id,no,submitter_id,finished_at,submitted_at,bill_reference_hint,bill_amount_minor,bill_hint_by,state)
      VALUES ('wrap','mine','mine-base',1,'foreman',?,?,'Private bill draft reference',120,'foreman','submitted')`).bind(old + 6, old + 7).run();
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: { bill: { state: "draft", total } } } });
    await f.db.batch([
      f.db.prepare(`INSERT INTO bills(id,job_id,business_id,number,version,net_minor,tax_minor,total_minor,currency,provider_document_ref,
        payment_instructions,line_items,issued_at,due_at,state) VALUES ('bill','mine','business','INV-1',1,100,20,120,'EUR','private-document',
        '{"instructions":"private-transfer"}','[{"originalLabel":"Door","originalLanguage":"en","netMinor":100,"taxMinor":20}]',?,?,'issued')`).bind(old + 8, expiry),
      f.db.prepare(`INSERT INTO business_grants(id,business_id,membership_id,capability,issuer_id,valid_from)
        VALUES ('records-payment','business','admin-member','record_paid','admin',1)`),
    ]);
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: { bill: { state: "sent", total }, flags: ["unpaid_bill"] } } });
    expect((await f.request("/jobs", "foreman")).body).toMatchObject({ data: { list: { items: [{ flags: ["unpaid_bill"] }] } } });
    await f.db.prepare(`INSERT INTO paid_records(id,bill_id,actor_id,kind,amount_minor,verified_reference,at)
      VALUES ('matched','bill','admin','matched',120,'private-bank-reference',?)`).bind(old + 9).run();
    const paid = await f.request("/jobs/mine", "foreman");
    expect(paid.body).toMatchObject({ data: { job: { bill: { state: "paid_recorded", total }, flags: [], history: { items: expect.arrayContaining([
      { jobId: "mine", recordId: "matched", kind: "paid", at: old + 9, by: "admin" },
    ]) } } } });
    expect(JSON.stringify(paid.body)).not.toMatch(/Private bill draft reference|private-document|private-transfer|private-bank-reference/);
    await f.db.prepare(`INSERT INTO paid_records(id,bill_id,actor_id,kind,prior_id,reason,at)
      VALUES ('correction','bill','admin','corrected','matched','Wrong transfer',?)`).bind(old + 10).run();
    expect((await f.request("/jobs/mine", "foreman")).body).toMatchObject({ data: { job: { bill: { state: "sent", total },
      history: { items: expect.arrayContaining([{ jobId: "mine", recordId: "correction", kind: "payment_corrected", at: old + 10, by: "admin" }]) },
    } } });
    const publicJob = await f.request("/jobs/mine", "owner");
    expect(publicJob.body).toMatchObject({ data: { job: { bill: null } } });
    expect(JSON.stringify(publicJob.body)).not.toMatch(/private-bank-reference|private-transfer|payment_corrected|bill_issued/);
  } finally { f.db.close(); date.mockRestore(); }
});

const day = 24 * 60 * minute;
const finished = old + 6;

// The approved work of 'mine', submitted for sign-off and billed. The viewer may read the job and holds nothing else.
async function submitMine(db: TestD1) {
  await approveMine(db);
  await db.batch([
    db.prepare("UPDATE place_people SET history_from = ? WHERE place_id = 'place' AND account_id = 'viewer'").bind(old),
    db.prepare("UPDATE sessions SET expires_at = ?").bind(now + 60 * day),
    db.prepare("UPDATE visits SET state = 'finished' WHERE id = 'visit'"),
    db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from) VALUES
      ('owner-sign', 'place', 'owner', 'sign_off', 'owner', 1), ('owner-bill', 'place', 'owner', 'bill_view', 'owner', 1),
      ('owner-message', 'place', 'owner', 'message', 'owner', 1)`),
    db.prepare("INSERT INTO chat_threads (id, job_id, audience, write_state) VALUES ('mine-thread', 'mine', 'job', 'open'), ('crew-thread', 'mine', 'crew', 'open')"),
    db.prepare(`INSERT INTO completions (id, job_id, base_quote_version_id, no, submitter_id, finished_at, submitted_at, state)
      VALUES ('done', 'mine', 'mine-base', 1, 'foreman', ?, ?, 'submitted')`).bind(finished, old + 7),
    db.prepare(`INSERT INTO completion_items (id, completion_id, quote_version_id, line_no, outcome, original_language, result_note)
      VALUES ('done-door', 'done', 'mine-base', 1, 'done', 'en', 'Door closes')`),
    db.prepare(`INSERT INTO bills (id, job_id, business_id, number, version, net_minor, tax_minor, total_minor, currency, line_items,
      issued_at, due_at, state) VALUES ('bill', 'mine', 'business', 'INV-1', 1, 100, 20, 120, 'EUR',
      '[{"originalLabel":"Door","originalLanguage":"en","netMinor":100,"taxMinor":20}]', ?, ?, 'issued')`).bind(old + 8, expiry + minute),
    db.prepare(`INSERT INTO business_grants (id, business_id, membership_id, capability, issuer_id, valid_from)
      VALUES ('records-payment', 'business', 'admin-member', 'record_paid', 'admin', 1)`),
    db.prepare(`INSERT INTO problem_cases (id, job_id, reference, reporter_id, case_owner_id, category, state,
      opened_at, acknowledge_by, first_update_by, next_update_at) VALUES
      ('owner-case', 'mine', 'BB-CASE1', 'owner', 'other', 'quality', 'open', ?1, ?2, ?2, ?2),
      ('owner-newer', 'mine', 'BB-CASE2', 'owner', 'other', 'timing', 'open', ?1 + 1, ?2, ?2, ?2)`).bind(old + 9, expiry),
    db.prepare("UPDATE problem_cases SET state = 'closed', next_update_at = NULL WHERE id = 'owner-newer'"),
  ]);
}
const bill = { billId: "bill", total: { minor: 120, currency: "EUR" } };
const signMine = (db: TestD1) => db.prepare(`INSERT INTO sign_offs (id, job_id, completion_id, approver_id, grant_id, terms_hash, at)
  VALUES ('signed', 'mine', 'done', 'owner', 'owner-sign', 'hash', ?)`).bind(old + 10);
const pay = (db: TestD1, id: string, kind: string, prior: string | null, at: number) => db.prepare(`INSERT INTO paid_records
  (id, bill_id, actor_id, kind, prior_id, amount_minor, verified_reference, reason, at) VALUES (?, 'bill', 'admin', ?, ?, ?, ?, ?, ?)`)
  .bind(id, kind, prior, kind === "matched" ? 120 : null, kind === "matched" ? "bank-reference" : null, kind === "matched" ? null : "Checked", at);
type Fixture = Awaited<ReturnType<typeof fixture>>;
async function hub(f: Fixture, user: User) {
  const { data } = resultSchema(getJobRoute.output).parse((await f.request("/jobs/mine", user)).body) as { data?: { job: Record<string, unknown> } };
  return data!.job;
}

test("the customer hub gives each record only to the person who holds its grant, reported it or wrote it", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await submitMine(f.db);
    const prepare = spyOn(f.db, "prepare");
    expect(await hub(f, "owner")).toMatchObject({
      chatThreadId: "mine-thread", bill: { ...bill, status: "due" }, completion: { completionId: "done", state: "submitted", canSignOff: true },
      cases: [{ caseId: "owner-newer", reference: "BB-CASE2", state: "closed" }, { caseId: "owner-case", reference: "BB-CASE1", state: "open" }],
      openCase: { caseId: "owner-case", state: "open" }, rating: null, requestText: { text: "Door needs repair", language: "en" },
      nextStep: { kind: "sign_off", recordId: "done" },
    });
    expect(Math.max(...prepare.mock.calls.map(([sql]) => Buffer.byteLength(sql)))).toBeLessThan(85_000);
    prepare.mockRestore();
    const none = { chatThreadId: null, bill: null, completion: { completionId: "done", state: "submitted", canSignOff: false },
      cases: [], openCase: null, rating: null, requestText: null };
    const viewer = await hub(f, "viewer");
    expect(viewer).toMatchObject(none);
    expect(viewer.nextStep).toBeNull();
    expect(JSON.stringify(viewer)).not.toMatch(/mine-thread|crew-thread|INV-1|:"bill"|owner-case|BB-CASE|Door needs repair/);
    for (const staff of ["foreman", "admin"] as const) {
      expect(JSON.stringify((await f.request("/jobs/mine", staff)).body)).not.toMatch(/requestText|Door needs repair|owner-case|BB-CASE|canSignOff/);
    }

    const home = async (user: User) => (await f.request("/home?placeId=place", user)).body;
    expect(await home("owner")).toMatchObject({ data: { decisions: [
      { jobId: "unassigned", kind: "review_quote", dueAt: expiry },
      { jobId: "mine", kind: "see_bill", recordId: "bill", amount: bill.total, sent: { at: old + 8, by: null }, dueAt: expiry + minute },
      { jobId: "mine", kind: "sign_off", recordId: "done", amount: null, sent: { at: old + 7, by: "foreman" }, dueAt: null },
    ] } });
    expect(await home("viewer")).toMatchObject({ data: { decisions: [] } });

    await f.db.batch([
      f.db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from) VALUES
        ('viewer-bill', 'place', 'viewer', 'bill_view', 'owner', 1), ('viewer-message', 'place', 'viewer', 'message', 'owner', 1),
        ('viewer-sign', 'place', 'viewer', 'sign_off', 'owner', 1)`),
      f.db.prepare(`INSERT INTO problem_cases (id, job_id, reference, reporter_id, case_owner_id, category, state,
        opened_at, acknowledge_by, first_update_by, next_update_at)
        VALUES ('viewer-case', 'mine', 'BB-CASE3', 'viewer', 'other', 'other', 'open', ?1, ?2, ?2, ?2)`).bind(old + 11, expiry),
    ]);
    // A sign-off grant alone does not make the holder the place's named approver.
    expect(await hub(f, "viewer")).toMatchObject({ ...none, chatThreadId: "mine-thread", bill: { ...bill, status: "due" },
      cases: [{ caseId: "viewer-case" }], openCase: { caseId: "viewer-case" }, nextStep: { kind: "see_bill", recordId: "bill" } });
    expect(JSON.stringify(await hub(f, "owner"))).not.toMatch(/viewer-case|BB-CASE3/);

    await f.db.batch([
      f.db.prepare("INSERT INTO link_targets VALUES ('done-link', 'completion_ready', 'done', 'owner-customer', ?)").bind(expiry),
      f.db.prepare("INSERT INTO notifications VALUES ('done-notice', 'owner-customer', 'completion_ready:done', 'completion_ready', 'done-link', ?, NULL)").bind(now),
    ]);
    const inbox = async () => resultSchema(notificationsRoute.output).parse(
      (await f.request("/notifications?contextId=owner-customer&include=subject", "owner")).body);
    expect(await inbox()).toMatchObject({ data: { items: [{ id: "done-notice", subject: { jobId: "mine", reference: "BB-1", title: null } }] } });

    await f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE capability IN ('message', 'bill_view', 'sign_off')").bind(now).run();
    expect(await inbox()).toMatchObject({ data: { items: [] } });
    for (const user of ["owner", "viewer"] as const) {
      const revoked = await hub(f, user);
      expect(revoked).toMatchObject({ chatThreadId: null, bill: null, completion: { completionId: "done", canSignOff: false } });
      expect(revoked.nextStep).toBeNull();
      expect(JSON.stringify(revoked)).not.toMatch(/mine-thread|:"bill"/);
    }
    expect(await home("owner")).toMatchObject({ data: { decisions: [{ jobId: "unassigned", kind: "review_quote" }] } });
    expect(await f.request("/jobs/mine", "other")).toMatchObject({ status: 404, body: noAccess });
  } finally { f.db.close(); date.mockRestore(); }
});

const wrapUp = (db: TestD1) => db.prepare(`INSERT INTO completions (id, job_id, base_quote_version_id, no, submitter_id, finished_at, submitted_at, state)
  VALUES ('done', 'mine', 'mine-base', 1, 'foreman', ?, ?, 'submitted')`).bind(finished, old + 7);
const finishedWork: [string, (db: TestD1) => D1PreparedStatement[], { kind: string } | null][] = [
  ["still to be planned further", () => [], { kind: "wait_for_windows" }],
  ["submitted", (db) => [wrapUp(db)], null],
  ["returned by the customer", (db) => [wrapUp(db), db.prepare("UPDATE completions SET state = 'returned' WHERE id = 'done'")], { kind: "wait_for_windows" }],
  ["signed off", (db) => [wrapUp(db), db.prepare(`INSERT INTO completion_items (id, completion_id, quote_version_id, line_no, outcome, original_language, result_note)
    VALUES ('done-door', 'done', 'mine-base', 1, 'done', 'en', 'Door closes')`), db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
    VALUES ('owner-sign', 'place', 'owner', 'sign_off', 'owner', 1)`), signMine(db)], null],
  ["billed", (db) => [
    db.prepare("INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from) VALUES ('owner-bill', 'place', 'owner', 'bill_view', 'owner', 1)"),
    db.prepare(`INSERT INTO bills (id, job_id, business_id, number, version, net_minor, tax_minor, total_minor, currency, line_items,
      issued_at, due_at, state) VALUES ('bill', 'mine', 'business', 'INV-1', 1, 100, 20, 120, 'EUR',
      '[{"originalLabel":"Door","originalLanguage":"en","netMinor":100,"taxMinor":20}]', ?, ?, 'issued')`).bind(old + 8, expiry),
    db.prepare(`INSERT INTO business_grants (id, business_id, membership_id, capability, issuer_id, valid_from)
      VALUES ('records-payment', 'business', 'admin-member', 'record_paid', 'admin', 1)`),
    pay(db, "checking", "checking", null, old + 11)], null],
];
test.each(finishedWork)("work %s asks for visit windows only while more visits can follow, in the job as in the list", async (_state, arrange, nextStep) => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await approveMine(f.db);
    await f.db.batch([f.db.prepare("UPDATE visits SET state = 'finished' WHERE id = 'visit'"), ...arrange(f.db)]);
    const { data } = resultSchema(getJobsRoute.output).parse((await f.request("/jobs", "owner")).body) as { data?: { items: { jobId: string; nextStep: unknown }[] } };
    for (const step of [(await hub(f, "owner")).nextStep, data!.items.find(({ jobId }) => jobId === "mine")!.nextStep]) {
      if (nextStep) expect(step).toMatchObject(nextStep);
      else expect(step).toBeNull();
    }
  } finally { f.db.close(); date.mockRestore(); }
});

test("sign-off, payment and closing move the next step; only the signer is asked for a rating, until 29 days after the work", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await submitMine(f.db);
    await signMine(f.db).run();
    expect(await hub(f, "owner")).toMatchObject({ completion: { state: "signed_off", canSignOff: false }, rating: null,
      bill: { ...bill, status: "due" }, nextStep: { kind: "see_bill", recordId: "bill", at: expiry + minute } });
    await pay(f.db, "checking", "checking", null, old + 11).run();
    const checking = await hub(f, "owner");
    expect(checking).toMatchObject({ bill: { ...bill, status: "checking" } });
    expect(checking.nextStep).toBeNull();
    expect((await f.request("/home?placeId=place", "owner")).body).toMatchObject({ data: { decisions: [{ jobId: "unassigned" }] } });

    await f.db.batch([pay(f.db, "matched", "matched", "checking", old + 12),
      f.db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'mine'").bind(old + 12)]);
    const records = { state: "closed", chatThreadId: "mine-thread", bill: { ...bill, status: "paid" }, openCase: { caseId: "owner-case" },
      completion: { completionId: "done", state: "signed_off", canSignOff: false }, requestText: { text: "Door needs repair" } };
    expect(await hub(f, "owner")).toMatchObject({ ...records, rating: "open", nextStep: { kind: "rate_job" } });
    expect((await f.request("/jobs?segment=past", "owner")).body).toMatchObject({ data: { items: [{ jobId: "mine", nextStep: { kind: "rate_job" } }] } });
    expect(await hub(f, "viewer")).toMatchObject({ rating: null, nextStep: null });

    date.mockReturnValue(finished + 29 * day - 1);
    expect(await hub(f, "owner")).toMatchObject({ rating: "open" });
    date.mockReturnValue(finished + 29 * day);
    expect(await hub(f, "owner")).toMatchObject({ ...records, rating: null, nextStep: null });

    date.mockReturnValue(now);
    await f.db.batch([
      f.db.prepare("INSERT INTO rating_eligibilities VALUES ('mine', 'owner', 'done', 'owner', ?, ?)").bind(old + 10, now + 29 * day),
      f.db.prepare("INSERT INTO ratings (id, job_id, author_id, stars, submitted_at, state) VALUES ('rated', 'mine', 'owner', 5, ?, 'submitted')").bind(now),
    ]);
    expect(await hub(f, "owner")).toMatchObject({ rating: "submitted", nextStep: null });
    expect(await hub(f, "viewer")).toMatchObject({ rating: null, nextStep: null });
    await f.db.prepare("UPDATE ratings SET state = 'withdrawn' WHERE id = 'rated'").run();
    expect(await hub(f, "owner")).toMatchObject({ rating: null, nextStep: null });
  } finally { f.db.close(); date.mockRestore(); }
});

test("an assessment is no step of the journey, and a place page tells of each booking what Bookings tells the same reader", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const visit = (id: string, kind: string, startsAt: number) => f.db.batch([
      f.db.prepare("INSERT INTO visits(id,job_id,kind,state) VALUES (?,'unassigned',?,'booked')").bind(id, kind),
      f.db.prepare(`INSERT INTO visit_windows(id,visit_id,starts_at,ends_at,expires_at,provider_authorized,proposed_at,proposed_by,
        confirmed_at,confirmed_by,state) VALUES (?,?,?,?,?,1,?,'foreman',?,'owner','confirmed')`)
        .bind(`${id}-window`, id, startsAt, startsAt + 10 * minute, startsAt, old + 3, old + 4),
    ]);
    const finish = (id: string) => f.db.prepare("UPDATE visits SET state = 'finished' WHERE id = ?").bind(id).run();
    const segmentOf = async (user: User, segment: string) => {
      const page = resultSchema(getJobsRoute.output).parse((await f.request(`/jobs?placeId=place&segment=${segment}`, user)).body);
      if (!page.ok || page.data.audience !== "customer") throw new Error("Expected the customer's bookings");
      return page.data.items.map(({ jobId, journey, nextStep, live }) => [jobId, { journeyStep: journey.step, journey, nextStep, live }] as const);
    };
    const listed = async (user: User) => Object.fromEntries([...await segmentOf(user, "active"), ...await segmentOf(user, "past")]);
    const atPlace = async (user: User) => {
      const page = resultSchema(getPlaceRoute.output).parse((await f.request("/places/place", user)).body);
      if (!page.ok) throw new Error(page.error.code);
      return Object.fromEntries(page.data.bookings.map(({ jobId, journeyStep, journey, nextStep, live }) => [jobId, { journeyStep, journey, nextStep, live }]));
    };
    const reads = async (step: string, nextStep: string) => {
      for (const user of ["owner", "admin"] as const) {
        expect(await f.request("/jobs/unassigned", user)).toMatchObject({ body: { data: { job: { journey: { step } } } } });
      }
      const [mine, viewed] = [await atPlace("owner"), await atPlace("viewer")];
      expect(mine["unassigned"]).toMatchObject({ journeyStep: step, nextStep: { kind: nextStep } });
      expect(Object.keys(viewed)).toEqual(["unassigned"]);
      expect(mine).toEqual(await listed("owner"));
      expect(viewed).toEqual(await listed("viewer"));
      return mine;
    };
    await visit("assessment", "assessment", now + 10 * minute);
    await reads("quoted", "review_quote");
    await finish("assessment");
    await reads("quoted", "review_quote");
    await f.db.batch([
      f.db.prepare(`INSERT INTO approvals(id,quote_version_id,account_id,grant_id,terms_hash,decision,at)
        VALUES ('approval','issued','owner','owner-approve','hash','approve',?)`).bind(old + 7),
      f.db.prepare("UPDATE quote_versions SET state='approved' WHERE id='issued'"),
    ]);
    await reads("quoted", "wait_for_windows");
    await visit("work", "work", now + 15 * minute);
    await reads("booked", "visit");
    date.mockReturnValue(now + 20 * minute);
    expect(await reads("booked", "visit")).toMatchObject({ mine: { live: true }, unassigned: { live: true } });
    await finish("work");
    await f.db.prepare("UPDATE jobs SET state = 'cancelled' WHERE id = 'mine'").run();
    expect(await reads("visit", "wait_for_windows")).toMatchObject({ mine: { journey: { cancelled: true }, nextStep: null, live: false } });
  } finally { f.db.close(); date.mockRestore(); }
});

test("a cancelled job keeps its records without asking for a decision, and an old open case survives the 20-case limit", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    await submitMine(f.db);
    await f.db.batch([
      f.db.prepare(`WITH RECURSIVE seq(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM seq WHERE n < 20)
        INSERT INTO problem_cases (id, job_id, reference, reporter_id, case_owner_id, category, state,
          opened_at, acknowledge_by, first_update_by, next_update_at)
        SELECT 'later-' || n, 'mine', 'BB-LATER' || n, 'owner', 'other', 'other', 'open', ?1 + n, ?2, ?2, ?2 FROM seq`).bind(old + 20, expiry),
      f.db.prepare("UPDATE problem_cases SET state = 'resolved', next_update_at = NULL WHERE id LIKE 'later-%'"),
      f.db.prepare("UPDATE jobs SET state = 'cancelled' WHERE id = 'mine'"),
    ]);
    const cancelled = await hub(f, "owner");
    expect(cancelled).toMatchObject({ state: "cancelled", nextStep: null, rating: null, chatThreadId: "mine-thread", bill: { ...bill, status: "due" },
      completion: { completionId: "done", canSignOff: false }, openCase: { caseId: "owner-case" }, requestText: { text: "Door needs repair" } });
    expect(cancelled.cases).toHaveLength(20);
    expect(cancelled.cases).toMatchObject(Array.from({ length: 20 }, (_, i) => ({ caseId: `later-${20 - i}` })));
    expect((await f.request("/home?placeId=place", "owner")).body).toMatchObject({ data: { decisions: [{ jobId: "unassigned" }] } });
  } finally { f.db.close(); date.mockRestore(); }
});

test("Now tells the customer the crew is on the way from the departure alone, until anyone checks in or the visit is cancelled", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const start = now + 5 * minute, end = now + 45 * minute;
    await f.db.batch([
      f.db.prepare(`INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state) VALUES ('shift', 'visit', ?, ?, 'carpentry', 'es', 'planned')`).bind(start, end),
      f.db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('lead', 'shift', 1, 0)"),
      f.db.prepare(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
        VALUES ('assignment', 'lead', 'worker-member', 'ordinary', 'confirmed', 'foreman', 3, ?, ?)`).bind(start, end),
    ]);
    const home = async (user: User) => resultSchema(getHomeRoute.output).parse((await f.request("/home?placeId=place", user)).body);
    expect(await home("owner")).toMatchObject({ data: { liveVisits: [], upcoming: [{ jobId: "mine" }] } });

    // A tap from days before the trip counts for nothing, also once the window has opened.
    await f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, assignment_id, actor_id, kind, at, band_start, band_end)
      VALUES ('early', 'visit', 'assignment', 'worker', 'setting_off', ?, ?, ?)`).bind(start - 5 * 60 * minute, start, start + 10 * minute).run();
    expect(await home("owner")).toMatchObject({ data: { liveVisits: [], upcoming: [{ jobId: "mine" }] } });

    // The worker sets off without a public estimate and without any position: that is all the API knows.
    await f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, assignment_id, actor_id, kind, at, band_start, band_end)
      VALUES ('off', 'visit', 'assignment', 'worker', 'setting_off', ?, ?, ?)`).bind(now - minute, start, start + 10 * minute).run();
    const onWay = { data: { upcoming: [], liveVisits: [{ jobId: "mine", visit: { status: "on_the_way", step: "on_the_way", arrival: null, source: { at: now - minute, by: null } } }] } };
    expect(await home("owner")).toMatchObject(onWay);
    expect(JSON.stringify(await home("owner"))).not.toContain("worker");

    await f.db.prepare("UPDATE visits SET state = 'cancelled', cancelled_at = ?, cancelled_by = 'owner' WHERE id = 'visit'").bind(now).run();
    expect(await home("owner")).toMatchObject({ data: { liveVisits: [], upcoming: [] } });
    await f.db.prepare("UPDATE visits SET state = 'booked', cancelled_at = NULL, cancelled_by = NULL WHERE id = 'visit'").run();
    expect(await home("owner")).toMatchObject(onWay);

    await f.db.prepare(`INSERT INTO attendance_events (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at, review_state)
      VALUES ('arrival', 'assignment', 'worker', 'arrival', 'self', ?, ?, ?, 'accepted')`).bind(now, now, now).run();
    expect(await home("owner")).toMatchObject({ data: { liveVisits: [], upcoming: [{ jobId: "mine" }] } });
  } finally { f.db.close(); date.mockRestore(); }
});

test("a crew that set off late stays on the way in every customer read until anyone arrives or three hours after the booked end", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const start = now + 5 * minute, end = now + 45 * minute;
    await f.db.batch([
      f.db.prepare(`INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state) VALUES ('shift', 'visit', ?, ?, 'carpentry', 'es', 'planned')`).bind(start, end),
      f.db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('lead', 'shift', 1, 0)"),
      f.db.prepare(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
        VALUES ('assignment', 'lead', 'worker-member', 'ordinary', 'confirmed', 'foreman', 3, ?, ?)`).bind(start, end),
    ]);
    const get = async (path: string) => (await f.request(path, "owner")).body as any;
    const home = async () => resultSchema(getHomeRoute.output).parse((await f.request("/home?placeId=place", "owner")).body);
    const departed = (visit: any) => expect(visit).toMatchObject({ status: "on_the_way", step: "on_the_way" });

    date.mockReturnValue(end + 10 * minute);
    expect(await home()).toMatchObject({ data: { liveVisits: [], upcoming: [] } });

    await f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, assignment_id, actor_id, kind, at, band_start, band_end)
      VALUES ('late', 'visit', 'assignment', 'worker', 'setting_off', ?, ?, ?)`).bind(end + 5 * minute, end + 5 * minute, end + 20 * minute).run();
    departed((await home()).data.liveVisits[0]!.visit);
    departed((await get("/jobs")).data.live.visit);
    departed((await get("/jobs/mine?view=today")).data.job.visit);
    departed((await get("/jobs/mine")).data.job.visit);

    date.mockReturnValue(end + 3 * 60 * minute + minute);
    expect(await home()).toMatchObject({ data: { liveVisits: [] } });
  } finally { f.db.close(); date.mockRestore(); }
});

test("every state of a visit reads the same for its customer in Now, bookings, the today view and the job", async () => {
  const date = spyOn(Date, "now").mockReturnValue(now);
  const f = await fixture();
  try {
    const start = now + 5 * minute, end = now + 45 * minute, trip = 3 * 60 * minute;
    await f.db.batch([
      f.db.prepare(`INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state) VALUES ('shift', 'visit', ?, ?, 'carpentry', 'es', 'planned')`).bind(start, end),
      f.db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('lead', 'shift', 1, 0)"),
      f.db.prepare(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
        VALUES ('assignment', 'lead', 'worker-member', 'ordinary', 'confirmed', 'foreman', 3, ?, ?)`).bind(start, end),
    ]);
    const get = async (path: string) => (await f.request(path, "owner")).body as any;
    // [Now, bookings list, today view, job page]: where the visit is and what it says.
    const read = async () => {
      const job = await get("/jobs/mine");
      const home = resultSchema(getHomeRoute.output).parse((await f.request("/home?placeId=place", "owner")).body).data;
      const live = home.liveVisits[0]?.visit;
      return {
        now: live ? live.status : home.upcoming.length ? "upcoming" : "absent",
        list: (await get("/jobs")).data.live?.visit.status ?? "absent",
        today: (await get("/jobs/mine?view=today")).data?.job?.visit?.status ?? "absent",
        job: (() => { const visit = (job as any).data.job.visit; return visit ? visit.status ?? "none" : "absent"; })(),
      };
    };
    const all = (now: string, list: string, today: string, job: string) => ({ now, list, today, job });
    const off = (id: string, at: number) => f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, assignment_id, actor_id, kind, at, band_start, band_end)
      VALUES (?, 'visit', 'assignment', 'worker', 'setting_off', ?, ?, ?)`).bind(id, at, at, at + 10 * minute).run();
    const arrive = (id: string, at: number, state: string) => f.db.prepare(`INSERT INTO attendance_events (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at, review_state, reason_code)
      VALUES (?, 'assignment', 'worker', 'arrival', 'self', ?, ?, ?, ?, ?)`).bind(id, at, at, at, state, state === "accepted" ? null : "out_of_window").run();
    const stamp = (id: string, kind: string, at: number) => f.db.prepare(kind === "on_site"
      ? "INSERT INTO customer_updates (id, visit_id, kind, occurred_at, recorded_at) VALUES (?, 'visit', ?, ?, ?)"
      : "INSERT INTO customer_updates (id, visit_id, actor_id, kind, recorded_at) VALUES (?, 'visit', 'foreman', ?, ?)").bind(...(kind === "on_site" ? [id, kind, at, at] : [id, kind, at])).run();

    // Confirmed: the visit is booked and nobody has moved. Early tap: a departure from before the trip counts for nothing.
    expect(await read()).toMatchObject(all("upcoming", "absent", "confirmed", "none"));
    await off("early", start - trip - minute);
    expect(await read()).toMatchObject(all("upcoming", "absent", "confirmed", "none"));

    // On the way, whether or not anybody shares a position.
    await off("off", now - minute);
    expect(await read()).toMatchObject(all("on_the_way", "on_the_way", "on_the_way", "on_the_way"));

    // Check-in under review: nobody is told that somebody has arrived, and nobody is on the way any more either.
    await arrive("flagged", now, "needs_review");
    expect(await read()).toMatchObject(all("upcoming", "absent", "confirmed", "none"));

    // Checked in early, before the booked start: live and on site at once.
    await arrive("arrival", now, "accepted");
    await stamp("on-site", "on_site", now);
    expect(await read()).toMatchObject(all("on_site", "on_site", "on_site", "on_site"));

    // Checked in on time, and the work under way, long after the booked end.
    date.mockReturnValue(end + 90 * minute);
    expect(await read()).toMatchObject(all("on_site", "on_site", "on_site", "on_site"));
    await stamp("working", "working", end + 60 * minute);
    expect(await read()).toMatchObject(all("working", "working", "working", "working"));

    // Finished: no longer live anywhere.
    await stamp("finished", "finished", end + 80 * minute);
    await f.db.prepare("UPDATE visits SET state = 'finished' WHERE id = 'visit'").run();
    expect(await read()).toMatchObject({ now: "absent", list: "absent" });

    // Cancelled: no longer live anywhere either.
    await f.db.prepare("UPDATE visits SET state = 'cancelled', cancelled_at = ?, cancelled_by = 'owner' WHERE id = 'visit'").bind(now).run();
    expect(await read()).toMatchObject({ now: "absent", list: "absent" });
  } finally { f.db.close(); date.mockRestore(); }
});
