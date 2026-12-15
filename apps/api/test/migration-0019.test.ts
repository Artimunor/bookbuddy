import { expect, test } from "bun:test";
import {
  listMarketListingsRoute, listPublicMarketListingsRoute, operationIdHeader, publishMarketListingRoute, resultSchema,
} from "@plannearby/api-contract";
import { marketGeoAssets } from "../dev/market-geo";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { randomToken } from "../src/modules/auth/crypto";
import { hashSessionCredential } from "../src/modules/auth/session";
import { createTestD1 } from "./d1";

test("0019 preserves private ads and receipts, including old clients writing during rollout", async () => {
  const db = await createTestD1(undefined, { before: "0019" });
  try {
    const token = randomToken();
    // Canonical key order freezes the pre-upgrade receipt independently of the current draft parser.
    const draft = {
      cityId: "2993458", countryCode: "MC", description: "Weekday mornings", displayName: "Member studio",
      expectedContextId: "customer", kind: "work", replyEmail: "owner@example.test", service: "Cello repair", shareWithMembers: true,
    };
    const inputHash = await hashSessionCredential(JSON.stringify(["market.publish", draft]));
    const oldInsert = `INSERT INTO market_listings
      (id, author_id, kind, city_id, display_name, service, description, search_text, published_at)
      VALUES (?, 'owner', ?, '2993458', 'Member studio', 'Cello repair', 'Weekday mornings', 'CELLO REPAIR WEEKDAY MORNINGS', 2)`;
    await db.batch([
      db.prepare(`INSERT INTO accounts (id, email_normalized, display_name, verified_at, setup_at, state)
        VALUES ('owner', 'owner@example.test', 'Studio owner', 1, 1, 'active')`),
      db.prepare("INSERT INTO account_contexts (id, account_id, role) VALUES ('customer', 'owner', 'customer')"),
      db.prepare(`INSERT INTO sessions (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at)
        VALUES ('session', 'owner', ?, 'customer', 'device', 1, ?)`).bind(await hashSessionCredential(token), Number.MAX_SAFE_INTEGER),
      db.prepare(`INSERT INTO market_cities (id, country_code, city_name, x, y, z) VALUES ('2993458', 'MC', 'Monaco', 1, 0, 0)`),
      db.prepare(oldInsert).bind("old-ad", "work"),
      db.prepare(`INSERT INTO operation_receipts (account_id, context_id, operation_id, input_hash, command, result_ref, committed_at)
        VALUES ('owner', 'customer', 'legacy', ?, 'market.publish', 'old-ad', 2)`).bind(inputHash),
    ]);

    db.applyHeldMigrations();
    await db.prepare(oldInsert).bind("rolling-ad", "individual").run();
    expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
    await expect(db.prepare("UPDATE market_listings SET is_public = 2 WHERE id = 'old-ad'").run()).rejects.toThrow(/check/i);

    const app = createApp();
    const env = { DB: db, MARKET_GEO: marketGeoAssets } as unknown as Bindings;
    const base = "https://plannearby.test/api/v1/market";
    const headers = { Authorization: `Bearer ${token}` };
    const replay = await app.request(`${base}/listings`, {
      method: "POST", headers: { ...headers, [operationIdHeader]: "legacy", "Content-Type": "application/json" },
      body: JSON.stringify({ operationId: "legacy", payload: draft }),
    }, env);
    expect(resultSchema(publishMarketListingRoute.output).parse(await replay.json())).toMatchObject({ ok: true, data: { id: "old-ad" } });
    expect((await db.prepare("SELECT id, is_public FROM market_listings ORDER BY id").all()).results)
      .toEqual([{ id: "old-ad", is_public: 0 }, { id: "rolling-ad", is_public: 0 }]);
    for (const [market, id] of [["work", "old-ad"], ["workers", "rolling-ad"]]) {
      const guest = await app.request(`${base}/public-listings?market=${market}`, {}, env);
      expect(resultSchema(listPublicMarketListingsRoute.output).parse(await guest.json()))
        .toMatchObject({ ok: true, data: { items: [], page: { hasMore: false, cursor: null } } });
      const member = await app.request(`${base}/listings?market=${market}`, { headers }, env);
      expect(resultSchema(listMarketListingsRoute.output).parse(await member.json()))
        .toMatchObject({ ok: true, data: { items: [{ id, displayName: draft.displayName, visible: true }] } });
    }
  } finally { db.close(); }
});
