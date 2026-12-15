import { expect, spyOn, test } from "bun:test";
import {
  expectedContextHeader, expectedSessionHeader, getMarketLocationsRoute, getOperationRoute, listMarketListingsRoute,
  listPublicMarketListingsRoute, operationIdHeader, publishMarketListingRoute, removeMarketListingRoute, resultSchema,
  revealMarketContactRoute,
} from "@plannearby/api-contract";
import type { MarketDraft, MarketQuery, PublicMarketList, PublicMarketQuery, ResponseSchema } from "@plannearby/api-contract";
import { haversineMeters } from "@plannearby/domain";
import { marketGeoAssets } from "../dev/market-geo";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { randomToken } from "../src/modules/auth/crypto";
import { hashSessionCredential, sessionCookieName } from "../src/modules/auth/session";
import { createTestD1 } from "./d1";

const start = 1_800_000_000_000;
const contexts = {
  owner: "owner-customer", reader: "reader-customer", worker: "worker-staff",
  admin: "admin-staff", peer: "peer-staff", rival: "rival-staff",
};
type Actor = keyof typeof contexts;
type Credential = Actor | { cookie: Actor } | null;
const vaals = { countryCode: "NL", cityId: "2745906" };
const aachen = { countryCode: "DE", regionId: "DE.07", cityId: "3247449" };
const monaco = { countryCode: "MC", cityId: "2993458" };
const email = (actor: Actor) => `${actor}+members@example.test`;
const shared = { ...vaals, shareWithMembers: true, description: "Weekday mornings" } as const;
const individual = { ...shared, kind: "individual", expectedContextId: contexts.owner, replyEmail: email("owner"),
  displayName: "Solo studio", service: "Méditation 100%" } satisfies MarketDraft;
const work = { ...individual, kind: "work", service: "Repair a cello peg" } satisfies MarketDraft;
const publicWork = { ...work, sharePublicly: true } satisfies MarketDraft;
const team = { ...shared, kind: "team", expectedContextId: contexts.admin, replyEmail: email("admin"), service: "Mobile haircuts" } satisfies MarketDraft;
const missing = { status: 404, body: { ok: false, error: { code: "NOT_FOUND" } } };
const reused = { status: 409, body: { error: { code: "OPERATION_ID_REUSED" } } };

function data<T extends ResponseSchema>(schema: T, response: { status: number; body: unknown }) {
  const parsed = resultSchema(schema).parse(response.body);
  if (!parsed.ok) throw new Error(`${response.status}: ${parsed.error.code}`);
  expect(response.status).toBe(200);
  return parsed.data;
}

const ids = (page: PublicMarketList) => page.items.map(({ id }) => id).sort();

function params(query: MarketQuery) {
  const fields = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) fields.set(key, String(value));
  return fields;
}

async function fixture() {
  const db = await createTestD1();
  const app = createApp().onError((error) => { throw error; });
  const env = { DB: db, MARKET_GEO: marketGeoAssets } as unknown as Bindings;
  const tokens = new Map<Actor, string>();
  try {
    const accounts = await Promise.all((Object.keys(contexts) as Actor[]).map(async (actor) => {
      const token = randomToken();
      tokens.set(actor, token);
      return { actor, hash: await hashSessionCredential(token) };
    }));
    await db.batch([
      db.prepare("INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES ('area', 'Local area', 'Europe/Berlin', '[0]')"),
      db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state) VALUES
        ('firm', 'Private company LLC', 'The travelling salon', 'office@example.test', 'area', 'approved'),
        ('other', 'Private company Ltd', 'Other salon', 'other@example.test', 'area', 'approved')`),
      ...accounts.flatMap(({ actor }) => [
        db.prepare(`INSERT INTO accounts (id, email_normalized, display_name, verified_at, setup_at, state)
          VALUES (?, ?, ?, 1, 1, 'active')`).bind(actor, email(actor), `Private name ${actor}`),
        db.prepare("INSERT INTO account_contexts (id, account_id, role) VALUES (?, ?, 'customer')").bind(`${actor}-customer`, actor),
      ]),
      ...(["admin", "peer", "worker", "rival"] as const).flatMap((actor) => {
        const business = actor === "rival" ? "other" : "firm";
        const role = actor === "worker" ? "worker" : "provider_admin";
        return [
          db.prepare("INSERT INTO memberships (id, business_id, account_id, state) VALUES (?, ?, ?, 'active')")
            .bind(`${actor}-member`, business, actor),
          db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
            VALUES (?, ?, ?, ?, ?, 1)`).bind(`${actor}-grant`, `${actor}-member`, business, actor, role),
          db.prepare(`INSERT INTO account_contexts (id, account_id, role, business_id, role_grant_id)
            VALUES (?, ?, ?, ?, ?)`).bind(contexts[actor], actor, role, business, `${actor}-grant`),
        ];
      }),
      ...accounts.map(({ actor, hash }) => db.prepare(`INSERT INTO sessions
        (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at) VALUES (?, ?, ?, ?, 'device', 1, ?)`)
        .bind(`${actor}-session`, actor, hash, contexts[actor], start + 3 * 86_400_000)),
    ]);
  } catch (error) { db.close(); throw error; }
  const clock = spyOn(Date, "now").mockReturnValue(start);

  async function call(actor: Credential, path: string, command?: { operationId: string; payload: unknown }, header?: string) {
    const { batch, query, prepare } = db.calls;
    const response = await app.request(`https://plannearby.test/api/v1${path}`, {
      method: command ? "POST" : "GET",
      headers: {
        ...(!actor ? {} : typeof actor === "string" ? { Authorization: `Bearer ${tokens.get(actor)}` } : {
          Cookie: `${sessionCookieName}=${tokens.get(actor.cookie)}`,
          [expectedSessionHeader]: "stale-session", [expectedContextHeader]: contexts[actor.cookie],
        }),
        ...(command ? { [operationIdHeader]: header ?? command.operationId, "Content-Type": "application/json" } : {}),
      },
      body: command && JSON.stringify(command),
    }, env);
    const locations = path.startsWith("/market/locations/");
    const reveal = command && path.endsWith("/contact");
    const publicFeed = path.startsWith("/market/public-listings?");
    if (publicFeed || (!actor && !response.ok)) {
      const reads = response.ok ? 1 : 0;
      expect({ batch: db.calls.batch - batch, query: db.calls.query - query, statements: db.calls.prepare - prepare })
        .toEqual({ batch: reads, query: 0, statements: reads });
    } else if (reveal && response.ok) {
      expect({ batch: db.calls.batch - batch, query: db.calls.query - query, statements: db.calls.prepare - prepare })
        .toEqual({ batch: 1, query: 0, statements: 2 });
    } else {
      const maxStatements = locations ? 0 : !command ? 1 : reveal ? 2 : path === "/market/listings" ? 5 : 4;
      expect(db.calls.batch - batch + db.calls.query - query).toBeLessThanOrEqual(locations ? 0 : 1);
      expect(db.calls.prepare - prepare).toBeLessThanOrEqual(maxStatements);
    }
    if (!locations) expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const body: unknown = await response.json();
    if (!response.ok || !reveal) {
      const json = JSON.stringify(body);
      expect(json).not.toMatch(/@example\.test|Private name|Private company|authorId|businessId|teamGrantId/i);
      if (publicFeed) expect(json).not.toMatch(/Solo studio|The travelling salon|displayName|replyEmail|accountId|canRemove|visible/i);
    }
    return { status: response.status, body };
  }
  async function list(actor: Actor, query: MarketQuery) {
    return data(listMarketListingsRoute.output, await call(actor, `/market/listings?${params(query)}`));
  }
  async function browse(query: PublicMarketQuery, actor: Credential = null) {
    return data(listPublicMarketListingsRoute.output, await call(actor, `/market/public-listings?${params(query)}`));
  }
  const post = (actor: Actor | null, operationId: string, payload: unknown) => call(actor, "/market/listings", { operationId, payload });
  async function publish(actor: Actor, operationId: string, payload: MarketDraft) {
    return data(publishMarketListingRoute.output, await post(actor, operationId, payload)).id;
  }
  const remove = (actor: Actor, id: string, operationId: string, expectedContextId = contexts[actor]) =>
    call(actor, `/market/listings/${id}/remove`, { operationId, payload: { expectedContextId } });
  const contact = (actor: Actor, id: string, operationId: string, expectedContextId = contexts[actor]) =>
    call(actor, `/market/listings/${id}/contact`, { operationId, payload: { expectedContextId } });
  return { db, env, clock, call, list, browse, post, publish, remove, contact, close() { clock.mockRestore(); db.close(); } };
}

test("work and worker feeds separate demand, independent offers and approved teams; service search is Unicode and literal", async () => {
  const f = await fixture();
  try {
    const job = await f.publish("owner", "work", publicWork);
    const solo = await f.publish("owner", "solo", { ...individual, sharePublicly: true, description: "Organizacja i sprzątanie studia" });
    const salon = await f.publish("admin", "salon", { ...team, sharePublicly: true });
    expect(ids(await f.list("reader", { market: "work" }))).toEqual([job]);
    expect(ids(await f.list("reader", { market: "workers" }))).toEqual([solo, salon].sort());
    expect((await f.list("reader", { market: "workers", kind: "individual" })).items).toMatchObject([
      { id: solo, kind: "individual", displayName: individual.displayName, service: individual.service, canRemove: false, visible: true },
    ]);
    expect((await f.list("reader", { market: "workers", kind: "team" })).items).toMatchObject([
      { id: salon, kind: "team", displayName: "The travelling salon", service: team.service, canRemove: false },
    ]);
    expect(ids(await f.list("reader", { market: "workers", q: "MÉDITATION" }))).toEqual([solo]);
    expect(ids(await f.list("reader", { market: "workers", q: "meditation" }))).toEqual([solo]);
    expect(ids(await f.list("reader", { market: "workers", q: "sprzatanie" }))).toEqual([solo]);
    expect(ids(await f.list("reader", { market: "workers", q: "%" }))).toEqual([solo]);
    expect(ids(await f.list("reader", { market: "workers", q: "owner+members" }))).toEqual([]);
    expect(ids(await f.list("owner", { market: "mine" }))).toEqual([job, solo].sort());
    expect(ids(await f.list("reader", { market: "mine" }))).toEqual([]);

    await f.publish("admin", "members", team);
    expect(ids(await f.browse({ market: "work" }))).toEqual([job]);
    const workers = await f.browse({ market: "workers" });
    expect(ids(workers)).toEqual([solo, salon].sort());
    expect(await f.browse({ market: "workers" }, { cookie: "admin" })).toEqual(workers);
    expect(ids(await f.browse({ market: "workers", kind: "individual" }))).toEqual([solo]);
    expect(ids(await f.browse({ market: "workers", kind: "team" }))).toEqual([salon]);
    expect(ids(await f.browse({ market: "workers", q: "sprzatanie" }))).toEqual([solo]);
    expect(ids(await f.browse({ market: "workers", q: "%" }))).toEqual([solo]);
    expect(ids(await f.browse({ market: "workers", q: "travelling" }))).toEqual([]);
  } finally { f.close(); }
});

test("public consent requires a new publication; credentials cannot widen the guest feed or enable guest commands", async () => {
  const f = await fixture();
  try {
    const privateId = await f.publish("owner", "members", work);
    expect(await f.post("owner", "members", publicWork)).toMatchObject(reused);
    expect(await f.browse({ market: "work" })).toEqual({ items: [], page: { hasMore: false, cursor: null } });
    expect((await f.post("owner", "missing", { ...publicWork, shareWithMembers: false })).status).toBe(422);
    expect((await f.post("owner", "invalid", { ...work, sharePublicly: false })).status).toBe(422);
    expect((await f.post("owner", "phone", { ...publicWork, description: "Call +31 6 1234 5678" })).status).toBe(422);
    expect((await f.post("owner", "handle", { ...publicWork, service: "Contact ＠myhandle" })).status).toBe(422);
    const id = await f.publish("owner", "public", publicWork);
    expect(await f.publish("owner", "public", publicWork)).toBe(id);
    expect(await f.post("owner", "public", work)).toMatchObject(reused);
    expect(ids(await f.list("reader", { market: "work" }))).toEqual([privateId, id].sort());
    const page = await f.browse({ market: "work" });
    expect(page.items).toMatchObject([{
      id, kind: "work", service: work.service, description: work.description, publishedAt: start,
      location: { ...vaals, cityName: "Vaals" }, distanceMeters: null,
    }]);
    expect(await f.browse({ market: "work" }, "owner")).toEqual(page);
    for (const query of ["market=mine", "market=work&market=workers", "market=workers&authorId=owner",
      "market=work&cursor=invalid", "market=work&kind=team", "market=work&radiusKm=10"]) {
      expect((await f.call(null, `/market/public-listings?${query}`)).status).toBe(422);
    }
    expect((await f.call("owner", "/market/public-listings?market=mine")).status).toBe(422);
    for (const market of ["workers", "mine"]) {
      expect((await f.call(null, `/market/listings?market=${market}`)).status).toBe(401);
    }
    expect((await f.post(null, "anonymous", publicWork)).status).toBe(401);
    for (const action of ["contact", "remove"]) {
      expect((await f.call(null, `/market/listings/${id}/${action}`, {
        operationId: action, payload: { expectedContextId: contexts.owner },
      })).status).toBe(401);
    }
    expect(data(revealMarketContactRoute.output, await f.contact("reader", id, "reveal"))).toEqual({ replyEmail: work.replyEmail });
    await f.db.prepare("UPDATE accounts SET state = 'restricted' WHERE id = 'owner'").run();
    expect(ids(await f.browse({ market: "work" }))).toEqual([]);
    await f.db.prepare("UPDATE accounts SET state = 'active' WHERE id = 'owner'").run();
    expect(data(removeMarketListingRoute.output, await f.remove("owner", id, "withdraw"))).toEqual({ id });
    expect(ids(await f.browse({ market: "work" }))).toEqual([]);
  } finally { f.close(); }
});

test("country, qualified region and exact city distinguish namesakes, including two Springfields in Pennsylvania", async () => {
  const f = await fixture();
  try {
    const locations = data(getMarketLocationsRoute.output, await f.call(null, "/market/locations/MC"));
    expect(locations.cities.find(([id]) => id === monaco.cityId)?.slice(0, 3)).toEqual([monaco.cityId, "Monaco", null]);
    const us = { market: "work", countryCode: "US" } as const;
    const pa = { ...us, regionId: "US.PA" };
    const springfield = (cityId: string) => f.publish("owner", `us-${cityId}`, { ...publicWork, countryCode: "US", cityId });
    const first = await springfield("4561407"), second = await springfield("7259029"), illinois = await springfield("4250542");
    const abroad = await f.publish("owner", "abroad", { ...publicWork, ...monaco });
    expect(ids(await f.list("reader", us))).toEqual([first, second, illinois].sort());
    const state = await f.list("reader", pa);
    expect(ids(state)).toEqual([first, second].sort());
    expect(state.items.map(({ location }) => location.cityName)).toEqual(["Springfield", "Springfield"]);
    expect(ids(await f.list("reader", { ...pa, cityId: "7259029" }))).toEqual([second]);
    expect(ids(await f.browse(us))).toEqual([first, second, illinois].sort());
    expect(ids(await f.browse(pa))).toEqual([first, second].sort());
    expect(ids(await f.browse({ ...pa, cityId: "7259029" }))).toEqual([second]);
    expect((await f.list("reader", { market: "work", ...monaco })).items).toMatchObject([
      { id: abroad, location: { ...monaco, regionId: null, regionName: null, cityName: "Monaco" }, distanceMeters: null },
    ]);
    for (const query of ["countryCode=US&cityId=2745906", "countryCode=US&regionId=US.IL&cityId=4561407",
      "countryCode=US&regionId=US.ZZ", "countryCode=US&cityId=4561407&radiusKm=0", "radiusKm=10"]) {
      expect((await f.call("reader", `/market/listings?market=work&${query}`)).status).toBe(422);
    }
    expect((await f.post("owner", "mismatch", { ...work, countryCode: "US" })).status).toBe(422);
    expect((await f.call(null, "/market/public-listings?market=work&countryCode=US&cityId=2745906")).status).toBe(422);
    delete f.env.MARKET_GEO;
    expect((await f.call(null, "/market/public-listings?market=work&countryCode=US&regionId=US.PA")).status).toBe(503);
  } finally { f.close(); }
});

test("city-centre radius crosses borders without an ad at the origin and filters before keyset pagination", async () => {
  const f = await fixture();
  try {
    const near = await f.publish("owner", "near", publicWork);
    await f.publish("owner", "far", { ...publicWork, ...monaco });
    await f.publish("owner", "other-service", { ...publicWork, service: "Pilates coaching" });
    const expected = haversineMeters({ latitude: 50.77664, longitude: 6.08342 }, { latitude: 50.77083, longitude: 6.01806 });
    const query = { market: "work", q: "CELLO", ...aachen, radiusKm: Math.ceil(expected / 1000) } as const;
    expect(ids(await f.list("reader", { ...query, radiusKm: Math.floor(expected / 1000) }))).toEqual([]);

    // Both out-of-range and nonmatching ads outnumber a page and sort ahead of tied in-range rows.
    await f.db.prepare(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 51)
      INSERT INTO market_listings (id, author_id, kind, city_id, display_name, service, description, search_text, is_public, published_at)
      SELECT id || printf('-%02d', n), author_id, kind, city_id, display_name, service, description, search_text, is_public,
        published_at - CASE WHEN id = ? THEN 2 ELSE 1 END FROM market_listings CROSS JOIN seq`).bind(near).run();
    const first = await f.list("reader", query);
    expect(first.page.hasMore).toBe(true);
    expect(first.page.cursor).not.toBeNull();
    const second = await f.list("reader", { ...query, cursor: first.page.cursor! });
    expect(second.page).toEqual({ hasMore: false, cursor: null });
    const all = [...first.items, ...second.items];
    expect(all.map(({ id }) => id)).toEqual([near, ...Array.from({ length: 51 }, (_, i) => `${near}-${String(51 - i).padStart(2, "0")}`)]);
    expect(all[0]!.location).toMatchObject({ ...vaals, cityName: "Vaals", regionId: "NL.05" });
    expect(Math.abs(all[0]!.distanceMeters! - expected)).toBeLessThan(1);

    // A full page of newer, matching members-only rows must not consume guest page slots.
    await f.db.prepare(`INSERT INTO market_listings
      (id, author_id, kind, city_id, display_name, service, description, search_text, published_at)
      SELECT 'private-' || id, author_id, kind, city_id, display_name, service, description, search_text, published_at + 3
      FROM market_listings WHERE city_id = ? AND service = ?`).bind(vaals.cityId, work.service).run();
    const guestFirst = await f.browse(query);
    expect(guestFirst.page.hasMore).toBe(true);
    expect(guestFirst.items.map(({ id }) => id)).toEqual(first.items.map(({ id }) => id));
    expect(guestFirst.items[0]!.distanceMeters).toBe(all[0]!.distanceMeters);
    const guestSecond = await f.browse({ ...query, cursor: guestFirst.page.cursor! });
    expect(guestSecond.page).toEqual({ hasMore: false, cursor: null });
    expect(guestSecond.items.map(({ id }) => id)).toEqual(second.items.map(({ id }) => id));
  } finally { f.close(); }
});

test("worker radius crosses the antimeridian and does not also impose the selected country or region", async () => {
  const f = await fixture();
  try {
    const id = await f.publish("admin", "tonga", { ...team, countryCode: "TO", cityId: "4032243" });
    const centre = { market: "workers", kind: "team", countryCode: "FJ", regionId: "FJ.02", cityId: "2204417" } as const;
    const expected = haversineMeters({ latitude: -18.06667, longitude: 179.31667 }, { latitude: -21.19292, longitude: -175.17678 });
    expect(ids(await f.list("reader", { ...centre, radiusKm: Math.floor(expected / 1000) }))).toEqual([]);
    const page = await f.list("reader", { ...centre, radiusKm: Math.ceil(expected / 1000) });
    expect(ids(page)).toEqual([id]);
    expect(Math.abs(page.items[0]!.distanceMeters! - expected)).toBeLessThan(1);
  } finally { f.close(); }
});

test("only verified email can be shared; contact is private, metered and unavailable on hidden or deleted ads even on replay", async () => {
  const f = await fixture();
  try {
    expect((await f.call(null, "/market/listings?market=work")).status).toBe(401);
    expect((await f.post(null, "anonymous", work)).status).toBe(401);
    expect((await f.post("owner", "no-consent", { ...work, shareWithMembers: false })).status).toBe(422);
    expect(await f.post("owner", "third-party", { ...work, replyEmail: email("reader") })).toMatchObject(missing);
    expect(await f.post("admin", "business-email", { ...team, replyEmail: "office@example.test" })).toMatchObject(missing);
    await f.db.prepare("UPDATE accounts SET setup_at = NULL WHERE id = 'reader'").run();
    expect(await f.post("reader", "setup", { ...work, expectedContextId: contexts.reader, replyEmail: email("reader") })).toMatchObject(missing);
    expect(await f.db.prepare(`SELECT (SELECT count(*) FROM market_listings) AS ads,
      (SELECT count(*) FROM operation_receipts) AS receipts`).first()).toEqual({ ads: 0, receipts: 0 });

    const id = await f.publish("owner", "publish", { ...work, replyEmail: `  ${work.replyEmail.toUpperCase()}  ` });
    expect(await f.publish("owner", "publish", work)).toBe(id);
    expect(await f.post("owner", "publish", { ...work, service: "A different request" })).toMatchObject(reused);
    const path = `/market/listings/${id}/contact`;
    const command = { operationId: "reveal", payload: { expectedContextId: contexts.reader } };
    expect((await f.call(null, path, command)).status).toBe(401);
    expect((await f.call("reader", path, command, "wrong-header")).status).toBe(422);
    expect(await f.contact("reader", id, "incomplete")).toMatchObject(missing);
    await f.db.prepare("UPDATE accounts SET setup_at = 1 WHERE id = 'reader'").run();
    expect(await f.call("reader", path)).toMatchObject(missing);
    expect(await f.contact("reader", id, "wrong-context", contexts.owner)).toMatchObject(missing);
    expect(await f.remove("reader", id, "steal")).toMatchObject(missing);
    expect(data(revealMarketContactRoute.output, await f.contact("reader", id, "reveal"))).toEqual({ replyEmail: work.replyEmail });
    await f.db.prepare("UPDATE accounts SET state = 'restricted' WHERE id = 'owner'").run();
    expect(ids(await f.list("reader", { market: "work" }))).toEqual([]);
    expect(await f.contact("reader", id, "reveal")).toMatchObject(missing);
    expect(await f.contact("reader", id, "hidden")).toMatchObject(missing);
    await f.db.prepare("UPDATE accounts SET state = 'active' WHERE id = 'owner'").run();
    expect(data(revealMarketContactRoute.output, await f.contact("reader", id, "reveal"))).toEqual({ replyEmail: work.replyEmail });
    expect((await f.list("owner", { market: "mine" })).items).toMatchObject([{ id, canRemove: true }]);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(data(removeMarketListingRoute.output, await f.remove("owner", id, "remove"))).toEqual({ id });
    }
    expect(await f.publish("owner", "publish", work)).toBe(id);
    expect(await f.contact("reader", id, "reveal")).toMatchObject(missing);
    expect(ids(await f.list("owner", { market: "mine" }))).toEqual([]);
    expect(await f.db.prepare("SELECT count(*) AS ads FROM market_listings").first("ads")).toBe(0);

    const receipts = (await f.db.prepare("SELECT * FROM operation_receipts WHERE account_id = 'reader'").all()).results;
    expect(receipts).toHaveLength(1);
    expect(receipts[0]).toMatchObject({ command: "market.contact", operation_id: "reveal", result_ref: "reveal" });
    const stored = JSON.stringify(receipts);
    expect(stored).not.toContain(id);
    expect(stored).not.toContain("@example.test");
    expect(data(getOperationRoute.output, await f.call("reader", "/operations/reveal?resource=1")))
      .toEqual({ operationId: "reveal", status: "committed", committedAt: start });
  } finally { f.close(); }
});

test("changing verified address or closing an account purges its ads, but re-verification keeps consent intact", async () => {
  const f = await fixture();
  try {
    const salon = await f.publish("admin", "salon", team);
    const solo = await f.publish("admin", "solo", { ...individual, expectedContextId: contexts.admin, replyEmail: email("admin") });
    const other = await f.publish("owner", "unaffected", work);
    expect(data(revealMarketContactRoute.output, await f.contact("reader", salon, "before"))).toEqual({ replyEmail: email("admin") });
    await f.db.prepare(`UPDATE accounts SET verified_at = 2, setup_at = 2, email_key = 'rotated',
      email_normalized = email_normalized, state = 'active' WHERE id = 'admin'`).run();
    expect(ids(await f.list("reader", { market: "workers" }))).toEqual([salon, solo].sort());

    const replyEmail = "new-address@example.test";
    await f.db.prepare("UPDATE accounts SET email_normalized = ? WHERE id = 'admin'").bind(replyEmail).run();
    expect(await f.contact("reader", salon, "before")).toMatchObject(missing);
    expect(ids(await f.list("admin", { market: "mine" }))).toEqual([]);
    expect(await f.post("admin", "stale-email", team)).toMatchObject(missing);
    const renewed = await f.publish("admin", "renewed", { ...team, replyEmail });
    expect(data(revealMarketContactRoute.output, await f.contact("reader", renewed, "after"))).toEqual({ replyEmail });
    await f.db.prepare("UPDATE accounts SET state = 'closed' WHERE id = 'admin'").run();
    expect(await f.contact("reader", renewed, "after")).toMatchObject(missing);
    expect((await f.db.prepare("SELECT id FROM market_listings").all()).results).toEqual([{ id: other }]);
  } finally { f.close(); }
});

test("20 contact reveals per account per rolling day across contexts; retries are free and cannot change target", async () => {
  const f = await fixture();
  try {
    const first = await f.publish("owner", "work", work);
    const second = await f.publish("admin", "salon", team);
    await f.publish("worker", "publish", { ...individual, expectedContextId: contexts.worker, replyEmail: email("worker") });
    expect(await f.contact("worker", first, "publish")).toMatchObject(reused);
    expect(data(revealMarketContactRoute.output, await f.contact("worker", first, "initial"))).toEqual({ replyEmail: work.replyEmail });
    expect(await f.contact("worker", second, "initial")).toMatchObject(reused);

    const personal = "worker-customer";
    await f.db.prepare("UPDATE sessions SET active_context_id = ? WHERE account_id = 'worker'").bind(personal).run();
    expect(await f.contact("worker", first, "initial")).toMatchObject(missing);
    expect(await f.contact("worker", "missing", "unknown", personal)).toMatchObject(missing);
    f.clock.mockReturnValue(start + 1);
    for (let n = 1; n < 20; n++) {
      expect(data(revealMarketContactRoute.output, await f.contact("worker", second, `open-${n}`, personal)))
        .toEqual({ replyEmail: team.replyEmail });
    }
    const limited = { status: 429, body: { error: { code: "RATE_LIMITED" } } };
    const boundary = start + 86_400_000;
    f.clock.mockReturnValue(boundary - 1);
    expect(await f.contact("worker", first, "over", personal)).toMatchObject(limited);
    expect(data(revealMarketContactRoute.output, await f.contact("worker", second, "open-19", personal))).toEqual({ replyEmail: team.replyEmail });
    expect(data(revealMarketContactRoute.output, await f.contact("reader", first, "over"))).toEqual({ replyEmail: work.replyEmail });
    expect(await f.db.prepare(`SELECT count(*) AS reveals FROM operation_receipts
      WHERE account_id = 'worker' AND command = 'market.contact'`).first("reveals")).toBe(20);
    f.clock.mockReturnValue(boundary);
    expect(data(revealMarketContactRoute.output, await f.contact("worker", first, "over", personal))).toEqual({ replyEmail: work.replyEmail });
    expect(await f.contact("worker", second, "still-limited", personal)).toMatchObject(limited);
  } finally { f.close(); }
});

test("team authority uses the original admin grant; a replacement in the same context does not republish", async () => {
  const f = await fixture();
  try {
    for (const actor of ["owner", "worker"] as const) {
      expect(await f.post(actor, "denied", { ...team, expectedContextId: contexts[actor], replyEmail: email(actor) })).toMatchObject(missing);
    }
    expect(await f.post("admin", "stale", { ...team, expectedContextId: "admin-customer" })).toMatchObject(missing);
    expect((await f.post("admin", "spoof", { ...team, displayName: "Different firm" })).status).toBe(422);
    const id = await f.publish("admin", "team", { ...team, sharePublicly: true });
    const personal = await f.publish("admin", "personal", { ...individual, expectedContextId: contexts.admin, replyEmail: email("admin") });
    expect(await f.remove("peer", personal, "private")).toMatchObject(missing);
    expect(await f.remove("rival", id, "rival")).toMatchObject(missing);
    expect((await f.list("peer", { market: "mine" })).items).toMatchObject([{ id, visible: true, canRemove: true }]);
    expect(data(revealMarketContactRoute.output, await f.contact("reader", id, "team-contact"))).toEqual({ replyEmail: team.replyEmail });
    expect(ids(await f.browse({ market: "workers" }))).toEqual([id]);
    const hidden = async () => {
      expect(ids(await f.list("reader", { market: "workers" }))).toEqual([personal]);
      expect(ids(await f.browse({ market: "workers" }))).toEqual([]);
      expect(await f.contact("reader", id, "team-contact")).toMatchObject(missing);
    };
    await f.db.prepare("UPDATE businesses SET state = 'suspended' WHERE id = 'firm'").run();
    expect(await f.post("admin", "suspended", team)).toMatchObject(missing);
    await hidden();
    await f.db.batch([
      f.db.prepare("UPDATE businesses SET state = 'approved' WHERE id = 'firm'"),
      f.db.prepare("UPDATE memberships SET state = 'suspended' WHERE id = 'admin-member'"),
    ]);
    await hidden();
    expect((await f.list("peer", { market: "mine" })).items).toMatchObject([{ id, visible: false, canRemove: true }]);
    await f.db.prepare("UPDATE memberships SET state = 'active' WHERE id = 'admin-member'").run();
    expect(data(revealMarketContactRoute.output, await f.contact("reader", id, "team-contact"))).toEqual({ replyEmail: team.replyEmail });
    expect(ids(await f.browse({ market: "workers" }))).toEqual([id]);
    await f.db.prepare("UPDATE membership_roles SET revoked_at = ?, revoked_by = 'peer' WHERE id = 'admin-grant'").bind(start).run();
    await hidden();
    expect(await f.db.prepare("SELECT id FROM market_listings WHERE id = ?").bind(id).first()).toBeNull();
    expect(ids(await f.list("peer", { market: "mine" }))).toEqual([]);
    expect(await f.post("admin", "revoked", team)).toMatchObject(missing);
    f.clock.mockReturnValue(start + 1);
    await f.db.batch([
      f.db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
        VALUES ('replacement', 'admin-member', 'firm', 'admin', 'provider_admin', ?)`).bind(start + 1),
      f.db.prepare("UPDATE account_contexts SET role_grant_id = 'replacement' WHERE id = 'admin-staff'"),
    ]);
    await hidden();
    const replacement = await f.publish("admin", "fresh", team);
    expect(ids(await f.list("reader", { market: "workers", kind: "team" }))).toEqual([replacement]);
    expect(ids(await f.list("admin", { market: "mine" }))).toEqual([replacement, personal].sort());
    expect(data(removeMarketListingRoute.output, await f.remove("peer", replacement, "retire"))).toEqual({ id: replacement });
    expect(ids(await f.list("peer", { market: "mine" }))).toEqual([]);
    expect(ids(await f.list("reader", { market: "workers" }))).toEqual([personal]);
  } finally { f.close(); }
});

test("rolling publication quota follows the account across roles, kinds and removal, but does not block replay", async () => {
  const f = await fixture();
  try {
    const teamId = await f.publish("admin", "first", team);
    const expectedContextId = "admin-customer";
    await f.db.prepare("UPDATE sessions SET active_context_id = ? WHERE account_id = 'admin'").bind(expectedContextId).run();
    const draft = { ...individual, expectedContextId, replyEmail: email("admin") };
    f.clock.mockReturnValue(start + 1);
    const firstSolo = await f.publish("admin", "solo", draft);
    for (let n = 0; n < 8; n++) await f.publish("admin", `work-${n}`, { ...work, expectedContextId, replyEmail: email("admin") });
    expect(data(removeMarketListingRoute.output, await f.remove("admin", teamId, "retire-team", expectedContextId))).toEqual({ id: teamId });
    const retryAt = start + 86_400_000;
    f.clock.mockReturnValue(retryAt - 1);
    expect(await f.post("admin", "over", draft)).toMatchObject({ status: 429, body: { error: { code: "RATE_LIMITED" } } });
    expect(await f.publish("admin", "solo", draft)).toBe(firstSolo);
    f.clock.mockReturnValue(retryAt);
    const next = await f.publish("admin", "over", draft);
    expect(ids(await f.list("reader", { market: "workers" }))).toEqual([firstSolo, next].sort());
  } finally { f.close(); }
});
