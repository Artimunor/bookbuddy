import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";

let db: TestD1;
const run = (sql: string, ...params: unknown[]) => db.prepare(sql).bind(...params);
const save = (event: string, account: string, values = "0.5, -0.5, 12.5, 100, 7, NULL") =>
  run(`INSERT INTO attendance_locations VALUES (?, ?, ${values})`, event, account).run();
const saved = (event: string) => run("SELECT latitude, longitude, distance_meters, shared_at FROM attendance_locations WHERE event_id = ?", event).first();
let eventsBefore: unknown;

beforeAll(async () => {
  db = await createTestD1(undefined, { before: "0023" });
  await db.batch([
    ...["owner", "boss", "worker"].map((id) => run("INSERT INTO accounts (id, email_normalized, verified_at, state) VALUES (?, ?, 1, 'active')", id, `${id}@example.test`)),
    run("INSERT INTO operating_areas VALUES ('area', 'Area', 'Europe/Madrid', '[0]')"),
    run(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
      VALUES ('business', 'Business', 'Business', 'boss@example.test', 'area', 'approved')`),
    ...["boss", "worker"].flatMap((id) => [
      run("INSERT INTO memberships VALUES (?, 'business', ?, 'active')", `${id}-member`, id),
      run(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
        VALUES (?, ?, 'business', ?, ?, 1)`, `${id}-role`, `${id}-member`, id, id === "boss" ? "foreman" : "worker"),
    ]),
    run("INSERT INTO places (id, owner_id, alias, normalized_address, state) VALUES ('place', 'owner', 'Home', 'Street 1', 'pending_location')"),
    run("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'owner', 1, 1)"),
    run("UPDATE places SET state = 'active', named_approver_id = 'owner', pin = '{\"latitude\":0,\"longitude\":0}'"),
    run(`INSERT INTO jobs (id, reference, business_id, place_id, requester_id, accountable_foreman_membership_id, trade, origin, state)
      VALUES ('job', 'BB-1', 'business', 'place', 'owner', 'boss-member', 'joinery', 'plannearby', 'open')`),
    run("INSERT INTO visits (id, job_id, kind, state) VALUES ('visit', 'job', 'work', 'booked')"),
    run(`INSERT INTO visit_windows (id, visit_id, starts_at, ends_at, expires_at, provider_authorized, proposed_at, proposed_by, confirmed_at, confirmed_by, state)
      VALUES ('window', 'visit', 100, 200, 90, 1, 10, 'boss', 20, 'owner', 'confirmed')`),
    run("INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state) VALUES ('shift', 'visit', 100, 200, 'joinery', 'es', 'planned')"),
    run("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('slot', 'shift', 1, 0)"),
    run(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
      VALUES ('assignment', 'slot', 'worker-member', 'ordinary', 'confirmed', 'boss', 20, 100, 200)`),
    ...[["private", "worker", "self"], ["shared", "worker", "self"], ["unset", "worker", "self"], ["assisted", "boss", "assisted"]].map(([id, actor, source]) =>
      run(`INSERT INTO attendance_events (id, assignment_id, actor_id, kind, source, actual_at, captured_at, received_at, review_state, reason_code)
        VALUES (?, 'assignment', ?, 'arrival', ?, 100, 100, 100, 'needs_review', 'disputed')`, id, actor, source)),
  ]);
  eventsBefore = (await run("SELECT * FROM attendance_events").all()).results;
  db.applyHeldMigrations();
  await save("private", "worker");
  await save("shared", "worker");
  await run("UPDATE attendance_locations SET shared_at = 300 WHERE event_id = 'shared'").run();
});
afterAll(() => db.close());

test("0023 leaves recorded attendance as it was and gives nobody a location", async () => {
  expect((await run("SELECT * FROM attendance_events").all()).results).toEqual(eventsBefore as unknown[]);
  expect(await saved("unset")).toBeNull();
  expect((await run("PRAGMA foreign_key_check").all()).results).toEqual([]);
});

test("a location starts private, once, on the worker's own event", async () => {
  for (const [event, account, values] of [
    ["assisted", "boss"], ["unset", "boss"], ["missing", "worker"], ["private", "worker"],
    ["unset", "worker", "0.5, -0.5, 12.5, 100, 7, 300"], ["unset", "worker", "NULL, NULL, 12.5, 100, 7, NULL"],
  ] as const) await expect(save(event, account, values)).rejects.toThrow("starts private");
  await expect(run(`INSERT OR REPLACE INTO attendance_locations VALUES ('shared', 'worker', 1, 1, 1, 1, 1, NULL)`).run()).rejects.toThrow("starts private");
  for (const values of ["91, 0, 1, 1, 1, NULL", "0, 181, 1, 1, 1, NULL", "0, NULL, 1, 1, 1, NULL", "0, 0, 100.1, 1, 1, NULL", "0, 0, 1, 1.5, 1, NULL", "0, 0, 1, 1, -1, NULL"]) {
    await expect(save("unset", "worker", values)).rejects.toThrow("CHECK");
  }
});

test("a shared location can lose its point but never its distance; a private one can go entirely", async () => {
  for (const change of ["distance_meters = 1", "accuracy_meters = 1", "fixed_at = 1", "latitude = 1", "account_id = 'boss'", "shared_at = NULL", "shared_at = 301"]) {
    await expect(run(`UPDATE attendance_locations SET ${change} WHERE event_id = 'shared'`).run()).rejects.toThrow("only be shared once");
  }
  await expect(run("UPDATE attendance_locations SET latitude = NULL, longitude = NULL WHERE event_id = 'private'").run()).rejects.toThrow("only be shared once");
  await expect(run("DELETE FROM attendance_locations WHERE event_id = 'shared'").run()).rejects.toThrow("keeps its distance");
  await run("UPDATE attendance_locations SET latitude = NULL, longitude = NULL WHERE event_id = 'shared'").run();
  await expect(run("DELETE FROM attendance_locations WHERE event_id = 'shared'").run()).rejects.toThrow("keeps its distance");
  expect(await saved("shared")).toEqual({ latitude: null, longitude: null, distance_meters: 7, shared_at: 300 });
  await run("DELETE FROM attendance_locations WHERE event_id = 'private'").run();
  expect(await saved("private")).toBeNull();
});
