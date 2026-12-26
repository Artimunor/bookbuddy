import { beforeEach, expect, test } from "bun:test";
import type { DeviceSession } from "../session";
import { keepTarget, keptLink, takeTarget, type Place } from "./return-target";

const session = (accountId: string, role: string | null = "foreman") =>
  ({ accountId, setup: "complete", activeContext: role && { role } }) as unknown as DeviceSession;
const schedule: Place = { root: "f", segments: ["f", "jobs", "[jobId]", "schedule"], params: { jobId: "job-1", week: "2026-12-28" } };
const link: Place = { root: "l/[opaque]", segments: ["l", "[opaque]"], params: { opaque: "token" } };
const unknown = { accountId: null };
const minute = 60_000;

beforeEach(() => { takeTarget(session("nobody")); });

test("the wanted page is given back once, by the app's own route names", () => {
  keepTarget(schedule, unknown);
  expect(takeTarget(session("ana"))).toEqual({ pathname: "/f/jobs/[jobId]/schedule", params: { jobId: "job-1", week: "2026-12-28" } });
  expect(takeTarget(session("ana"))).toBeNull();
});

test("pages nobody should return to, and ids that would climb the path, are not kept", () => {
  for (const root of ["index", "setup", "confirm", "(sheets)", "(modals)", "(signed-out)", "help", "market", "display"]) {
    keepTarget({ root, segments: [root], params: {} }, unknown);
    expect([root, takeTarget(session("ana"))]).toEqual([root, null]);
  }
  for (const jobId of ["..", ".", "", undefined, ["a", "b"]]) {
    keepTarget({ ...schedule, params: { jobId } }, unknown);
    expect(takeTarget(session("ana"))).toBeNull();
  }
});

test("the router's own parameters are left out", () => {
  keepTarget({ ...schedule, params: { jobId: "job-1", __internal__preview: "1", "#": "top", odd: { a: 1 } } }, unknown);
  expect(takeTarget(session("ana"))?.params).toEqual({ jobId: "job-1" });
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
  keepTarget({ root: "you", segments: ["you"], params: {} }, { accountId: "ana", left: true });
  expect(takeTarget(session("ana"))).toBeNull();
  keepTarget({ root: "invite/[opaque]", segments: ["invite", "[opaque]"], params: { opaque: "token" } }, { accountId: "ana", left: true });
  expect(keptLink()).toBe("invite");
  keepTarget({ root: "you", segments: ["you"], params: {} }, { accountId: "ana", left: true });
  expect(takeTarget(session("ben"))).not.toBeNull();
});
