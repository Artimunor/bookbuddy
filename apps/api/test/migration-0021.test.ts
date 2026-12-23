import { afterAll, beforeAll, expect, test } from "bun:test";
import { sweepMediaRetention } from "../src/modules/media/retention";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";

const now = 1_700_000_000_000;
const day = 86_400_000;
let db: TestD1;
const deleted: string[] = [];
const bucket = { delete: async (keys: string[]) => { deleted.push(...keys); } };
const photo = (id: string, state = "ready", extra = "") => db.prepare(`INSERT INTO attachments
  (id, stage_id, object_key, mime, bytes, state, etag, retention_class${extra ? ", delete_after" : ""})
  VALUES (?, 'stage', ?, 'image/jpeg', 100, ?, 'etag', 'ordinary'${extra ? ", ?" : ""})`).bind(id, `key/${id}`, state, ...extra ? [Number(extra)] : []);
const dates = async () => Object.fromEntries((await db.prepare("SELECT id, delete_after, state FROM attachments ORDER BY id").all<
  { id: string; delete_after: number | null; state: string }>()).results.map((row) => [row.id, [row.delete_after, row.state]]));

// Built on the schema before 0021, so the close trigger of 0011 schedules the dates exactly as it did in production.
beforeAll(async () => {
  db = await createTestD1(undefined, { before: "0021" });
  await db.batch([
    db.prepare("INSERT INTO accounts (id, email_normalized, verified_at, state) VALUES ('owner', 'owner@example.test', 1, 'active')"),
    db.prepare("INSERT INTO account_contexts (id, account_id, role) VALUES ('owner-context', 'owner', 'customer')"),
    db.prepare("INSERT INTO operating_areas VALUES ('area', 'Fixture', 'Europe/Lisbon', '[0]')"),
    db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
      VALUES ('provider', 'Provider LLC', 'Provider', 'work@example.test', 'area', 'approved')`),
    db.prepare("INSERT INTO places (id, owner_id, alias, normalized_address, state) VALUES ('place', 'owner', 'Home', 'Address', 'pending_location')"),
    db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'owner', 1, 1)"),
    db.prepare(`UPDATE places SET state = 'active', named_approver_id = 'owner', pin = '{"latitude":0,"longitude":0}' WHERE id = 'place'`),
    db.prepare(`INSERT INTO jobs (id, reference, business_id, place_id, requester_id, origin, state) VALUES
      ('job', 'BB-1', 'provider', 'place', 'owner', 'plannearby', 'open'), ('later', 'BB-2', 'provider', 'place', 'owner', 'plannearby', 'open')`),
    db.prepare(`INSERT INTO requests (job_id, original_text, arrival_arrangement, submitted_at)
      VALUES ('job', 'Work', 'requester', 1), ('later', 'More work', 'requester', 1)`),
    db.prepare("INSERT INTO visits (id, job_id, kind, state) VALUES ('visit', 'job', 'work', 'booked')"),
    db.prepare(`INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state)
      VALUES ('shift', 'visit', 10, 20, 'work', 'en', 'active')`),
    db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('slot', 'shift', 1, 1)"),
    db.prepare("INSERT INTO media_stages VALUES ('stage', 'owner-context', 'request', 'place', 10, ?)").bind(now - day),
    photo("request"), photo("progress"), photo("never-attached"), photo("released", "ready", String(now + day)),
    photo("already-gone", "expired", String(now - day)), photo("late"),
    db.prepare("INSERT INTO request_attachments VALUES ('job', 'request'), ('job', 'already-gone')"),
    db.prepare(`INSERT INTO memberships (id, business_id, account_id, state) VALUES ('worker', 'provider', 'owner', 'active')`),
    db.prepare(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
      VALUES ('assignment', 'slot', 'worker', 'ordinary', 'confirmed', 'owner', 3, 10, 20)`),
    db.prepare(`INSERT INTO visit_activity_events (id, visit_id, assignment_id, actor_id, kind, at, captured_at)
      VALUES ('take', 'visit', 'assignment', 'owner', 'progress_photo', 11, 11)`),
    db.prepare("INSERT INTO shift_evidence VALUES ('shift', 'progress', 'take')"),
    db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'job'").bind(now),
  ]);
});
afterAll(() => db.close());

test("before 0021 closing a job schedules 90 and 180 day deletions", async () => {
  expect(await dates()).toMatchObject({ request: [now + 180 * day, "ready"], progress: [now + 90 * day, "ready"],
    "never-attached": [null, "ready"], released: [now + day, "ready"], "already-gone": [now - day, "expired"] });
  db.applyHeldMigrations();
  expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
});

test("0021 cancels the scheduled dates of linked media and touches nothing else", async () => {
  expect(await dates()).toMatchObject({ request: [null, "ready"], progress: [null, "ready"],
    "never-attached": [null, "ready"], released: [now + day, "ready"], "already-gone": [now - day, "expired"] });
});

test("closing a job after 0021 schedules nothing", async () => {
  await db.batch([
    db.prepare("INSERT INTO request_attachments VALUES ('later', 'late')"),
    db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'later'").bind(now + 5 * day),
    db.prepare("UPDATE jobs SET state = 'open', closed_at = NULL WHERE id = 'job'"),
    db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'job'").bind(now + 6 * day),
  ]);
  expect(await dates()).toMatchObject({ request: [null, "ready"], progress: [null, "ready"], late: [null, "ready"] });
});

test("a sweep years later removes only uploads linked to nothing and finishes the retry of an expired one", async () => {
  await db.prepare("UPDATE attachments SET delete_after = ? WHERE id IN ('request', 'late')").bind(now).run();
  await sweepMediaRetention({ DB: db, EVIDENCE: bucket as unknown as R2Bucket }, now + 10 * 365 * day);
  expect(deleted.sort()).toEqual(["key/already-gone", "key/never-attached", "key/released"]);
  expect(await dates()).toMatchObject({ request: [now, "ready"], progress: [null, "ready"], late: [now, "ready"],
    "never-attached": [null, "expired"], released: [null, "expired"] });
});
