import { accountIdSchema, activeContextSchema, publishMarketListingRoute, removeMarketListingRoute, revealMarketContactRoute } from "@plannearby/api-contract";
import { expect, test } from "bun:test";
import { RequestBook, remoteRequestKey } from "../../api/requests";
import { contactFailure, marketAccess, marketDenial } from "./access";
import { queryFor } from "./query";

const accountId = accountIdSchema.parse("account");
const activeContext = activeContextSchema.parse({ contextId: "admin", role: "provider_admin", businessId: "team", businessName: "Studio" });
const session = { sessionId: "session", accountId, activeContext, expiresAt: 1234, setup: "complete" as const };
const repo = { scope: { accountId, contextId: activeContext.contextId }, isActive: true };

test("guests can page both markets without a repository but cannot request My ads or run commands", () => {
  const guest = marketAccess(null, null, 0);
  if (typeof guest === "string") throw new Error("Guest redirected");
  const requests = new RequestBook(false);
  expect(guest.member).toBeNull();
  expect(requests.allows(guest.route.auth, null)).toBe(true);
  const search = { q: "Pilates", countryCode: "US", cityId: "4990729", radiusKm: 12 };
  for (const market of ["work", "workers"] as const) {
    for (const kind of ["all", "individual", "team"] as const) {
      const query = queryFor(market, kind, search);
      const first = remoteRequestKey(guest.route, { query });
      const next = remoteRequestKey(guest.route, { query: { ...query, cursor: "next" } });
      expect(first).not.toBeNull();
      expect(next).not.toBeNull();
      expect(next).not.toBe(first);
    }
  }
  expect(remoteRequestKey(guest.route, { query: { market: "mine" } })).toBeNull();
  for (const route of [publishMarketListingRoute, removeMarketListingRoute, revealMarketContactRoute]) {
    expect(requests.allows(route.auth, repo)).toBe(false);
  }
});

test("member data cannot follow a sign-out, new identity, role or visibility change", () => {
  const access = marketAccess(session, repo, 0);
  if (typeof access === "string" || !access.member) throw new Error("Expected member access");
  expect(access.member.teamName).toBe("Studio");
  expect(new RequestBook(false).allows(access.route.auth, repo)).toBe(false);
  const worker = { ...activeContext, role: "worker" as const };
  const workerAccess = marketAccess({ ...session, activeContext: worker }, repo, 0);
  if (typeof workerAccess === "string" || !workerAccess.member) throw new Error("Expected worker access");
  expect(workerAccess.member.teamName).toBeUndefined();
  const changed = [
    marketAccess(null, repo, 0),
    marketAccess({ ...session, sessionId: "new" }, repo, 0),
    workerAccess,
    marketAccess(session, repo, 1),
  ];
  for (const other of changed) {
    if (typeof other === "string") throw new Error("Unexpected redirect");
    expect(other.key).not.toBe(access.key);
  }
});

test("a signed-in user still needs setup and an active matching repository", () => {
  expect(marketAccess({ ...session, setup: "required" }, null, 0)).toBe("/setup");
  expect(marketAccess({ ...session, activeContext: null }, repo, 0)).toBe("/help");
  expect(marketAccess(session, null, 0)).toBe("/help");
  expect(marketAccess(session, { ...repo, isActive: false }, 0)).toBe("/help");
  expect(marketAccess(session, { ...repo, scope: { ...repo.scope, accountId: "another" } }, 0)).toBe("/help");
  expect(marketAccess(session, { ...repo, scope: { ...repo.scope, contextId: "another" } }, 0)).toBe("/help");
});

test("a hidden ad is distinct from a stale session or an untrusted denial", () => {
  expect(marketDenial({ code: "NOT_FOUND" })).toBe("missing");
  expect(marketDenial({ code: "CONFLICT", current: { kind: "session_changed" } })).toBe("denied");
  expect(marketDenial({ code: "UNAUTHENTICATED" })).toBe("denied");
  for (const status of [401, 403, 404]) {
    expect(marketDenial({ code: "INVALID_RESPONSE", delivery: "unknown", status })).toBe("denied");
  }
});

test("a transient failure on the next page does not invalidate already visible ads", () => {
  expect(marketDenial({ code: "NETWORK_ERROR", delivery: "unknown" })).toBeNull();
  expect(marketDenial({ code: "UNAVAILABLE" })).toBeNull();
  expect(marketDenial({ code: "INVALID_RESPONSE", delivery: "unknown", status: 503 })).toBeNull();
});

test("a contact limit never offers an immediate retry, including an unparseable 429", () => {
  expect(contactFailure({ code: "RATE_LIMITED" })).toBe("limited");
  expect(contactFailure({ code: "INVALID_RESPONSE", delivery: "unknown", status: 429 })).toBe("limited");
  expect(contactFailure({ code: "NETWORK_ERROR", delivery: "unknown" })).toBe("retry");
  expect(contactFailure({ code: "NOT_FOUND" })).toBe("missing");
  expect(contactFailure({ code: "UNAUTHENTICATED" })).toBe("denied");
});
