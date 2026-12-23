import { afterEach, expect, mock, spyOn, test } from "bun:test";
import {
  accountHistoryRoute, deleteHistoryRoute, emailStartRoute, expectedContextHeader, expectedSessionHeader, HISTORY_GROUPS, historyVisibilityRoute,
  operationIdHeader, resultSchema,
} from "@plannearby/api-contract";
import type { HistoryGroup, ResponseSchema } from "@plannearby/api-contract";
import { castSql, ids } from "../seed/cast";
import { constructionSql } from "../seed/construction";
import { sessionsSql } from "../seed/sessions";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { loadDeliveryKey, randomToken } from "../src/modules/auth/crypto";
import { otpEmailEffect } from "../src/modules/auth/mail-effect";
import { hashSessionCredential, sessionCookieName } from "../src/modules/auth/session";
import { sweepMediaRetention } from "../src/modules/media/retention";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";

const origin = "https://plannearby.test";
const minute = 60_000, day = 86_400_000;
const instant = Date.UTC(2026, 11, 20, 12);
const secret = "history-fixture secret not for deployment";
const people = {
  claire: { context: "seed-claire-customer-context" }, mateo: { context: "seed-mateo-foreman-context" },
  diego: { context: "seed-diego-worker-context" }, sam: { context: "seed-sam-customer-context" },
} as const;
type Person = keyof typeof people;
const all = [...HISTORY_GROUPS];
const open: TestD1[] = [];
let now = instant;
afterEach(() => {
  mock.restore();
  for (const db of open.splice(0)) db.close();
});

const seeds = (sql: string) => sql.split(/;\n/).map((statement) => statement.trim()).filter(Boolean);

// The seeded job, finished, signed off and paid, between Claire (customer), Mateo (foreman) and Diego (worker). Sam may view its place.
async function fixture() {
  const db = await createTestD1();
  open.push(db);
  now = instant;
  spyOn(Date, "now").mockImplementation(() => now);
  const wakes: string[] = [], hints: string[] = [];
  const env = {
    DB: db, OTP_HMAC_KEY: secret, EFFECTS_ENCRYPTION_KEY: "A".repeat(43), MAIL_TRANSPORT: "cloudflare", MAIL_FROM: "mail@example.test",
    SEND_EMAIL: { send: async () => ({ messageId: "id" }) }, EFFECTS: { async send({ workKeys }: { workKeys: string[] }) { wakes.push(...workKeys); } },
    LIVE: { getByName: () => ({ publishInvalidation: async (name: string) => { hints.push(name); } }) },
  } as unknown as Bindings;
  const app = createApp().onError((error) => { throw error; });
  const run = (sql: string, ...params: unknown[]) => db.prepare(sql).bind(...params);
  const tokens = Object.fromEntries((Object.keys(people) as Person[]).map((person) => [person, randomToken()])) as Record<Person, string>;
  const cast = await castSql("example.test", secret);
  const old = instant - 10 * day;
  await db.batch([...seeds(cast.sql), ...seeds(constructionSql("paid-recorded"))].map((sql) => db.prepare(sql)));
  await db.batch([
    ...(["mateo", "diego"] as const).map((person) => run("INSERT INTO account_contexts (id, account_id, role) VALUES (?, ?, 'customer')", `${person}-own`, ids[person])),
    ...await Promise.all((Object.keys(people) as Person[]).map(async (person) => run(`INSERT INTO sessions
      (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at) VALUES (?, ?, ?, ?, 'device', 1, ?)`,
    `${person}-session`, ids[person], await hashSessionCredential(tokens[person]), people[person].context, instant + 30 * day))),
    run("INSERT INTO push_installations VALUES ('phone', ?, 'device', 'diego-session', 'token', 1, 'ios', 'active', 1)", ids.diego),
    run("INSERT INTO account_security_events VALUES ('security', ?, ?, 'session_revoked', 1, 'signed_out')", ids.claire, ids.claire),
    run("INSERT INTO support_cases (id, reporter_id, kind, state, message, received_at) VALUES ('support', ?, 'other', 'open', 'Help', 1)", ids.claire),
    run("UPDATE visits SET state = 'finished' WHERE id = ?", ids.visit),
    run("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = ?", old, ids.job),
    run("INSERT INTO rating_eligibilities VALUES (?, ?, 'seed-completion', ?, ?, ?)", ids.job, ids.claire, ids.mateo, old, old + 20 * day),
    run("INSERT INTO ratings VALUES ('rating', ?, ?, 5, 'Good', 'en', ?, 'submitted')", ids.job, ids.claire, old + 1),
    run("INSERT INTO document_translations VALUES ('request', ?, 'es', 'en', '{\"text\":\"Puerta\"}', 'google', 'nmt', ?), ('quote', ?, 'en', 'es', '{\"scope\":\"Door\"}', 'google', 'nmt', ?)",
      ids.job, old, ids.version, old),
    // The trip and the worker's request about his own departure.
    run(`INSERT INTO visit_activity_events (id, visit_id, assignment_id, actor_id, kind, at, band_start, band_end, customer_update_id)
      VALUES ('left', ?, 'seed-assignment-diego', ?, 'setting_off', ?, ?, ?, 'seed-on-way')`, ids.visit, ids.diego, old, old + 1, old + 2),
    run(`INSERT INTO attendance_correction_requests (id, assignment_id, attendance_event_id, requester_id, reason_code, requested_at, state)
      VALUES ('dispute', 'seed-assignment-diego', 'seed-departure', ?, 'disputed', ?, 'requested')`, ids.diego, old),
    ...["seed-arrival", "seed-departure"].map((event) => run(`INSERT INTO attendance_locations
      (event_id, account_id, latitude, longitude, accuracy_meters, fixed_at, distance_meters) VALUES (?, ?, 0.5, 0.5, 10, 1, 77)`, event, ids.diego)),
    run("UPDATE attendance_locations SET shared_at = ? WHERE event_id = 'seed-arrival'", old),
    // Messages between customer and foreman, and in the crew.
    run("INSERT INTO chat_threads (id, job_id, audience, write_state, last_position) VALUES ('job-chat', ?, 'job', 'open', 2), ('crew-chat', ?, 'crew', 'open', 1)", ids.job, ids.job),
    ...([["job-chat", "claire"], ["job-chat", "mateo"], ["crew-chat", "mateo"], ["crew-chat", "diego"]] as const).map(([thread, person]) =>
      run("INSERT INTO chat_members (thread_id, context_id, can_send, visible_from) VALUES (?, ?, 1, 1)", thread, people[person].context)),
    ...([["hello", "job-chat", "claire", 1], ["reply", "job-chat", "mateo", 2], ["crew", "crew-chat", "diego", 1]] as const).flatMap(([id, thread, person, position]) => [
      run("INSERT INTO chat_messages VALUES (?, ?, ?)", id, thread, people[person].context),
      run(`INSERT INTO chat_entries (id, root_id, thread_id, revision, position, source_language, original_text, received_at)
        VALUES (?, ?, ?, 1, ?, 'en', 'Text', ?)`, `${id}-1`, id, thread, position, old),
    ]),
    run("INSERT INTO message_translations VALUES ('hello', 1, 'es', 'en', 'ready', 'Texto', 'google', 'nmt', 1)"),
    run("INSERT INTO thread_reads VALUES ('job-chat', ?, 2)", people.claire.context),
    run("INSERT INTO market_cities VALUES ('1', 'ES', NULL, NULL, 'City', 0, 0, 1)"),
    run("INSERT INTO link_targets VALUES ('chat-link', 'thread', 'job-chat', ?, ?)", people.mateo.context, instant + day),
    ...(Object.keys(people) as Person[]).flatMap((person) => {
      const own = ids[person], context = people[person].context, id = (name: string) => `${person}-${name}`;
      const place = (name: string) => [
        run("INSERT INTO places (id, owner_id, alias, normalized_address, state) VALUES (?, ?, 'Home', 'Street', 'pending_location')", id(name), own),
        run("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES (?, ?, ?, ?)", id(name), own, old, old),
        run("UPDATE places SET named_approver_id = owner_id, state = 'active', pin = '{\"latitude\":0,\"longitude\":0}' WHERE id = ?", id(name)),
        run("INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from) VALUES (?, ?, ?, 'view', ?, ?)", id(`${name}-grant`), id(name), own, own, old),
        run("INSERT INTO access_audit (id, place_id, actor_id, subject_account_id, kind, at) VALUES (?, ?, ?, ?, 'grant_issued', ?)", id(`${name}-audit`), id(name), own, own, old),
      ];
      return [
        ...["unused", "once-shared", "invited", "checked", "audited"].flatMap(place),
        run("INSERT INTO place_people (place_id, account_id, verified_from, history_from, ends_at) VALUES (?, ?, 1, 1, 2)", id("once-shared"), ids.lucia),
        run(`INSERT INTO invitations (id, token_hash, recipient_key, place_id, address_revision, inviter_id, grant_snapshot, issued_at, expires_at, ended_at, state)
          VALUES (?, ?, 'key', ?, 0, ?, '{"kind":"place_view"}', 1, 172800001, 2, 'withdrawn')`, id("invite"), id("hash"), id("invited"), own),
        run("INSERT INTO authority_verifications (id, place_id, address_revision, kind, verified_by, verified_at) VALUES (?, ?, 0, 'place_pin', ?, 1)", id("check"), id("checked"), ids.ines),
        run("INSERT INTO access_audit (id, place_id, actor_id, kind, at) VALUES (?, ?, ?, 'place_verified', 1)", id("operator-audit"), id("audited"), ids.ines),
        run(`INSERT INTO notifications (id, context_id, event_key, kind, created_at, read_at) VALUES
          (?1, ?3, ?1, 'crew_departed', ?4, ?4), (?2, ?3, ?2, 'crew_departed', ?4, NULL)`, id("read"), id("unread"), context, old),
        run(`INSERT INTO market_listings (id, author_id, kind, city_id, display_name, service, description, search_text, published_at)
          VALUES (?, ?, 'individual', '1', 'Name', 'Doors', 'Repairs', 'DOORS', ?)`, id("post"), own, old),
        run("INSERT INTO media_stages VALUES (?, ?, 'request', 'draft', ?, ?)", id("stage"), context, instant - day, instant + 6 * day),
        ...["loose", "linked", "held"].map((name) => run(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, state, etag, retention_class)
          VALUES (?, ?, ?, 'image/jpeg', 10, 'ready', 'etag', 'unlinked')`, id(name), id("stage"), id(name))),
        run("INSERT INTO request_attachments VALUES (?, ?)", ids.job, id("linked")),
        run("INSERT INTO retention_holds (id, record_kind, record_id, reason, review_at) VALUES (?, 'attachment', ?, 'case', 1)", id("hold"), id("held")),
        run("INSERT INTO visit_live_locations VALUES (?, ?, ?, 0, 0, 0, NULL, NULL, ?, ?)", ids.visit, own,
          person === "mateo" ? "foreman" : person === "diego" ? "worker" : "customer", instant - 1, instant + minute),
      ];
    }),
    // A notice of a message that is still unread, although the notice itself was marked read.
    run("INSERT INTO notifications VALUES ('unread-message', ?, 'chat_message:hello-1', 'chat_message', 'chat-link', ?, ?)", people.mateo.context, old, old),
    run("INSERT INTO notifications VALUES ('read-message', ?, 'chat_message:reply-1', 'chat_message', NULL, ?, NULL)", people.claire.context, old),
    run(`INSERT INTO market_listings (id, author_id, team_grant_id, kind, city_id, service, description, search_text, published_at)
      VALUES ('team-post', ?, 'seed-mateo-provider_admin-role', 'team', '1', 'Doors', 'Repairs', 'DOORS', ?)`, ids.mateo, old),
    // The seeded 24 November carries Diego's shift; the 25th carries nothing.
    ...([["free", "2026-11-25", "worker", "diego"], ["today", "2026-12-20", "worker", "diego"], ["office", "2026-11-26", "employer", "mateo"]] as const).map(([id, date, source, by]) =>
      run(`INSERT INTO availability_intervals (id, membership_id, week_day_or_date, starts_at, ends_at, kind, source, recorded_by, recorded_at)
        VALUES (?, 'seed-diego-member', ?, ?, ?, 'available', ?, ?, 1)`, id, date, Date.parse(`${date}T07:00:00Z`), Date.parse(`${date}T09:00:00Z`), source, ids[by])),
    run(`INSERT INTO availability_intervals (id, membership_id, week_day_or_date, starts_at, ends_at, kind, source, recorded_by, recorded_at)
      VALUES ('same-day', 'seed-diego-member', '2026-11-24', ?, ?, 'available', 'worker', ?, 1)`, Date.UTC(2026, 10, 24, 18), Date.UTC(2026, 10, 24, 19), ids.diego),
    run(`INSERT INTO availability_intervals (id, membership_id, week_day_or_date, starts_offset_ms, ends_offset_ms, kind, source, recorded_by, recorded_at)
      VALUES ('weekly', 'seed-diego-member', '1', 0, 10, 'available', 'worker', ?, 1)`, ids.diego),
  ]);

  const headers = (person: Person) => ({ Authorization: `Bearer ${tokens[person]}` });
  async function request(person: Person | null, path: string, body?: { operationId?: string } & Record<string, unknown>, extra: Record<string, string> = person ? headers(person) : {}) {
    return app.request(`${origin}/api/v1${path}`, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: { ...extra, ...body ? { "Content-Type": "application/json" } : {}, ...body?.operationId ? { [operationIdHeader]: body.operationId } : {} } },
    env, { props: {}, waitUntil() {}, passThroughOnException() {} });
  }
  const device = (person: Person) => ({ email: `${person}@example.test`, deviceId: "install", transport: "native" as const });
  async function code(person: Person) {
    const { attemptId } = await data(await request(null, emailStartRoute.path, device(person)), emailStartRoute.output);
    const job = await run("SELECT id, kind, resource_ref FROM effect_outbox WHERE id = ?", wakes.at(-1)).first<{ id: string; kind: string; resource_ref: string }>();
    const mail = await otpEmailEffect.prepareMail((await loadDeliveryKey(env.EFFECTS_ENCRYPTION_KEY))!, job!);
    expect(mail?.subject).toBe("Plan Nearby code");
    return { attempt: attemptId, code: /\b\d{6}\b/.exec(mail!.text)![0] };
  }
  const history = async (person: Person) => data(await request(person, accountHistoryRoute.path), accountHistoryRoute.output);
  const erase = (person: Person, proof: { attempt: string; code: string }, asOf: number, groups: HistoryGroup[] = all, operationId = "erase", change = {}) =>
    request(person, deleteHistoryRoute.path, { operationId, payload: { ...device(person), ...proof, groups, asOf, ...change } });
  return { db, env, run, hints, tokens, request, code, history, erase };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function data<Output extends ResponseSchema>(response: Response, schema: Output) {
  const result = resultSchema(schema).parse(await response.json());
  if (!result.ok) throw new Error(`Request failed: ${response.status} ${result.error.code}`);
  return result.data;
}

// Every table of the schema as it is now, so a table added later is covered without a change here. Only the command's own
// bookkeeping is left out.
async function dump(db: TestD1) {
  const { results } = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all<{ name: string }>();
  const tables: Record<string, string[]> = {};
  for (const { name } of results) {
    if (["otp_attempts", "otp_events", "otp_lockouts", "sync_scope_state"].includes(name)) continue;
    const rows = await db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all<Record<string, unknown>>();
    tables[name] = rows.results.filter(({ command }) => command !== "account.delete_history").map((row) => JSON.stringify(row));
  }
  return tables;
}

// What differs, by table: the key of each row that is gone, and the columns that changed in the rows that stayed.
function difference(before: Record<string, string[]>, after: Record<string, string[]>) {
  const key = (row: string) => { const { id, event_id, account_id, place_id } = JSON.parse(row) as Record<string, string>; return id ?? event_id ?? place_id ?? account_id!; };
  const found: Record<string, Record<string, unknown>> = {};
  for (const table of Object.keys({ ...before, ...after })) {
    const kept = new Set(after[table]), known = new Set(before[table]);
    const added = new Map(after[table]!.filter((row) => !known.has(row)).map((row) => [key(row), JSON.parse(row) as Record<string, unknown>]));
    for (const row of before[table]!.filter((row) => !kept.has(row))) {
      const next = added.get(key(row)), old = JSON.parse(row) as Record<string, unknown>;
      added.delete(key(row));
      (found[table] ??= {})[key(row)] = next ? Object.fromEntries(Object.entries(next).filter(([column, value]) => value !== old[column])) : "gone";
    }
    for (const id of added.keys()) (found[table] ??= {})[id] = "added";
  }
  return found;
}

// Each holds rows about the shared job or about the account's safety, so an empty table cannot make the comparison pass.
const relied = ["jobs", "requests", "open_requests", "document_translations", "quotes", "quote_versions", "quote_items", "approvals", "visits", "visit_windows",
  "shifts", "shift_slots", "assignments", "cover_gaps", "cover_offers", "attendance_events", "attendance_correction_requests", "visit_activity_events",
  "customer_updates", "safety_versions", "safety_acknowledgements", "completions", "completion_items", "sign_offs", "bills", "paid_records",
  "rating_eligibilities", "ratings", "chat_threads", "chat_members", "chat_messages", "chat_entries", "message_translations", "thread_reads",
  "request_attachments", "media_stages", "invitations", "authority_verifications", "sessions", "push_installations", "account_security_events", "support_cases",
  "accounts", "account_contexts", "memberships", "membership_roles", "link_targets", "retention_holds"];

const ownRows = (person: Person): Record<string, Record<string, unknown>> => ({
  places: { [`${person}-unused`]: "gone" }, place_people: { [`${person}-unused`]: "gone" },
  place_grants: { [`${person}-unused-grant`]: "gone" }, access_audit: { [`${person}-unused-audit`]: "gone" },
  notifications: { [`${person}-read`]: "gone" }, market_listings: { [`${person}-post`]: "gone" },
  attachments: { [`${person}-loose`]: { delete_after: instant } }, visit_live_locations: { [ids[person]]: "gone" },
});
const groups = { places: 1, notices: 1, posts: 1, uploads: 1, availability: 0, live_location: 1, check_in_locations: 0 };

test.each([
  ["claire", { ...ownRows("claire"), notifications: { "claire-read": "gone", "read-message": "gone" } }, { ...groups, notices: 2 },
    { jobs: 1, attendance: 0, messages: 1, ratings: 1 }],
  ["mateo", ownRows("mateo"), groups, { jobs: 1, attendance: 0, messages: 1, ratings: 0 }],
  ["diego", { ...ownRows("diego"), availability_intervals: { free: "gone" },
    attendance_locations: { "seed-arrival": { latitude: null, longitude: null }, "seed-departure": "gone" } },
  { ...groups, availability: 1, check_in_locations: 2 }, { jobs: 1, attendance: 2, messages: 1, ratings: 0 }],
] as const)("%s deletes every group: exactly the counted rows go, and every other row of every table stays as it was", async (person, expected, counts, kept) => {
  const f = await fixture();
  const seen = await f.history(person);
  expect(seen).toEqual({ asOf: instant, groups: counts, kept, hiddenBefore: null });
  const siteLog = async () => (await (await f.request("mateo", `/visits/${ids.visit}/log?locations=1`)).json() as { data: unknown }).data;
  const log = JSON.stringify(await siteLog());
  expect(log).toContain('"sharedLocation"');
  const proof = await f.code(person);
  const before = await dump(f.db);
  for (const table of relied) expect({ table, rows: before[table]!.length }).not.toEqual({ table, rows: 0 });

  const calls = { ...f.db.calls };
  const result = await data(await f.erase(person, proof, seen.asOf), deleteHistoryRoute.output);
  expect(f.db.calls.batch - calls.batch).toBe(1);
  expect(f.db.calls.query - calls.query).toBe(0);
  expect(f.db.calls.prepare - calls.prepare).toBeLessThanOrEqual(24);
  expect(result).toEqual({ status: "deleted", history: { ...seen, groups: Object.fromEntries(all.map((group) => [group, 0])) } } as never);

  const after = await dump(f.db);
  const changed = difference(before, after);
  expect(changed).toEqual(expected as never);
  expect(relied.filter((table) => table in changed)).toEqual([]);
  expect(Object.values(counts).reduce((sum, value) => sum + value)).toBe(Object.entries(expected)
    .filter(([table]) => !["place_people", "place_grants", "access_audit"].includes(table)).flatMap(([, rows]) => Object.keys(rows)).length);
  expect(JSON.stringify(await siteLog())).toBe(log);
  expect((await f.run("PRAGMA foreign_key_check").all()).results).toEqual([]);
  // The other devices of this account, and nobody else's, start their cached copies afresh.
  expect((await f.run("SELECT DISTINCT c.account_id FROM sync_scope_state s JOIN account_contexts c ON c.id = s.context_id WHERE s.visibility_epoch > 0").all()).results)
    .toEqual([{ account_id: ids[person] }]);
  expect(f.hints).toContain(`provider-job:${ids.job}`);

  // A lost answer: the same request again deletes nothing more and gives the same answer.
  now += minute;
  expect(await data(await f.erase(person, proof, seen.asOf), deleteHistoryRoute.output)).toMatchObject({ status: "deleted", history: { kept } });
  expect(difference(after, await dump(f.db))).toEqual({});
  // The used code cannot delete anything else.
  expect((await f.erase(person, proof, seen.asOf, all, "again")).status).toBe(409);
});

test("only the chosen groups are deleted", async () => {
  const f = await fixture();
  const { asOf } = await f.history("diego");
  const proof = await f.code("diego"), before = await dump(f.db);
  await data(await f.erase("diego", proof, asOf, ["posts"]), deleteHistoryRoute.output);
  expect(difference(before, await dump(f.db))).toEqual({ market_listings: { "diego-post": "gone" } });
  expect(await f.run("SELECT count(*) AS n FROM sync_scope_state").first("n")).toBe(0);
});

test("a wrong, expired, locked or foreign code deletes nothing", async () => {
  const f = await fixture();
  const { asOf } = await f.history("claire");
  const proof = await f.code("claire");
  const wrong = proof.code === "999999" ? "000000" : "999999";
  const foreign = await f.code("sam");
  const before = await dump(f.db);
  const untouched = async () => expect(difference(before, await dump(f.db))).toEqual({});

  expect(await data(await f.erase("claire", { ...proof, code: wrong }, asOf), deleteHistoryRoute.output)).toEqual({ status: "wrong_code", triesLeft: 4 });
  // The same request sent twice counts once.
  expect(await data(await f.erase("claire", { ...proof, code: wrong }, asOf), deleteHistoryRoute.output)).toEqual({ status: "wrong_code", triesLeft: 4 });
  // Neither another mailbox's code nor that mailbox itself opens this account, and the attempt stays usable by its owner.
  expect((await f.erase("claire", foreign, asOf)).status).toBe(404);
  expect((await f.erase("claire", foreign, asOf, all, "erase", { email: "sam@example.test" })).status).toBe(404);
  expect((await f.erase("claire", { ...foreign, code: "123456" }, asOf, all, "erase", { email: "sam@example.test" })).status).toBe(404);
  expect(await f.run("SELECT count(*) AS n FROM otp_attempts WHERE state = 'consumed'").first("n")).toBe(0);
  expect(await f.run("SELECT count(*) AS n FROM otp_events WHERE kind = 'verify_failed'").first("n")).toBe(3);
  expect((await f.request(null, deleteHistoryRoute.path, { operationId: "erase", payload: { email: "claire@example.test", deviceId: "install",
    transport: "native", ...proof, groups: all, asOf } })).status).toBe(401);
  for (const change of [{ asOf: now + 1 }, { groups: [] }, { groups: ["jobs"] }, { groups: ["posts", "posts"] }]) {
    expect((await f.erase("claire", proof, asOf, all, "erase", change)).status).toBe(422);
  }
  await untouched();

  for (let attempt = 2; attempt <= 4; attempt++) {
    expect(await data(await f.erase("claire", { ...proof, code: wrong }, asOf, all, `wrong-${attempt}`), deleteHistoryRoute.output))
      .toEqual({ status: "wrong_code", triesLeft: 5 - attempt });
  }
  expect((await f.erase("claire", { ...proof, code: wrong }, asOf, all, "wrong-5")).status).toBe(429);
  expect((await f.erase("claire", proof, asOf)).status).toBe(429);
  now += 11 * minute;
  expect((await f.erase("sam", foreign, asOf)).status).toBe(200);
  await untouched();
});

test("a code asked for a deletion can sign in or delete, but never both", async () => {
  const f = await fixture();
  const { asOf } = await f.history("claire");
  const proof = await f.code("claire");
  await data(await f.erase("claire", proof, asOf), deleteHistoryRoute.output);
  const sessions = await f.run("SELECT count(*) AS n FROM sessions").first("n");
  expect((await f.request(null, `/auth/email/${proof.attempt}/verify`, { operationId: "erase",
    payload: { email: "claire@example.test", deviceId: "install", transport: "native", code: proof.code } })).status).toBe(409);
  expect(await f.run("SELECT count(*) AS n FROM sessions").first("n")).toBe(sessions);
});

test("rows newer than what the person was shown stay", async () => {
  const f = await fixture();
  const { asOf } = await f.history("diego");
  now += minute;
  await f.db.batch([
    f.run("INSERT INTO notifications VALUES ('new-notice', ?, 'new-notice', 'crew_departed', NULL, ?, ?)", people.diego.context, now, now),
    f.run("UPDATE notifications SET read_at = ? WHERE id = 'diego-unread'", now),
    f.run("UPDATE market_listings SET published_at = ? WHERE id = 'diego-post'", now),
    f.run(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, state, etag, retention_class, created_at)
      VALUES ('new-file', 'diego-stage', 'new-file', 'image/jpeg', 10, 'ready', 'etag', 'unlinked', ?)`, now),
    f.run("UPDATE availability_intervals SET recorded_at = ? WHERE id = 'free'", now),
    f.run("INSERT INTO access_audit (id, place_id, actor_id, subject_account_id, kind, at) VALUES ('new-audit', 'diego-unused', ?, ?, 'grant_issued', ?)", ids.diego, ids.diego, now),
    f.run(`INSERT INTO attendance_events (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at, review_state, reason_code)
      VALUES ('late', 'seed-assignment-diego', ?, 'departure', 'self', 1, 1, ?, 'needs_review', 'duplicate_event')`, ids.diego, now),
    f.run("INSERT INTO attendance_locations VALUES ('late', ?, 0.5, 0.5, 10, 1, 77, NULL)", ids.diego),
  ]);
  const proof = await f.code("diego"), before = await dump(f.db);
  expect(await data(await f.erase("diego", proof, asOf), deleteHistoryRoute.output)).toMatchObject({ history: {
    groups: { places: 1, notices: 2, posts: 1, uploads: 1, availability: 1, live_location: 0, check_in_locations: 1 } } });
  expect(difference(before, await dump(f.db))).toEqual({
    notifications: { "diego-read": "gone" }, attachments: { "diego-loose": { delete_after: now } }, visit_live_locations: { [ids.diego]: "gone" },
    attendance_locations: { "seed-arrival": { latitude: null, longitude: null }, "seed-departure": "gone" },
  });
});

test("a failure half-way leaves everything as it was, the code included", async () => {
  const f = await fixture();
  const { asOf } = await f.history("claire");
  const proof = await f.code("claire");
  const states = async () => ({ ...await dump(f.db), otp: (await f.run("SELECT * FROM otp_attempts").all()).results.map((row) => JSON.stringify(row)),
    receipts: (await f.run("SELECT * FROM operation_receipts").all()).results.map((row) => JSON.stringify(row)) });
  // Uploads are the last group.
  await f.db.batch([
    f.run("INSERT INTO market_cities VALUES ('99', 'ES', NULL, NULL, 'Fault', 0, 0, 1)"),
    f.run(`CREATE TRIGGER broken BEFORE UPDATE ON attachments WHEN EXISTS (SELECT 1 FROM market_cities WHERE id = '99')
      BEGIN SELECT RAISE(ABORT, 'broken'); END`),
  ]);
  const before = await states();
  await expect(f.erase("claire", proof, asOf)).rejects.toThrow("broken");
  expect(await states()).toEqual(before);
  await f.run("DELETE FROM market_cities WHERE id = '99'").run();
  expect(await data(await f.erase("claire", proof, asOf), deleteHistoryRoute.output)).toMatchObject({ status: "deleted" });
});

test("a place made and pinned through the app can go, and its creation sent again does not bring it back", async () => {
  const f = await fixture();
  const created = await (await f.request("sam", "/places", { operationId: "make", payload: { alias: "New", address: "New street 1" } })).json() as { data: { id: string; revision: number } };
  await f.request("sam", `/places/${created.data.id}/pin`, { operationId: "pin", expectedRevision: created.data.revision, payload: { pin: { latitude: 1, longitude: 1 } } });
  expect((await f.history("sam")).groups.places).toBe(2);
  const { asOf } = await f.history("sam");
  await data(await f.erase("sam", await f.code("sam"), asOf, ["places"]), deleteHistoryRoute.output);
  expect((await f.run("SELECT id FROM places WHERE owner_id = ? ORDER BY id", ids.sam).all()).results)
    .toEqual(["audited", "checked", "invited", "once-shared"].map((name) => ({ id: `sam-${name}` })));
  expect((await f.request("sam", "/places", { operationId: "make", payload: { alias: "New", address: "New street 1" } })).status).toBe(404);
  expect(await f.run("SELECT count(*) AS n FROM places WHERE owner_id = ?", ids.sam).first("n")).toBe(4);
});

test("an active place stays for someone who booked a session, because it opens the bookings", async () => {
  const f = await fixture();
  expect((await f.history("claire")).groups.places).toBe(1);
  await f.db.batch(seeds((await sessionsSql("example.test", secret)).sql).map((sql) => f.db.prepare(sql)));
  const { asOf, groups: shown } = await f.history("claire");
  expect(shown.places).toBe(0);
  const proof = await f.code("claire"), before = await dump(f.db);
  await data(await f.erase("claire", proof, asOf), deleteHistoryRoute.output);
  const changed = difference(before, await dump(f.db));
  expect(Object.keys(changed).sort()).toEqual(["attachments", "market_listings", "notifications", "visit_live_locations"]);
});

test("hidden past jobs and shifts leave only that person's lists, and what is unpaid or in dispute stays", async () => {
  const f = await fixture();
  const get = async (person: Person, path: string) => {
    const response = await f.request(person, path);
    expect({ path, status: response.status }).toEqual({ path, status: 200 });
    return JSON.stringify((await response.json() as { data: unknown }).data);
  };
  const lists = async () => ({
    claire: (await get("claire", "/jobs?segment=past")).includes(ids.job),
    place: (await get("claire", `/places/${ids.villa}`)).includes(ids.job),
    sam: (await get("sam", "/jobs?segment=past")).includes(ids.job),
    mateo: (await get("mateo", "/jobs?segment=past")).includes(ids.job),
    diego: (await get("diego", "/shifts?segment=past")).includes(ids.shift),
  });
  const hide = async (person: Person, hidden = true, operationId = `${person}-${hidden}`) =>
    data(await f.request(person, historyVisibilityRoute.path, { operationId, payload: { hidden } }), historyVisibilityRoute.output);
  const shown = { claire: true, place: true, sam: true, mateo: true, diego: true };
  expect(await lists()).toEqual(shown);
  await hide("claire");
  expect(await lists()).toEqual({ ...shown, claire: false, place: false });
  for (const person of ["diego", "sam", "mateo"] as const) await hide(person);
  // A foreman's list is the business's.
  expect(await lists()).toEqual({ claire: false, place: false, sam: false, mateo: true, diego: false });
  // Hidden is not deleted, and a link still opens it.
  await get("claire", `/jobs/${ids.job}`);

  await f.run(`INSERT INTO problem_cases (id, job_id, reference, reporter_id, case_owner_id, category, state, opened_at, acknowledge_by, first_update_by, next_update_at)
    VALUES ('case', ?1, 'BB-CASE1', ?2, ?3, 'quality', 'open', ?4, ?4 + 1, ?4 + 1, ?4 + 1)`, ids.job, ids.claire, ids.ines, instant).run();
  expect(await lists()).toEqual({ claire: true, place: true, sam: false, mateo: true, diego: false });
  await f.run("UPDATE problem_cases SET state = 'closed', next_update_at = NULL WHERE id = 'case'").run();
  expect((await lists()).claire).toBe(false);
  const paid = await f.run("SELECT id, bill_id, actor_id, at FROM paid_records").first<{ id: string; bill_id: string; actor_id: string; at: number }>();
  await f.run("INSERT INTO paid_records (id, bill_id, actor_id, kind, prior_id, reason, at) VALUES ('correction', ?, ?, 'corrected', ?, 'Wrong transfer', ?)",
    paid!.bill_id, paid!.actor_id, paid!.id, paid!.at + 1).run();
  expect(await lists()).toEqual({ claire: true, place: true, sam: false, mateo: true, diego: false });

  for (const person of ["claire", "sam", "diego", "mateo"] as const) await hide(person, false);
  expect(await lists()).toEqual(shown);
  // What ended after the switch was set is not hidden by it.
  await f.run("INSERT INTO history_visibility SELECT id, 1 FROM account_contexts WHERE role IN ('customer', 'worker')").run();
  expect(await lists()).toEqual(shown);
});

test("the retention sweep removes the files of deleted uploads and no other", async () => {
  const f = await fixture();
  const { asOf } = await f.history("claire");
  await data(await f.erase("claire", await f.code("claire"), asOf, ["uploads"]), deleteHistoryRoute.output);
  const removed: string[] = [];
  await sweepMediaRetention({ DB: f.db, EVIDENCE: { delete: async (keys: string[]) => { removed.push(...keys); } } } as unknown as Bindings, now);
  expect(removed).toEqual(["claire-loose"]);
});

test("hiding sets one time for all of the account's own lists, a retry keeps it and showing them again removes it", async () => {
  const f = await fixture();
  const set = async (hidden: boolean, operationId: string, person: Person = "diego") =>
    (await data(await f.request(person, historyVisibilityRoute.path, { operationId, payload: { hidden } }), historyVisibilityRoute.output)).hiddenBefore as number | null;
  const before = { ...f.db.calls };
  expect(await set(true, "hide")).toBe(instant);
  expect(f.db.calls.batch - before.batch).toBe(1);
  expect((await f.run("SELECT * FROM history_visibility ORDER BY context_id").all()).results)
    .toEqual([{ context_id: "diego-own", hidden_before: instant }, { context_id: people.diego.context, hidden_before: instant }]);
  now += minute;
  expect(await set(true, "hide")).toBe(instant);
  expect(await set(true, "hide-more")).toBe(now);
  expect((await f.history("diego")).hiddenBefore).toBe(now as never);
  expect(await set(false, "show", "claire")).toBeNull();
  expect((await f.history("diego")).hiddenBefore).toBe(now as never);
  expect(await set(false, "show")).toBeNull();
  expect(await f.run("SELECT count(*) AS n FROM history_visibility").first("n")).toBe(0);
});

test("a cookie deletion needs the same origin and the session it was shown to", async () => {
  const f = await fixture();
  const { asOf } = await f.history("claire");
  const proof = await f.code("claire");
  const body = { operationId: "erase", payload: { email: "claire@example.test", deviceId: "install", transport: "native", ...proof, groups: ["posts"], asOf } };
  const cookie = { Cookie: `${sessionCookieName}=${f.tokens.claire}`, [expectedSessionHeader]: "claire-session", [expectedContextHeader]: people.claire.context };
  expect((await f.request("claire", deleteHistoryRoute.path, body, { ...cookie, Origin: "https://elsewhere.test" })).status).toBe(401);
  expect((await f.request("claire", deleteHistoryRoute.path, body, { ...cookie, Origin: origin, [expectedSessionHeader]: "sam-session" })).status).toBe(409);
  expect((await f.request("claire", deleteHistoryRoute.path, body, { ...cookie, Origin: origin })).status).toBe(200);
});
