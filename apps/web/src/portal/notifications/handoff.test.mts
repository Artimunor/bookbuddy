import { expect, test } from "bun:test";
import { linkOpeningSchema } from "@plannearby/api-contract";
import { customerJobPath, linkProblem, requiresNativeApp, storeCheckedOpening, takeChecked, takeCheckedOpening } from "./handoff";

const shift = {
  id: "shift-1", visitId: "visit-1", job: { id: "job-1", reference: "BB-1001", title: "Door repair" },
  startsAt: 1_000, endsAt: 2_000, siteZone: "Europe/Madrid", placeAlias: "Villa Mar",
  task: "Door repair", skill: "Door fitting", briefingLanguage: "es", state: "planned",
};

test.each(["worker", "foreman", "provider_admin"] as const)("a %s shift notice hands off to the native app", view => {
  const opening = linkOpeningSchema.parse({ kind: "shift", shift: {
    view, shift, holds: [], crewThreadId: null,
    ...(view === "worker" ? { assignment: { id: "assignment-1", source: "ordinary", state: "confirmed", confirmedAt: 0 } }
      : { slots: [], nextAction: null, customerUpdate: { state: "not_shared" } }),
  } });
  expect(requiresNativeApp(opening, true)).toBe(true);
});

test("a visit notice opens that visit's live page", () => {
  const stamp = { at: 0, by: null };
  const opening = linkOpeningSchema.parse({ kind: "job", record: { audience: "customer", job: {
    view: "today", jobId: "job-1", reference: "BB-1001", title: "Door repair", siteZone: "Europe/Madrid",
    journey: { step: "visit", cancelled: false, complete: false }, providerName: "Provider", crewName: null,
    visit: { visitId: "visit-1", window: { startsAt: 1_000, endsAt: 2_000 }, step: null, status: "on_the_way", arrival: null, nextUpdateAt: null, source: stamp },
    nextStep: null, crewNames: [],
  } } });
  if (opening.kind !== "job") throw new Error("Expected a job");
  expect(customerJobPath(opening.record)).toBe("/portal/jobs/job-1/live?visit=visit-1");
});

test.each([
  ["wrong_account", "wrong_account"], ["expired", "link_expired"],
  ["unavailable", "unavailable"], ["removed", "unavailable"], ["pending", "unavailable"],
] as const)("a link closed as %s is explained as %s", (reason, problem) => {
  const opening = linkOpeningSchema.parse({ kind: "unavailable", status: "unavailable", reason, supportReference: null });
  expect(linkProblem(opening)).toBe(problem);
});

test("a record opened from a notification brings the server's clock along, once and only for its own session", () => {
  const opening = linkOpeningSchema.parse({ kind: "unavailable", status: "unavailable", reason: "removed", supportReference: null });
  const store = () => ({ checkedNonce: storeCheckedOpening(opening, "session", "context", 90_000) });
  const state = store();
  expect(takeChecked(state, "session", "context")).toEqual({ opening, serverAhead: 90_000 });
  expect(takeChecked(state, "session", "context")).toBeNull();
  expect(takeChecked(store(), "session", "another")).toBeNull();
  expect(takeCheckedOpening(store(), "session", "context")).toEqual(opening);
});
