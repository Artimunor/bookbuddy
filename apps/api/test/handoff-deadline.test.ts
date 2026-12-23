import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPlatformProxy } from "wrangler";
import { accessClock } from "../src/modules/access/policy";
import type { SessionAccess } from "../src/modules/auth/session";
import { handoffDeadlineSql, handoffPreviewDeadlinesSql, withHandoffClock } from "../src/modules/jobs/handoff-policy";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";

const migrations = new URL("../migrations/", import.meta.url);
const offsets = "(SELECT value FROM handoff_offsets)";
let unit: TestD1, workerd: D1Database, dir: string;
let dispose: (() => Promise<void>) | undefined;

async function seed(db: D1Database) {
  await db.batch([
    db.prepare("INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES ('area', 'Fixture', 'Europe/Madrid', '[0]')"),
    ...[1, 2, 3, 4, 5].map((day) => db.prepare(`INSERT INTO staffed_calendar (id, area_id, weekday, opens_minute, closes_minute)
      VALUES (?, 'area', ?, 480, 1080)`).bind(`weekday-${day}`, day)),
    db.prepare("INSERT INTO staffed_calendar (id, area_id, local_date) VALUES ('holiday', 'area', '2026-10-12')"),
    db.prepare(`INSERT INTO staffed_calendar (id, area_id, local_date, opens_minute, closes_minute)
      VALUES ('spring-change', 'area', '2027-03-28', 60, 300)`),
  ]);
}

beforeAll(async () => {
  unit = await createTestD1(migrations, { before: "0003" });
  dir = await mkdtemp(join(tmpdir(), "handoff-workerd-"));
  const configPath = join(dir, "wrangler.json");
  await Bun.write(configPath, JSON.stringify({ name: "handoff-deadline-test", compatibility_date: "2026-11-01",
    d1_databases: [{ binding: "DB", database_name: "test", database_id: "test" }] }));
  // In memory only: the developer's own local database under .wrangler is never opened.
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath, persist: false, remoteBindings: false });
  dispose = proxy.dispose;
  workerd = proxy.env.DB;
  for (const file of ["0001_identity.sql", "0002_access.sql"]) {
    await workerd.prepare(await Bun.file(new URL(file, migrations)).text()).run();
  }
  await Promise.all([seed(unit), seed(workerd)]);
}, 30_000);

afterAll(async () => {
  unit?.close();
  await dispose?.();
  if (dir) await rm(dir, { recursive: true, force: true });
});

const area: SessionAccess = { sql: "WITH calendar_area AS (SELECT id, site_zone FROM operating_areas)", params: [] };
const integerClock = (now: number): SessionAccess =>
  ({ sql: `${area.sql}, clock AS (SELECT CAST(? AS INTEGER) AS at)`, params: [now] });

async function deadlines(db: D1Database, clock: SessionAccess, now: number) {
  const { sql, params } = withHandoffClock(clock, now);
  const first = (select: string) => db.prepare(`${sql}, ${select}`).bind(...params).first<Record<string, number>>();
  const [urgent, standard, preview] = await Promise.all([
    first(`${handoffDeadlineSql("urgent", offsets)} SELECT expires_at FROM deadline`),
    first(`${handoffDeadlineSql("standard", offsets)} SELECT expires_at FROM deadline`),
    first(`${handoffPreviewDeadlinesSql(offsets)} SELECT urgent, standard FROM deadlines`),
  ]);
  const iso = (at: number | undefined) => at === undefined ? null : new Date(at).toISOString();
  return { urgent: iso(urgent?.expires_at), standard: iso(standard?.expires_at),
    preview: { urgent: iso(preview?.urgent), standard: iso(preview?.standard) } };
}

// Madrid, Monday to Friday 08:00-18:00; UTC+2 until 25 October 2026 and again from 28 March 2027, UTC+1 between.
test.each([
  ["inside opening hours", "2026-10-27T08:50:00.000Z", "2026-10-27T09:20:00.000Z", "2026-10-27T10:50:00.000Z"],
  ["before opening on the same local day", "2026-10-19T22:05:00.000Z", "2026-10-20T06:30:00.000Z", "2026-10-20T08:00:00.000Z"],
  ["across closing time", "2026-10-21T15:50:00.000Z", "2026-10-22T06:20:00.000Z", "2026-10-22T07:50:00.000Z"],
  ["across a weekend", "2026-10-16T15:50:00.000Z", "2026-10-19T06:20:00.000Z", "2026-10-19T07:50:00.000Z"],
  ["across a weekend and a closed Monday", "2026-10-09T15:50:00.000Z", "2026-10-13T06:20:00.000Z", "2026-10-13T07:50:00.000Z"],
  ["across the weekend clocks go back", "2026-10-23T15:50:00.000Z", "2026-10-26T07:20:00.000Z", "2026-10-26T08:50:00.000Z"],
  ["through the hour clocks go forward", "2027-03-28T00:50:00.000Z", "2027-03-28T01:20:00.000Z", "2027-03-28T02:50:00.000Z"],
])("a handoff offered %s expires after its staffed minutes in both databases", async (_, offered, urgent, standard) => {
  const now = Date.parse(offered);
  const expected = { urgent, standard, preview: { urgent, standard } };
  expect(await deadlines(unit, accessClock(area, now), now)).toEqual(expected);
  expect(await deadlines(workerd, accessClock(area, now), now)).toEqual(expected);
  expect(await deadlines(unit, integerClock(now), now)).toEqual(expected);
});

test("the unit-test database binds values as workerd does", async () => {
  const read = (db: D1Database) => db.prepare(`SELECT typeof(?1) AS type, ?1 / 2 AS half, ?1 || '?' AS text, typeof(?2) AS flag,
    typeof(?) AS string, typeof(?) AS missing, json_array(?1) AS list /* ? */`).bind(5, true, "5", null).first();
  const row = await read(workerd);
  expect(row).toEqual({ type: "real", half: 2.5, text: "5.0?", flag: "real", string: "text", missing: "null", list: "[5.0]" });
  expect(await read(unit)).toEqual(row);
});
