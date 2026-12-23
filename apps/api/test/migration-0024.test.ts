import { afterAll, beforeAll, expect, test } from "bun:test";
import { castSql, ids } from "../seed/cast";
import { constructionSql } from "../seed/construction";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";

let db: TestD1;
const run = (sql: string, ...params: unknown[]) => db.prepare(sql).bind(...params);
const guarded = ["attendance_events", "attendance_correction_requests", "visit_activity_events", "customer_updates", "chat_messages", "chat_entries"];
const rows = async () => Object.fromEntries(await Promise.all([...guarded, "attachments"].map(async (table) => [table, (await run(`SELECT * FROM ${table}`).all()).results] as const)));
let before: Awaited<ReturnType<typeof rows>>;

beforeAll(async () => {
  db = await createTestD1(undefined, { before: "0024" });
  const { sql } = await castSql("example.test", "migration-fixture secret not for deployment");
  await db.batch(`${sql}\n${constructionSql("checked-out")}`.split(/;\n?$/m).map((statement) => statement.trim()).filter(Boolean).map((statement) => db.prepare(statement)));
  await db.batch([
    run(`INSERT INTO attendance_correction_requests (id, assignment_id, attendance_event_id, requester_id, reason_code, requested_at, state)
      VALUES ('dispute', 'seed-assignment-diego', 'seed-arrival', ?, 'disputed', 1, 'requested')`, ids.diego),
    run("INSERT INTO chat_threads (id, job_id, audience, write_state) VALUES ('chat', ?, 'job', 'open')", ids.job),
    run("INSERT INTO chat_members (thread_id, context_id, can_send, visible_from) VALUES ('chat', 'seed-claire-customer-context', 1, 1)"),
    run("INSERT INTO chat_messages VALUES ('message', 'chat', 'seed-claire-customer-context')"),
    run("INSERT INTO chat_entries (id, root_id, thread_id, revision, position, original_text, received_at) VALUES ('entry', 'message', 'chat', 1, 1, 'Text', 1)"),
    run("INSERT INTO media_stages VALUES ('stage', 'seed-claire-customer-context', 'request', 'draft', 1, 2)"),
    run(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, state, etag, retention_class)
      VALUES ('file', 'stage', 'file', 'image/jpeg', 1, 'ready', 'etag', 'unlinked')`),
  ]);
  before = await rows();
  db.applyHeldMigrations();
});
afterAll(() => db.close());

test("0024 changes no recorded row and gives older uploads no time of their own", async () => {
  const { attachments, ...records } = before;
  expect(await rows()).toEqual({ ...records, attachments: attachments!.map((row) => ({ ...row, created_at: null })) });
  expect((await run("PRAGMA foreign_key_check").all()).results).toEqual([]);
});

test.each(guarded)("a direct delete on %s aborts", async (table) => {
  const [first] = before[table] as { id: string }[];
  await expect(run(`DELETE FROM ${table} WHERE id = ?`, first!.id).run()).rejects.toThrow(/ (are|is) kept/);
  await expect(run(`DELETE FROM ${table}`).run()).rejects.toThrow(/ (are|is) kept/);
  expect((await run(`SELECT * FROM ${table}`).all()).results).toEqual(before[table]!);
});

test("a hiding time belongs to an existing context and is a whole number", async () => {
  await expect(run("INSERT INTO history_visibility VALUES ('nobody', 1)").run()).rejects.toThrow("FOREIGN KEY");
  await expect(run("INSERT INTO history_visibility VALUES ('seed-claire-customer-context', 1.5)").run()).rejects.toThrow("history_visibility_hidden_before");
  await run("INSERT INTO history_visibility VALUES ('seed-claire-customer-context', 1)").run();
});
