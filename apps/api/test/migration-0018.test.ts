import { expect, test } from "bun:test";
import { listMarketListingsRoute, resultSchema } from "@plannearby/api-contract";
import { marketGeoAssets } from "../dev/market-geo";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { randomToken } from "../src/modules/auth/crypto";
import { hashSessionCredential } from "../src/modules/auth/session";
import { createTestD1 } from "./d1";

test("0018 keeps existing requests, jobs and skilled crew private, even for an approved business", async () => {
  const db = await createTestD1(undefined, { before: "0018" });
  try {
    const token = randomToken();
    await db.batch([
      db.prepare(`INSERT INTO accounts (id, email_normalized, display_name, verified_at, setup_at, state) VALUES
        ('owner', 'owner@example.test', 'Home owner', 1, 1, 'active'),
        ('staff', 'staff@example.test', 'Private worker', 1, 1, 'active'),
        ('admin', 'admin@example.test', 'Team lead', 1, 1, 'active')`),
      db.prepare("INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES ('area', 'Area', 'Europe/Madrid', '[0]')"),
      db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
        VALUES ('firm', 'Provider LLC', 'Provider', 'provider@example.test', 'area', 'approved')`),
      db.prepare(`INSERT INTO memberships (id, business_id, account_id, state) VALUES
        ('crew', 'firm', 'staff', 'active'), ('lead', 'firm', 'admin', 'active')`),
      db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at) VALUES
        ('worker-grant', 'crew', 'firm', 'staff', 'worker', 1), ('admin-grant', 'lead', 'firm', 'admin', 'provider_admin', 1)`),
      db.prepare(`INSERT INTO account_contexts (id, account_id, role, business_id, role_grant_id) VALUES
        ('customer', 'owner', 'customer', NULL, NULL), ('worker', 'staff', 'worker', 'firm', 'worker-grant'),
        ('manager', 'admin', 'provider_admin', 'firm', 'admin-grant')`),
      db.prepare(`INSERT INTO sessions (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at)
        VALUES ('session', 'owner', ?, 'customer', 'device', 1, ?)`).bind(await hashSessionCredential(token), Number.MAX_SAFE_INTEGER),
      db.prepare("INSERT INTO member_skills (membership_id, tag) VALUES ('crew', 'carpentry')"),
      db.prepare(`INSERT INTO places (id, owner_id, alias, normalized_address, state)
        VALUES ('place', 'owner', 'Home', 'Private street', 'pending_location')`),
      db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'owner', 1, 1)"),
      db.prepare(`UPDATE places SET state = 'active', named_approver_id = 'owner', pin = '{"latitude":40.42,"longitude":-3.7}'`),
      db.prepare(`INSERT INTO open_requests (id, reference, place_id, requester_id, request_operation_id, original_text, arrival_arrangement, submitted_at)
        VALUES ('open', 'BB-1', 'place', 'owner', 'submit', 'Private door repair', 'requester', 2)`),
      db.prepare(`INSERT INTO jobs (id, reference, business_id, place_id, requester_id, origin, state)
        VALUES ('job', 'BB-2', 'firm', 'place', 'owner', 'plannearby', 'open')`),
      db.prepare(`INSERT INTO requests (job_id, original_text, arrival_arrangement, submitted_at)
        VALUES ('job', 'Private window repair', 'requester', 2)`),
    ]);

    db.applyHeldMigrations();

    expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
    expect(await db.prepare(`SELECT (SELECT original_text FROM open_requests WHERE id = 'open') AS waiting,
      (SELECT original_text FROM requests WHERE job_id = 'job') AS assigned,
      (SELECT tag FROM member_skills WHERE membership_id = 'crew') AS skill,
      (SELECT count(*) FROM market_cities) AS cities, (SELECT count(*) FROM market_listings) AS ads`).first())
      .toEqual({ waiting: "Private door repair", assigned: "Private window repair", skill: "carpentry", cities: 0, ads: 0 });
    const columns = await db.prepare("PRAGMA table_info(market_listings)").all<{ name: string }>();
    expect(columns.results.map(({ name }) => name)).not.toContain("reply_email");

    const app = createApp();
    const env = { DB: db, MARKET_GEO: marketGeoAssets } as unknown as Bindings;
    for (const market of ["work", "workers", "mine"]) {
      const response = await app.request(`https://plannearby.test/api/v1/market/listings?market=${market}`, {
        headers: { Authorization: `Bearer ${token}` },
      }, env);
      expect(resultSchema(listMarketListingsRoute.output).parse(await response.json()))
        .toMatchObject({ ok: true, data: { items: [], page: { hasMore: false, cursor: null } } });
    }
  } finally { db.close(); }
});
