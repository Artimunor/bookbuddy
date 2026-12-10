import { expect, test } from "bun:test";
import { createTestD1 } from "./d1";

const cases = [
  { id: "off-private", zone: "America/New_York", twoClock: 0, share: 0, revision: 0 },
  { id: "off-shared", zone: "Asia/Tokyo", twoClock: 0, share: 1, revision: 2 },
  { id: "on-private", zone: "Europe/London", twoClock: 1, share: 0, revision: 5 },
  { id: "on-shared", zone: "Europe/Berlin", twoClock: 1, share: 1, revision: 9 },
] as const;

test("0017 drops share_display_zone, resets non-consenting rows, clears off zones, bumps revision, and preserves constraints", async () => {
  const db = await createTestD1(undefined, { before: "0017" });
  try {
    await db.batch(cases.flatMap(({ id, zone, twoClock, share, revision }) => [
      db.prepare(`INSERT INTO accounts (id, email_normalized, verified_at, state) VALUES (?, ?, 1, 'active')`)
        .bind(id, `${id}@example.test`),
      db.prepare(`INSERT INTO account_preferences (account_id, display_zone, two_clock, share_display_zone, revision) VALUES (?, ?, ?, ?, ?)`)
        .bind(id, zone, twoClock, share, revision),
    ]));

    db.applyHeldMigrations();

    const rows = await db.prepare("SELECT account_id, display_zone, two_clock, revision FROM account_preferences ORDER BY account_id")
      .all<{ account_id: string; display_zone: string | null; two_clock: number; revision: number }>();
    expect(rows.results).toEqual([
      { account_id: "off-private", display_zone: null, two_clock: 0, revision: 1 },
      { account_id: "off-shared", display_zone: null, two_clock: 0, revision: 3 },
      { account_id: "on-private", display_zone: null, two_clock: 0, revision: 6 },
      { account_id: "on-shared", display_zone: "Europe/Berlin", two_clock: 1, revision: 10 },
    ]);

    const columns = await db.prepare("PRAGMA table_info(account_preferences)").all<{ name: string }>();
    expect(columns.results.map(({ name }) => name)).not.toContain("share_display_zone");
    expect(await db.prepare("PRAGMA foreign_key_check").all().then(({ results }) => results)).toEqual([]);

    await expect(
      db.prepare("INSERT INTO account_preferences (account_id) VALUES ('missing')").run(),
    ).rejects.toThrow(/foreign key/i);
    await expect(
      db.prepare("UPDATE account_preferences SET two_clock = 2 WHERE account_id = 'on-shared'").run(),
    ).rejects.toThrow(/account_preferences_two_clock/i);
  } finally {
    db.close();
  }
});
