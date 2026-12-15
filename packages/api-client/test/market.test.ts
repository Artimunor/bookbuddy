import { expect, test } from "bun:test";
import { expectedContextHeader, expectedSessionHeader, operationIdHeader } from "@plannearby/api-contract";
import { createApiClient, createMarketClient } from "../src";

const meta = { requestId: "request", serverTime: 1_800_000_000_000 };
const page = { cursor: null, hasMore: false };

test("public geography and search skip all credentials while member search still uses the native bearer", async () => {
  const requests: { url: string; auth: string | null }[] = [];
  let sessionReads = 0;
  const locations = { countryCode: "FR", regions: [{ regionId: "FR.11", name: "Île-de-France" }], cities: [["2988507", "Paris", "FR.11", null]] };
  const market = createMarketClient(createApiClient({
    baseUrl: "/api/v1", getSession: () => { sessionReads++; return "native"; }, getLocale: () => "fr",
    getExpectedCookieIdentity: () => { throw new Error("Must not load cookie identity"); },
    fetch: async (url, init) => {
      const headers = new Headers(init.headers);
      expect(init.method).toBe("GET");
      expect(init.credentials).toBe("omit");
      expect(headers.has(expectedSessionHeader)).toBe(false);
      expect(headers.has(expectedContextHeader)).toBe(false);
      requests.push({ url, auth: headers.get("Authorization") });
      return Response.json({ ok: true, data: requests.length === 1 ? locations : { items: [], page }, meta });
    },
  }));
  expect(await market.getMarketLocations("FR")).toEqual({ ok: true, data: locations, meta });
  const q = "剪发 + soin & 10%_";
  const query = { market: "workers", kind: "team", q, countryCode: "FR", cityId: "2988507", radiusKm: 20, cursor: "page.2" } as const;
  const identity = { sessionId: "session-1", contextId: "ctx-1" };
  expect(await market.listPublicMarketListings(query, { expectedCookieIdentity: identity }))
    .toEqual({ ok: true, data: { items: [], page }, meta });
  expect(sessionReads).toBe(0);
  expect(await market.listMarketListings(query)).toEqual({ ok: true, data: { items: [], page }, meta });
  expect(sessionReads).toBe(1);
  expect(requests).toHaveLength(3);
  expect(requests[0]).toEqual({ url: "/api/v1/market/locations/FR", auth: null });
  expect(requests[1]?.auth).toBeNull();
  expect(requests[2]?.auth).toBe("Bearer native");
  for (const [index, path] of [[1, "public-listings"], [2, "listings"]] as const) {
    const url = new URL(requests[index]!.url, "https://example.test");
    expect(url.pathname).toBe(`/api/v1/market/${path}`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ ...query, radiusKm: "20" });
  }
});

test("a guest read never accepts a member projection or retries with browser credentials", async () => {
  const identity = { sessionId: "session-1", contextId: "ctx-1" };
  const item = {
    id: "ad-1", kind: "individual", displayName: "Member", service: "Art", description: "Painting", publishedAt: meta.serverTime,
    location: { countryCode: "FR", regionId: "FR.11", regionName: "Île-de-France", cityId: "2988507", cityName: "Paris" },
    distanceMeters: null, visible: true, canRemove: false,
  };
  const result = { ok: true, data: { items: [item], page }, meta };
  let calls = 0;
  const market = createMarketClient(createApiClient({
    baseUrl: "/api/v1", getSession: () => null, getLocale: () => "en",
    fetch: async (_url, init) => {
      const headers = new Headers(init.headers);
      const guest = ++calls === 1;
      expect(init.credentials).toBe(guest ? "omit" : "same-origin");
      expect(headers.get(expectedSessionHeader)).toBe(guest ? null : identity.sessionId);
      expect(headers.get(expectedContextHeader)).toBe(guest ? null : identity.contextId);
      return Response.json(result);
    },
  }));
  const options = { expectedCookieIdentity: identity };
  expect(await market.listPublicMarketListings({ market: "workers" }, options)).toEqual({
    ok: false, error: { code: "INVALID_RESPONSE", delivery: "unknown", status: 200 },
  });
  expect(calls).toBe(1);
  expect(await market.listMarketListings({ market: "workers" }, options)).toEqual(result);
  expect(calls).toBe(2);
});

test("publication forwards the captured context and receipt ID and rejects an overexposed feed", async () => {
  const command = {
    operationId: "op-1", payload: {
      expectedContextId: "ctx-1", kind: "team", service: "Pilates", description: "Small classes",
      countryCode: "FR", cityId: "2988507", replyEmail: "studio@example.test", shareWithMembers: true,
    },
  } as const;
  const item = {
    id: "ad-1", kind: "team", displayName: "Studio", service: "Pilates", description: "Small classes", publishedAt: meta.serverTime,
    location: { countryCode: "FR", regionId: "FR.11", regionName: "Île-de-France", cityId: "2988507", cityName: "Paris" },
    distanceMeters: null, visible: true, canRemove: true,
  };
  const market = createMarketClient(createApiClient({
    baseUrl: "/api/v1", getSession: () => null, getLocale: () => "en",
    getExpectedCookieIdentity: () => ({ sessionId: "session-2", contextId: "ctx-2" }),
    fetch: async (_url, init) => {
      if (init.method === "POST") {
        const headers = new Headers(init.headers);
        expect(headers.get(expectedContextHeader)).toBe("ctx-1");
        expect(headers.get(operationIdHeader)).toBe(command.operationId);
        expect(JSON.parse(String(init.body))).toEqual(command);
        return Response.json({ ok: true, data: { id: item.id }, meta });
      }
      return Response.json({ ok: true, data: { page, items: [{ ...item, replyEmail: command.payload.replyEmail }] }, meta });
    },
  }));
  expect(await market.publishMarketListing(command, { expectedCookieIdentity: { sessionId: "session-1", contextId: "ctx-1" } }))
    .toEqual({ ok: true, data: { id: item.id }, meta });
  expect(await market.listMarketListings({ market: "mine" })).toEqual({
    ok: false, error: { code: "INVALID_RESPONSE", delivery: "unknown", status: 200 },
  });
});

test("contact is a fenced POST with no automatic retry and only returns the reply address", async () => {
  const command = { operationId: "reveal-1", payload: { expectedContextId: "ctx-1" } };
  const contact = { replyEmail: "studio@example.test" };
  let calls = 0;
  const market = createMarketClient(createApiClient({
    baseUrl: "/api/v1", getSession: () => null, getLocale: () => "en",
    getExpectedCookieIdentity: () => ({ sessionId: "session-1", contextId: "ctx-1" }),
    fetch: async (url, init) => {
      calls++;
      expect(init.method).toBe("POST");
      expect(url).toBe("/api/v1/market/listings/ad-1/contact");
      const headers = new Headers(init.headers);
      expect(headers.get(expectedContextHeader)).toBe(command.payload.expectedContextId);
      expect(headers.get(operationIdHeader)).toBe(command.operationId);
      expect(JSON.parse(String(init.body))).toEqual(command);
      if (calls === 1) throw new Error("disconnected");
      const data = calls === 2 ? { ...contact, authorId: "private" } : contact;
      return Response.json({ ok: true, data, meta });
    },
  }));
  expect(await market.revealMarketContact("ad-1", command)).toEqual({
    ok: false, error: { code: "NETWORK_ERROR", delivery: "unknown" },
  });
  expect(calls).toBe(1);
  expect(await market.revealMarketContact("ad-1", command)).toEqual({
    ok: false, error: { code: "INVALID_RESPONSE", delivery: "unknown", status: 200 },
  });
  expect(await market.revealMarketContact("ad-1", command)).toEqual({ ok: true, data: contact, meta });
});
