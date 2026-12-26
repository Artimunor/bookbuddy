import { afterAll, afterEach, beforeAll, describe, expect, mock, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  accountHistoryRoute, appendThreadEntriesRoute, deleteHistoryRoute, emailStartRoute, emailVerifyRoute, expectedContextHeader, expectedSessionHeader, HISTORY_GROUPS, historyGroupLimit, historyVisibilityRoute,
  operationIdHeader, resultSchema,
} from "@plannearby/api-contract";
import type { AccountHistory, EmailPurpose, HistoryGroup, ResponseSchema } from "@plannearby/api-contract";
import { getPlatformProxy } from "wrangler";
import { castSql, ids } from "../seed/cast";
import { constructionSql } from "../seed/construction";
import { sessionsSql } from "../seed/sessions";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { loadDeliveryKey, loadOtpKey, mac, randomToken } from "../src/modules/auth/crypto";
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
const sizes = ({ groups }: Pick<AccountHistory, "groups">) => Object.fromEntries(all.map((group) => [group, groups[group].length]));
const open: TestD1[] = [];
let now = instant;
afterEach(() => {
  mock.restore();
  for (const db of open.splice(0)) db.close();
});

const seeds = (sql: string) => sql.split(/;\n/).map((statement) => statement.trim()).filter(Boolean);

// The seeded job, finished, signed off and paid, between Claire (customer), Mateo (foreman) and Diego (worker). Sam may view its place.
async function fixture(onWorkerd?: Pick<TestD1, "prepare" | "batch" | "calls" | "close">) {
  const db = (onWorkerd ?? await createTestD1()) as TestD1;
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
  async function mailed(person: Person, purpose?: EmailPurpose, language = "en") {
    const { attemptId } = await data(await request(null, emailStartRoute.path, { ...device(person), purpose }, { "Accept-Language": language, ...purpose ? headers(person) : {} }), emailStartRoute.output);
    const job = await run("SELECT id, kind, resource_ref FROM effect_outbox WHERE id = ?", wakes.at(-1)).first<{ id: string; kind: string; resource_ref: string }>();
    const mail = await otpEmailEffect.prepareMail((await loadDeliveryKey(env.EFFECTS_ENCRYPTION_KEY))!, job!);
    return { mail: mail!, proof: { attempt: attemptId, code: /\b\d{6}\b/.exec(mail!.text)![0] } };
  }
  const code = async (person: Person) => (await mailed(person, "delete_history")).proof;
  const history = async (person: Person) => data(await request(person, accountHistoryRoute.path), accountHistoryRoute.output);
  const erase = (person: Person, proof: { attempt: string; code: string }, { asOf, groups }: Pick<AccountHistory, "asOf" | "groups">,
    chosen: readonly HistoryGroup[] = all, operationId = "erase", change = {}) => request(person, deleteHistoryRoute.path, { operationId,
    payload: { ...device(person), ...proof, groups: Object.fromEntries(chosen.map((group) => [group, groups[group]])), asOf, ...change } });
  return { db, env, run, hints, tokens, request, device, mailed, code, history, erase };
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
  attachments: { [`${person}-loose`]: { state: "expired", delete_after: instant } }, visit_live_locations: { [ids[person]]: "gone" },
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
  expect({ ...seen, groups: sizes(seen) }).toEqual({ asOf: instant, groups: counts, kept, hiddenBefore: null,
    names: { [`${person}-unused`]: "Home", [`${person}-post`]: "Doors" } });
  const siteLog = async () => (await (await f.request("mateo", `/visits/${ids.visit}/log?locations=1`)).json() as { data: unknown }).data;
  const log = JSON.stringify(await siteLog());
  expect(log).toContain('"sharedLocation"');
  const proof = await f.code(person);
  const before = await dump(f.db);
  for (const table of relied) expect({ table, rows: before[table]!.length }).not.toEqual({ table, rows: 0 });

  const calls = { ...f.db.calls };
  const result = await data(await f.erase(person, proof, seen), deleteHistoryRoute.output);
  expect(f.db.calls.batch - calls.batch).toBe(1);
  expect(f.db.calls.query - calls.query).toBe(0);
  expect(f.db.calls.prepare - calls.prepare).toBeLessThanOrEqual(24);
  expect(result).toEqual({ status: "deleted", history: { ...seen, names: {}, groups: Object.fromEntries(all.map((group) => [group, []])) } } as never);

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
  expect(await data(await f.erase(person, proof, seen), deleteHistoryRoute.output)).toMatchObject({ status: "deleted", history: { kept } });
  expect(difference(after, await dump(f.db))).toEqual({});
  // The used code cannot delete anything else.
  expect((await f.erase(person, proof, seen, all, "again")).status).toBe(409);
});

test("only the chosen groups are deleted", async () => {
  const f = await fixture();
  const seen = await f.history("diego");
  const proof = await f.code("diego"), before = await dump(f.db);
  await data(await f.erase("diego", proof, seen, ["posts"]), deleteHistoryRoute.output);
  expect(difference(before, await dump(f.db))).toEqual({ market_listings: { "diego-post": "gone" } });
  expect(await f.run("SELECT count(*) AS n FROM sync_scope_state").first("n")).toBe(0);
});

test("a wrong, expired, locked or foreign code deletes nothing", async () => {
  const f = await fixture();
  const seen = await f.history("claire");
  const proof = await f.code("claire");
  const wrong = proof.code === "999999" ? "000000" : "999999";
  const foreign = await f.code("sam");
  const before = await dump(f.db);
  const untouched = async () => expect(difference(before, await dump(f.db))).toEqual({});

  expect(await data(await f.erase("claire", { ...proof, code: wrong }, seen), deleteHistoryRoute.output)).toEqual({ status: "wrong_code", triesLeft: 4 });
  // The same request sent twice counts once.
  expect(await data(await f.erase("claire", { ...proof, code: wrong }, seen), deleteHistoryRoute.output)).toEqual({ status: "wrong_code", triesLeft: 4 });
  // Neither another mailbox's code nor that mailbox itself opens this account, and the attempt stays usable by its owner.
  expect((await f.erase("claire", foreign, seen)).status).toBe(404);
  expect((await f.erase("claire", foreign, seen, all, "erase", { email: "sam@example.test" })).status).toBe(404);
  expect((await f.erase("claire", { ...foreign, code: "123456" }, seen, all, "erase", { email: "sam@example.test" })).status).toBe(404);
  expect((await f.erase("claire", proof, seen, all, "erase", { deviceId: "another" })).status).toBe(404);
  expect(await f.run("SELECT count(*) AS n FROM otp_attempts WHERE state = 'consumed'").first("n")).toBe(0);
  expect(await f.run("SELECT count(*) AS n FROM otp_events WHERE kind = 'verify_failed'").first("n")).toBe(3);
  expect((await f.request(null, deleteHistoryRoute.path, { operationId: "erase", payload: { email: "claire@example.test", deviceId: "install",
    transport: "native", ...proof, groups: seen.groups, asOf: seen.asOf } })).status).toBe(401);
  const tooMany = Array.from({ length: historyGroupLimit + 1 }, (_, index) => `post-${index}`);
  for (const change of [{ asOf: now + 1 }, { groups: {} }, { groups: { posts: [] } }, { groups: { jobs: [ids.job] } }, { groups: { posts: tooMany } }]) {
    expect((await f.erase("claire", proof, seen, all, "erase", change)).status).toBe(422);
  }
  await untouched();

  for (let attempt = 2; attempt <= 4; attempt++) {
    expect(await data(await f.erase("claire", { ...proof, code: wrong }, seen, all, `wrong-${attempt}`), deleteHistoryRoute.output))
      .toEqual({ status: "wrong_code", triesLeft: 5 - attempt });
  }
  expect((await f.erase("claire", { ...proof, code: wrong }, seen, all, "wrong-5")).status).toBe(429);
  expect((await f.erase("claire", proof, seen)).status).toBe(429);
  now += 11 * minute;
  expect((await f.erase("sam", foreign, seen)).status).toBe(200);
  await untouched();
});

test("rows newer than what the person was shown stay", async () => {
  const f = await fixture();
  const seen = await f.history("diego");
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
  const result = await data(await f.erase("diego", proof, seen), deleteHistoryRoute.output);
  expect(result.status === "deleted" && sizes(result.history))
    .toEqual({ places: 1, notices: 2, posts: 1, uploads: 1, availability: 1, live_location: 0, check_in_locations: 1 });
  expect(difference(before, await dump(f.db))).toEqual({
    notifications: { "diego-read": "gone" }, attachments: { "diego-loose": { state: "expired", delete_after: now } }, visit_live_locations: { [ids.diego]: "gone" },
    attendance_locations: { "seed-arrival": { latitude: null, longitude: null }, "seed-departure": "gone" },
  });
});

test("a failure half-way leaves everything as it was, the code included", async () => {
  const f = await fixture();
  const seen = await f.history("claire");
  const proof = await f.code("claire");
  const states = async () => ({ ...await dump(f.db), otp: (await f.run("SELECT * FROM otp_attempts").all()).results.map((row) => JSON.stringify(row)),
    receipts: (await f.run("SELECT * FROM operation_receipts").all()).results.map((row) => JSON.stringify(row)) });
  await f.db.batch([
    f.run("INSERT INTO market_cities VALUES ('99', 'ES', NULL, NULL, 'Fault', 0, 0, 1)"),
    f.run(`CREATE TRIGGER broken BEFORE UPDATE ON attachments WHEN EXISTS (SELECT 1 FROM market_cities WHERE id = '99')
      BEGIN SELECT RAISE(ABORT, 'broken'); END`),
  ]);
  const before = await states();
  await expect(f.erase("claire", proof, seen)).rejects.toThrow("broken");
  expect(await states()).toEqual(before);
  await f.run("DELETE FROM market_cities WHERE id = '99'").run();
  expect(await data(await f.erase("claire", proof, seen), deleteHistoryRoute.output)).toMatchObject({ status: "deleted" });
});

test("a place made and pinned through the app can go, and its creation sent again does not bring it back", async () => {
  const f = await fixture();
  const created = await (await f.request("sam", "/places", { operationId: "make", payload: { alias: "New", address: "New street 1" } })).json() as { data: { id: string; revision: number } };
  await f.request("sam", `/places/${created.data.id}/pin`, { operationId: "pin", expectedRevision: created.data.revision, payload: { pin: { latitude: 1, longitude: 1 } } });
  const seen = await f.history("sam");
  expect(seen.groups.places.toSorted()).toEqual([created.data.id, "sam-unused"].sort());
  await data(await f.erase("sam", await f.code("sam"), seen, ["places"]), deleteHistoryRoute.output);
  expect((await f.run("SELECT id FROM places WHERE owner_id = ? ORDER BY id", ids.sam).all()).results)
    .toEqual(["audited", "checked", "invited", "once-shared"].map((name) => ({ id: `sam-${name}` })));
  expect((await f.request("sam", "/places", { operationId: "make", payload: { alias: "New", address: "New street 1" } })).status).toBe(404);
  expect(await f.run("SELECT count(*) AS n FROM places WHERE owner_id = ?", ids.sam).first("n")).toBe(4);
});

test("an active place stays for someone who booked a session, because it opens the bookings", async () => {
  const f = await fixture();
  expect((await f.history("claire")).groups.places).toEqual(["claire-unused"]);
  await f.db.batch(seeds((await sessionsSql("example.test", secret)).sql).map((sql) => f.db.prepare(sql)));
  const seen = await f.history("claire");
  expect(seen.groups.places).toEqual([]);
  const proof = await f.code("claire"), before = await dump(f.db);
  await data(await f.erase("claire", proof, seen), deleteHistoryRoute.output);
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
  const seen = await f.history("claire");
  await data(await f.erase("claire", await f.code("claire"), seen, ["uploads"]), deleteHistoryRoute.output);
  const removed: string[] = [];
  await sweepMediaRetention({ DB: f.db, EVIDENCE: { delete: async (keys: string[]) => { removed.push(...keys); } } } as unknown as Bindings, now + 60 * minute);
  expect(removed).toEqual(["claire-loose"]);
});

test("a message that was on its way when its photo was deleted is refused, and the photo stays closed and is swept", async () => {
  const f = await fixture();
  await f.db.batch([
    f.run("UPDATE jobs SET state = 'open', closed_at = NULL WHERE id = ?", ids.job),
    f.run("INSERT INTO media_stages VALUES ('chat-stage', ?, 'chat', 'job-chat', ?, ?)", people.mateo.context, instant - minute, instant + day),
    f.run(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, state, lease_until, etag, retention_class) VALUES
      ('chat-photo', 'chat-stage', 'chat-photo', 'image/jpeg', 10, 'ready', NULL, 'etag', 'unlinked'),
      ('chat-pending', 'chat-stage', 'chat-pending', 'image/jpeg', 10, 'verifying', ?, NULL, 'unlinked')`, instant + minute),
  ]);
  const send = async (id: string, attachmentId: string) => (await data(await f.request("mateo", "/threads/job-chat/entries", { operations: [
    { operationId: id, payload: { id, sourceLanguage: "en", attachmentIds: [attachmentId] } }] }), appendThreadEntriesRoute.output)).outcomes[0];
  const seen = await f.history("mateo");
  await data(await f.erase("mateo", await f.code("mateo"), seen, ["uploads"]), deleteHistoryRoute.output);
  const erased = now;
  now = erased - 1; // The message arrived first and its command ran after the deletion.
  expect(await send("late", "chat-photo")).toMatchObject({ status: "rejected", error: { code: "CONFLICT" } });
  now = erased;
  expect((await f.run("SELECT state, lease_until, delete_after FROM attachments WHERE stage_id = 'chat-stage'").all()).results)
    .toEqual([{ state: "expired", lease_until: null, delete_after: erased }, { state: "expired", lease_until: null, delete_after: erased }]);
  expect(await f.run("SELECT (SELECT count(*) FROM entry_attachments) + (SELECT count(*) FROM chat_entries WHERE id = 'late') AS n").first("n")).toBe(0);
  const removed: string[] = [];
  await sweepMediaRetention({ DB: f.db, EVIDENCE: { delete: async (keys: string[]) => { removed.push(...keys); } } } as unknown as Bindings, now + 60 * minute);
  expect(removed.sort()).toEqual(["chat-pending", "chat-photo", "mateo-loose"]);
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

test("only the mailbox's own signed-in account can have a deletion code sent", async () => {
  const f = await fixture();
  const { attempt } = await f.code("claire"), before = await dump(f.db);
  now += minute;
  const start = async (person: Person | null, extra?: Record<string, string>, change = {}) => (await f.request(person, emailStartRoute.path,
    { ...f.device("claire"), purpose: "delete_history", ...change }, extra)).status;
  const resend = async (person: Person | null, extra?: Record<string, string>) => (await f.request(person, `/auth/email/${attempt}/resend`,
    { operationId: "again", expectedRevision: 1, payload: { ...f.device("claire"), purpose: "delete_history" } }, extra)).status;
  expect([await start(null), await resend(null), await start("sam"), await resend("sam")]).toEqual([401, 401, 404, 404]);
  // A purpose never lets a mailbox without an account in either.
  expect(await start("claire", undefined, { email: "nobody@example.test" })).toBe(404);
  const cookie = { Cookie: `${sessionCookieName}=${f.tokens.claire}`, Origin: origin };
  const shown = { ...cookie, [expectedSessionHeader]: "claire-session", [expectedContextHeader]: people.claire.context };
  expect(await start("claire", cookie, { transport: "web" })).toBe(409);
  await f.run("UPDATE sessions SET revoked_at = 1 WHERE id = 'claire-session'").run();
  expect([await start("claire"), await resend("claire"), await start("claire", shown, { transport: "web" })]).toEqual([401, 401, 401]);
  await f.run("UPDATE sessions SET revoked_at = NULL WHERE id = 'claire-session'").run();
  expect(difference(before, await dump(f.db))).toEqual({});
  expect(await f.run("SELECT count(*) AS n FROM otp_events").first("n")).toBe(3);

  expect(await resend("claire")).toBe(200);
  now += minute;
  expect(await start("claire", shown, { transport: "web" })).toBe(200);
});

test("a deletion over the usual body size is read only for a live session, and needs no extra read below it", async () => {
  const f = await fixture();
  const proof = await f.code("claire");
  const send = async (headers: Record<string, string>) => {
    let read = 0;
    const body = new ReadableStream<Uint8Array>({ pull(controller) {
      if ((read += 65_536) > 1024 * 1024) controller.close(); else controller.enqueue(new Uint8Array(65_536).fill(32));
    } }, { highWaterMark: 0 });
    const { query, batch } = f.db.calls;
    const response = await createApp().fetch(new Request(`${origin}/api/v1${deleteHistoryRoute.path}`, { method: "POST", body, headers }), f.env);
    return { status: response.status, read, reads: f.db.calls.query - query + f.db.calls.batch - batch };
  };
  const live = { Authorization: `Bearer ${f.tokens.claire}` };
  expect(await send({})).toEqual({ status: 401, read: 0, reads: 0 });
  expect(await send({ Authorization: `Bearer ${randomToken()}` })).toEqual({ status: 401, read: 5 * 65_536, reads: 1 });
  expect(await send({ Authorization: `Bearer ${randomToken()}`, "Content-Length": String(1024 * 1024) })).toEqual({ status: 401, read: 0, reads: 1 });
  expect(await send({ ...live, "Content-Length": String(1024 * 1024 + 1) })).toEqual({ status: 422, read: 0, reads: 0 });
  expect(await send(live)).toEqual({ status: 422, read: 17 * 65_536, reads: 1 });
  const seen = await f.history("claire"), { query } = f.db.calls;
  expect((await f.erase("claire", proof, seen)).status).toBe(200);
  expect(f.db.calls.query).toBe(query);
});

test("a cookie deletion needs the same origin and the session it was shown to", async () => {
  const f = await fixture();
  const seen = await f.history("claire");
  const proof = await f.code("claire");
  const body = { operationId: "erase", payload: { email: "claire@example.test", deviceId: "install", transport: "native", ...proof, groups: { posts: seen.groups.posts }, asOf: seen.asOf } };
  const cookie = { Cookie: `${sessionCookieName}=${f.tokens.claire}`, [expectedSessionHeader]: "claire-session", [expectedContextHeader]: people.claire.context };
  expect((await f.request("claire", deleteHistoryRoute.path, body, { ...cookie, Origin: "https://elsewhere.test" })).status).toBe(401);
  expect((await f.request("claire", deleteHistoryRoute.path, body, { ...cookie, Origin: origin, [expectedSessionHeader]: "sam-session" })).status).toBe(409);
  expect((await f.request("claire", deleteHistoryRoute.path, body, { ...cookie, Origin: origin })).status).toBe(200);
});

// Production D1 has refused statements that SQLite here accepts, for their size, depth or memory.
describe("on workerd", () => {
  const cases = 8;
  const free: D1Database[] = [];
  let dispose: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    const dir = await mkdtemp(join(tmpdir(), "account-history-workerd-"));
    dispose = () => rm(dir, { recursive: true, force: true });
    const configPath = join(dir, "wrangler.json");
    await Bun.write(configPath, JSON.stringify({ name: "account-history-test", compatibility_date: "2026-11-01",
      d1_databases: Array.from({ length: cases }, (_, index) => ({ binding: `DB${index}`, database_name: `test${index}`, database_id: `test${index}` })) }));
    // In memory only: the developer's own local database under .wrangler is never opened.
    const proxy = await getPlatformProxy<Record<string, D1Database>>({ configPath, persist: false, remoteBindings: false });
    dispose = async () => { await proxy.dispose(); await rm(dir, { recursive: true, force: true }); };
    free.push(...Object.values(proxy.env));
  }, 30_000);
  afterAll(async () => { await dispose?.(); });

  async function workerd() {
    const db = free.pop()!, migrations = new URL("../migrations/", import.meta.url);
    for (const file of [...new Bun.Glob("*.sql").scanSync(migrations.pathname)].sort()) await db.prepare(await Bun.file(new URL(file, migrations)).text()).run();
    return fixture({ prepare: (sql) => db.prepare(sql), batch: (statements) => db.batch(statements), calls: { prepare: 0, batch: 0, query: 0 }, close() {} });
  }
  const hours = (f: Fixture, id: string, date: string, from = 8, to = 12) => f.run(`INSERT INTO availability_intervals
    (id, membership_id, week_day_or_date, starts_at, ends_at, kind, source, recorded_by, recorded_at)
    VALUES (?, 'seed-diego-member', ?, ?, ?, 'available', 'worker', ?, 1)`, id, date, utc(date, from), utc(date, to), ids.diego);
  const utc = (date: string, hour: number) => Date.parse(`${date}T00:00:00Z`) + hour * 60 * minute;
  const shift = (f: Fixture, id: string, startsAt: number, endsAt: number) => [
    f.run("INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state) VALUES (?, ?, ?, ?, 'carpentry', 'es', 'finished')", id, ids.visit, startsAt, endsAt),
    f.run("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES (?, ?, 1, 1)", `${id}-slot`, id),
  ];
  const assigned = (f: Fixture, id: string, startsAt: number, endsAt: number) => [...shift(f, id, startsAt, endsAt),
    f.run(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
      VALUES (?, ?, 'seed-diego-member', 'ordinary', 'released', ?, 1, ?, ?)`, `${id}-work`, `${id}-slot`, ids.mateo, startsAt, endsAt)];
  async function erased(f: Fixture, person: Person, seen: Pick<AccountHistory, "asOf" | "groups">, groups?: readonly HistoryGroup[], operationId?: string) {
    const proof = await f.code(person), before = await dump(f.db);
    const result = await data(await f.erase(person, proof, seen, groups, operationId), deleteHistoryRoute.output);
    if (result.status !== "deleted") throw new Error(result.status);
    return { changed: difference(before, await dump(f.db)), left: result.history.groups };
  }

  test("hours saved for a day with any shift, offer or attendance stay, whichever hours were worked", async () => {
    const f = await workerd();
    await f.db.batch([
      hours(f, "afternoon-shift", "2026-11-27"), ...assigned(f, "afternoon", utc("2026-11-27", 13), utc("2026-11-27", 17)),
      // The 14 hours before and the 12 hours after a UTC date belong to it in some time zone; the minutes beyond do not.
      hours(f, "far-east", "2026-12-02"), ...assigned(f, "east", utc("2026-12-02", -18), utc("2026-12-02", -14) + minute),
      hours(f, "far-west", "2026-12-05"), ...assigned(f, "west", utc("2026-12-05", 36) - minute, utc("2026-12-05", 40)),
      hours(f, "between", "2026-12-08"), ...assigned(f, "day-before", utc("2026-12-08", -18), utc("2026-12-08", -14)),
      ...assigned(f, "day-after", utc("2026-12-08", 36), utc("2026-12-08", 40)),
      hours(f, "offered", "2026-12-11"), ...shift(f, "offer", utc("2026-12-11", 15), utc("2026-12-11", 16)),
      f.run(`INSERT INTO assignment_offers (id, slot_id, recipient_id, issued_by, issued_at, expires_at, state, resolved_at)
        VALUES ('offer', 'offer-slot', 'seed-diego-member', ?, 1, 10, 'declined', 2)`, ids.mateo),
      hours(f, "asked-to-cover", "2026-12-13"), ...shift(f, "cover", utc("2026-12-13", 15), utc("2026-12-13", 16)),
      f.run(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at, dropped_at, dropout_reported_by, dropout_source)
        VALUES ('gone', 'cover-slot', 'seed-nadia-member', 'ordinary', 'dropped', ?1, 1, ?2, ?3, 2, ?1, 'phone_report')`, ids.mateo, utc("2026-12-13", 15), utc("2026-12-13", 16)),
      f.run("INSERT INTO cover_gaps (id, slot_id, prior_assignment_id, safe_cutoff, state, closed_at) VALUES ('gap', 'cover-slot', 'gone', 3, 'closed', 3)"),
      f.run("INSERT INTO cover_dispatches VALUES ('gap', 1, ?, 1, 300001, 'closed', 2)", ids.mateo),
      f.run("INSERT INTO cover_offers (id, gap_id, dispatch_no, recipient_id, expires_at, state, responded_at) VALUES ('asked', 'gap', 1, 'seed-diego-member', 3, 'declined', 2)"),
      hours(f, "checked-out-late", "2026-12-16"),
      f.run(`INSERT INTO attendance_events (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at, review_state, reason_code)
        VALUES ('late', 'seed-assignment-diego', ?1, 'departure', 'self', ?2, ?2, ?2, 'needs_review', 'out_of_window')`, ids.diego, utc("2026-12-16", 14)),
    ]);
    const seen = await f.history("diego");
    expect(seen.groups.availability).toEqual(["free", "between"]);
    // Naming the kept hours does not delete them either.
    const named = ["afternoon-shift", "far-east", "far-west", "offered", "asked-to-cover", "checked-out-late", "today", "office", "weekly"];
    const { changed } = await erased(f, "diego", { ...seen, groups: { ...seen.groups, availability: [...seen.groups.availability, ...named] } }, ["availability"]);
    expect(changed).toEqual({ availability_intervals: { free: "gone", between: "gone" } });
  }, 30_000);

  test("hours saved for a day with a hosted session stay, and a date never loses only part of its hours", async () => {
    const f = await workerd();
    await f.db.batch(seeds((await sessionsSql("example.test", secret)).sql).map((sql) => f.db.prepare(sql)));
    await f.db.batch([
      f.run("INSERT INTO memberships (id, business_id, account_id, state) VALUES ('studio-diego', 'seed-mar-pilates', ?, 'active')", ids.diego),
      f.run(`INSERT INTO session_slots (id, listing_id, listing_version_id, business_id, starts_at, ends_at, capacity, hosts_required, state, updated_at)
        VALUES ('class', 'seed-mat-pilates', 'seed-mat-pilates-v1', 'seed-mar-pilates', ?, ?, 1, 1, 'draft', 1)`, utc("2026-11-25", 17), utc("2026-11-25", 18)),
      f.run(`INSERT INTO session_host_assignments (id, slot_id, business_id, membership_id, position, role_label, language, state, changed_at, changed_by_id, confirmed_at)
        VALUES ('host', 'class', 'seed-mar-pilates', 'studio-diego', 1, 'Instructor', 'en', 'confirmed', 1, 'seed-session-marina', 1)`),
      hours(f, "morning", "2026-12-08"), hours(f, "evening", "2026-12-08", 14, 18),
    ]);
    const seen = await f.history("diego");
    expect(seen.groups.availability).toEqual(["morning", "evening"]);
    const part = await erased(f, "diego", { ...seen, groups: { ...seen.groups, availability: ["free", "morning"] } }, ["availability"]);
    expect(part.changed).toEqual({});
    now += minute;
    expect((await erased(f, "diego", seen, ["availability"], "whole")).changed).toEqual({ availability_intervals: { morning: "gone", evening: "gone" } });
  }, 30_000);

  test("a place that qualifies only after the preview stays, and so does anything of another person", async () => {
    const f = await workerd();
    await f.run(`INSERT INTO open_requests (id, reference, place_id, requester_id, request_operation_id, trade, original_text, original_language, arrival_arrangement, submitted_at)
      VALUES ('asked', 'BB-9999', 'claire-unused', ?, 'asked', 'carpentry', 'Door', 'en', 'requester', 1)`, ids.claire).run();
    const seen = await f.history("claire");
    expect(seen.groups.places).toEqual([]);
    await f.run("DELETE FROM open_requests WHERE id = 'asked'").run();
    expect((await f.history("claire")).groups.places).toEqual(["claire-unused"]);
    const { changed } = await erased(f, "claire", { ...seen, groups: { ...seen.groups,
      places: ["sam-unused", "claire-invited"], notices: ["sam-read"], posts: ["sam-post", "team-post"], uploads: ["sam-loose"],
      availability: ["free"], check_in_locations: ["seed-departure"] } });
    expect(changed).toEqual({ visit_live_locations: { [ids.claire]: "gone" } });
  }, 30_000);

  test("a chat notice whose message was read after the preview stays", async () => {
    const f = await workerd();
    const seen = await f.history("mateo");
    expect(seen.groups.notices).toEqual(["mateo-read"]);
    await f.run("INSERT INTO thread_reads VALUES ('job-chat', ?, 2)", people.mateo.context).run();
    const { changed, left } = await erased(f, "mateo", seen, ["notices"]);
    expect(changed).toEqual({ notifications: { "mateo-read": "gone" } });
    expect(left.notices).toEqual(["unread-message"]);
  }, 30_000);

  test("a full group goes in rounds, each limited to what was shown", async () => {
    const f = await workerd();
    await f.run(`WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i + 1 FROM n WHERE i <= ?1)
      INSERT INTO notifications (id, context_id, event_key, kind, created_at, read_at)
      SELECT 'many-1234567-1234-1234-1234-' || i, ?2, 'many-' || i, 'crew_departed', 1, 1 FROM n`, historyGroupLimit, people.sam.context).run();
    const seen = await f.history("sam");
    expect(seen.groups.notices).toHaveLength(historyGroupLimit);
    expect((await erased(f, "sam", seen)).left.notices).toHaveLength(2);
    expect(await f.run("SELECT count(*) AS n FROM notifications WHERE context_id = ?", people.sam.context).first("n")).toBe(3);
  }, 30_000);

  test("a request close to the size limit deletes what it names, and naming a row twice changes nothing", async () => {
    const f = await workerd();
    const seen = await f.history("claire");
    const groups = Object.fromEntries(all.map((group) => {
      const twice = [...seen.groups[group], ...seen.groups[group]];
      return [group, [...twice, ...Array.from({ length: historyGroupLimit - twice.length }, (_, index) => `${group}-${index}-`.padEnd(71, "x"))]];
    })) as AccountHistory["groups"];
    const size = JSON.stringify(groups).length;
    expect(size).toBeGreaterThan(1_030_000);
    expect(size).toBeLessThan(1024 * 1024 - 1_000);
    const { changed, left } = await erased(f, "claire", { ...seen, groups });
    expect(changed).toEqual({ ...ownRows("claire"), notifications: { "claire-read": "gone", "read-message": "gone" } });
    expect(sizes({ groups: left })).toEqual(Object.fromEntries(all.map((group) => [group, 0])));
  }, 30_000);

  const verify = (f: Fixture, person: Person, { attempt, code }: { attempt: string; code: string }) =>
    f.request(null, emailVerifyRoute.path.replace(":attempt", attempt), { operationId: "enter", payload: { ...f.device(person), code } });

  test("a code works only for what it was asked for, and its email says which", async () => {
    const f = await workerd();
    const seen = await f.history("claire");
    const status = async (attempt: string, query = "") => (await f.request(null, `/auth/email/${attempt}/status${query}`)).status;
    const resend = async (attempt: string, purpose?: EmailPurpose) => (await f.request(purpose ? "claire" : null, `/auth/email/${attempt}/resend`,
      { operationId: "again", expectedRevision: 1, payload: { ...f.device("claire"), purpose } })).status;
    const before = await dump(f.db), sessions = before.sessions!.length;

    const deletion = await f.mailed("claire", "delete_history", "fr-FR,en;q=0.5");
    expect(deletion.mail.subject).toBe("Code pour supprimer votre historique Plan Nearby");
    expect(deletion.mail.text).toContain("supprime définitivement");
    now += minute;
    expect((await verify(f, "claire", deletion.proof)).status).toBe(404);
    expect([await status(deletion.proof.attempt), await resend(deletion.proof.attempt)]).toEqual([404, 404]);
    expect(await f.run("SELECT count(*) AS n FROM sessions").first("n")).toBe(sessions);
    expect([await status(deletion.proof.attempt, "?purpose=delete_history"), await resend(deletion.proof.attempt, "delete_history")]).toEqual([200, 200]);
    expect(await status(deletion.proof.attempt, "?purpose=else")).toBe(404);
    now += minute;

    const signIn = await f.mailed("claire");
    expect(signIn.mail.subject).toBe("Plan Nearby code");
    now += minute;
    expect((await f.erase("claire", signIn.proof, seen)).status).toBe(404);
    expect([await status(signIn.proof.attempt, "?purpose=delete_history"), await resend(signIn.proof.attempt, "delete_history")]).toEqual([404, 404]);
    const { effect_outbox: _sent, ...untouched } = difference(before, await dump(f.db));
    expect(untouched).toEqual({});
    expect(await data(await verify(f, "claire", signIn.proof), emailVerifyRoute.output)).toMatchObject({ status: "verified" });
  }, 30_000);

  test("a sign-in code sent before codes had a purpose still signs in", async () => {
    const f = await workerd();
    const key = (await loadOtpKey(secret))!, attempt = randomToken(), { email, deviceId, transport } = f.device("sam");
    const id = await mac(key, "otp-attempt", attempt), emailKey = await mac(key, "otp-email", email);
    await f.run("INSERT INTO otp_attempts (id, email_key, device_key, issued_at, expires_at, code_mac, state) VALUES (?, ?, ?, ?, ?, ?, 'pending')",
      id, emailKey, await mac(key, "otp-device", deviceId), now, now + 10 * minute, await mac(key, "otp-code", id, emailKey, transport, "123456")).run();
    expect((await f.erase("sam", { attempt, code: "123456" }, await f.history("sam"))).status).toBe(404);
    expect(await data(await verify(f, "sam", { attempt, code: "123456" }), emailVerifyRoute.output)).toMatchObject({ status: "verified", session: { account: { id: ids.sam } } });
  }, 30_000);
});
