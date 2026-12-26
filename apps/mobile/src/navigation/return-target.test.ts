import { beforeEach, expect, test } from "bun:test";
import type { DeviceSession } from "../session";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { keepTarget, keptLink, rememberedRoutes, takeTarget, type Place } from "./return-target";

const session = (accountId: string, role: string | null = "foreman") =>
  ({ accountId, setup: "complete", activeContext: role && { role } }) as unknown as DeviceSession;
const schedule: Place = { root: "f", segments: ["f", "jobs", "[jobId]", "schedule"], params: { jobId: "job-1" } };
const link: Place = { root: "l/[opaque]", segments: ["l", "[opaque]"], params: { opaque: "token" } };
const unknown = { accountId: null };
const minute = 60_000;

beforeEach(() => { takeTarget(session("nobody")); });

test("the wanted page is given back once, by the app's own route names", () => {
  keepTarget(schedule, unknown);
  expect(takeTarget(session("ana"))).toEqual({ pathname: "/f/jobs/[jobId]/schedule", params: { jobId: "job-1" } });
  expect(takeTarget(session("ana"))).toBeNull();
});

test("pages nobody should return to, and ids that would climb the path, are not kept", () => {
  for (const root of ["index", "setup", "confirm", "(sheets)", "(modals)", "(signed-out)", "help", "market", "display"]) {
    keepTarget({ root, segments: [root], params: {} }, unknown);
    expect([root, takeTarget(session("ana"))]).toEqual([root, null]);
  }
  for (const jobId of ["..", ".", "", "a/b", "%2e%2e", "x".repeat(257), undefined, ["a", "b"]]) {
    keepTarget({ ...schedule, params: { jobId } }, unknown);
    expect(takeTarget(session("ana"))).toBeNull();
  }
});

test("only the query a page needs to show the same record comes back, and only as an id", () => {
  const visit = (params: Record<string, unknown>): Place => ({ root: "f", segments: ["f", "jobs", "[jobId]"], params: { jobId: "job-1", ...params } });
  const kept = (place: Place) => { keepTarget(place, unknown); return takeTarget(session("ana"))?.params; };
  expect(kept(visit({ visit: "visit-1", placeId: "villa", fromSwitch: "1", __internal__preview: "1", "#": "top" }))).toEqual({ jobId: "job-1", visit: "visit-1" });
  for (const visitId of [["visit-1", "visit-2"], "../x", "", { a: 1 }]) expect(kept(visit({ visit: visitId }))).toEqual({ jobId: "job-1" });
  expect(kept({ ...schedule, params: { jobId: "job-1", visit: "visit-1" } })).toEqual({ jobId: "job-1" });
  const notice: Place = { ...link, params: { opaque: "token", notificationId: "notice-1" } };
  expect(kept(notice)).toEqual({ opaque: "token" });
});

test("a step that acts on a draft as it opens is not returned to, nor the page wanted before it", () => {
  for (const segments of [["c", "request", "place"], ["c", "request", "review"], ["c", "sessions", "[listingId]", "book"]]) {
    keepTarget({ root: "c", segments: ["c", "places"], params: {} }, unknown);
    keepTarget({ root: "c", segments, params: { placeId: "villa", listingId: "listing-1" } }, unknown);
    expect(takeTarget(session("ana", "customer"))).toBeNull();
  }
});

test("every page with a rule of its own exists", () => {
  const app = join(import.meta.dir, "../app");
  for (const route of rememberedRoutes) expect([route, existsSync(join(app, `${route}.tsx`)) || existsSync(join(app, route, "index.tsx"))]).toEqual([route, true]);
});

test("a page whose owner cannot be known is not kept, but a link is", () => {
  keepTarget(schedule, { accountId: null, linksOnly: true });
  expect(takeTarget(session("ana"))).toBeNull();
  keepTarget(link, { accountId: null, linksOnly: true });
  expect(takeTarget(session("ana"))).not.toBeNull();
});

test("a page is forgotten after 30 minutes and replaced by a newer one", () => {
  keepTarget(schedule, unknown, 0);
  expect(takeTarget(session("ana"), 30 * minute)).toBeNull();
  keepTarget(link, unknown, 0);
  expect(keptLink(30 * minute - 1)).toBe("update");
  expect(keptLink(30 * minute)).toBeUndefined();
  keepTarget(schedule, unknown, 0);
  expect(keptLink(0)).toBeUndefined();
  expect(takeTarget(session("ana"), 30 * minute - 1)).not.toBeNull();
});

test("another account or a role without access does not get the page, but may try a link", () => {
  keepTarget(schedule, { accountId: "ana" });
  expect(takeTarget(session("ben"))).toBeNull();
  keepTarget(schedule, { accountId: "ana" });
  expect(takeTarget(session("ana", "customer"))).toBeNull();
  keepTarget(link, { accountId: "ana" });
  expect(takeTarget(session("ben", null))).toEqual({ pathname: "/l/[opaque]", params: { opaque: "token" } });
});

test("signing out drops the page left behind and an earlier one, and keeps a link", () => {
  keepTarget(schedule, { accountId: "ana" });
  keepTarget({ root: "you", segments: ["you"], params: {} }, { accountId: "ana", linksOnly: true });
  expect(takeTarget(session("ana"))).toBeNull();
  keepTarget({ root: "invite/[opaque]", segments: ["invite", "[opaque]"], params: { opaque: "token" } }, { accountId: "ana", linksOnly: true });
  expect(keptLink()).toBe("invite");
  keepTarget({ root: "you", segments: ["you"], params: {} }, { accountId: "ana", linksOnly: true });
  expect(takeTarget(session("ben"))).not.toBeNull();
});
