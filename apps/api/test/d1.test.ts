import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { createApp } from "../src/app";
import { API_BASE_PATH } from "../src/config";
import { commitCommand, prepareCommand } from "../src/db/commit";
import { openRequestScope } from "../src/db/scope";
import { createTestD1 } from "./d1";

const fixtures = new URL("./fixtures/", import.meta.url);
const entries = sqliteTable("fixture_entries", {
  id: integer().primaryKey(),
  label: text().notNull(),
});

test("applies ordered fixtures and counts one bound command batch through Hono", async () => {
  const DB = await createTestD1(fixtures);
  try {
    const app = createApp();
    app.post(`${API_BASE_PATH}/fixture`, async (c) => {
      const ctx = openRequestScope(c.env.DB, c.var.requestId);
      const label = await c.req.text();
      const command = prepareCommand(ctx, {
        statements: [
          { sql: "INSERT INTO fixture_entries(parent_id, label) VALUES (?, ?) RETURNING id", params: ["parent", label] },
          { sql: "SELECT label FROM fixture_entries ORDER BY id" },
        ],
        decode: (results) => ({ changes: results[0]?.meta.changes, rows: results[1]?.results }),
      });
      return c.json(await commitCommand(ctx, command));
    });
    app.get(`${API_BASE_PATH}/fixture`, async (c) => {
      const { db } = openRequestScope(c.env.DB, c.var.requestId);
      return c.json(await db.select().from(entries).orderBy(entries.id));
    });

    const label = "value with 'quotes'";
    const command = await app.request(`${API_BASE_PATH}/fixture`, { method: "POST", body: label }, { DB });
    expect(command.status).toBe(200);
    expect(await command.json()).toEqual({ changes: 1, rows: [{ label: "seed" }, { label }] });
    expect(DB.calls).toEqual({ prepare: 2, batch: 1, query: 0 });

    const read = await app.request(`${API_BASE_PATH}/fixture`, {}, { DB });
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual([{ id: 1, label: "seed" }, { id: 2, label }]);
    expect(DB.calls).toEqual({ prepare: 3, batch: 1, query: 1 });
  } finally {
    DB.close();
  }
});

test("rolls back the entire counted batch on a foreign key violation", async () => {
  const DB = await createTestD1(fixtures);
  try {
    const insert = DB.prepare("INSERT INTO fixture_entries(parent_id, label) VALUES (?, ?)");
    await expect(DB.batch([insert.bind("parent", "valid"), insert.bind("other", "invalid")]))
      .rejects.toThrow(/foreign key/i);
    expect(await DB.prepare("SELECT label FROM fixture_entries").first<string>("label")).toBe("seed");
    expect(await DB.prepare("SELECT id, label FROM fixture_entries").raw({ columnNames: true }))
      .toEqual([["id", "label"], [1, "seed"]]);
    expect(DB.calls).toEqual({ prepare: 3, batch: 1, query: 2 });
  } finally {
    DB.close();
  }
});

test("the forward transport migration fences old open attempts and old writers during deployment", async () => {
  const sqlite = new Database(":memory:", { strict: true });
  const migrations = new URL("../migrations/", import.meta.url);
  try {
    sqlite.run("PRAGMA foreign_keys = ON");
    for (const file of ["0001_identity.sql", "0002_access.sql", "0003_transport.sql"]) {
      sqlite.run(await Bun.file(new URL(file, migrations)).text());
    }
    sqlite.run(`INSERT INTO effect_outbox VALUES ('before','otp_email','before','sealed',10,'claimed',100),
      ('overlap','notification_push','overlap','notice',10,'pending',100)`);
    const legacy = `INSERT INTO effect_claims (effect_id, attempt, claim_id, fence, claimed_at, lease_until)
      VALUES (?, 1, 'old-consumer', 1, 10, 50)`;
    sqlite.run(legacy, ["before"]);
    const forward = await Bun.file(new URL("0013_effect_claim_start.sql", migrations)).text();
    sqlite.transaction(() => sqlite.run(forward))();
    sqlite.run(legacy, ["overlap"]); // Legacy code can still claim after migration, before deploy.
    expect(sqlite.query(`SELECT effect_id, started_at, push_through, accepted_at, result_code
      FROM effect_claims ORDER BY effect_id`).all()).toEqual([
      { effect_id: "before", started_at: 10, push_through: null, accepted_at: null, result_code: null },
      { effect_id: "overlap", started_at: 0, push_through: null, accepted_at: null, result_code: null },
    ]);
    expect(sqlite.query("SELECT push_cursor FROM effect_outbox WHERE id = 'overlap'").get()).toEqual({ push_cursor: null });
  } finally { sqlite.close(); }
});

test("returns private, request-correlated error envelopes without leaking errors", async () => {
  const app = createApp();
  app.get(`${API_BASE_PATH}/throws`, () => { throw new Error("private details"); });

  for (const [path, status, code] of [
    ["missing", 404, "NOT_FOUND"],
    ["throws", 500, "INTERNAL_ERROR"],
  ] as const) {
    const response = await app.request(`${API_BASE_PATH}/${path}`, { headers: { "X-Request-Id": "untrusted" } });
    const requestId = response.headers.get("X-Request-Id");
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.status).toBe(status);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ ok: false, error: { code }, meta: { requestId } });
  }
});
