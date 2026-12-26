import { expect, test } from "bun:test";
import { calendarVisit, leadVisit, manageActions, nextAction, records, visitTimesPath, type WholeJob } from "./hub";

const base = {
  jobId: "job-1", reference: "BB-1", title: "plumbing", siteZone: "Europe/Madrid", providerName: "Acme", state: "open",
  journey: { step: "booked", cancelled: false, complete: false }, place: { placeId: "place-1", alias: "Home" },
  nextVisit: null, finalAt: null, live: false, nextStep: null, quote: null, change: null, openCase: null, bill: null,
  chatThreadId: null, foremanName: "Sam", hasTodayView: false, attachmentIds: [], revision: 1,
  history: { items: [], page: { cursor: null, hasMore: false } },
} as unknown as WholeJob;
const withJob = (patch: Record<string, unknown>) => ({ ...base, ...patch }) as WholeJob;
const full = {
  chatThreadId: "thread-1",
  quote: { versionId: "quote-1", version: 1, total: { minor: 100, currency: "EUR" }, state: "approved" },
  change: { versionId: "change-1", state: "issued", delta: { minor: 5, currency: "EUR" } },
  completion: { completionId: "completion-1", state: "signed_off", canSignOff: false },
  bill: { billId: "bill-1", total: { minor: 100, currency: "EUR" }, status: "paid" },
  cases: [{ caseId: "case-1", reference: "BB-C1", state: "closed" }],
  rating: "submitted",
};

test("a response without any optional field shows only what the job card proves", () => {
  expect(records(withJob({ providerName: null, siteZone: null }))).toEqual([]);
  expect(records(base).map((row) => row.kind)).toEqual(["messages"]);
  expect(manageActions(base, false)).toEqual({ cancel: null, reportProblem: null, requestAgain: null });
  expect(nextAction(base)).toBeNull();
});

test("closed and cancelled jobs keep every record", () => {
  const kinds = ["messages", "quote", "change", "completion", "bill", "case", "rating"];
  for (const patch of [{ state: "closed" }, { state: "cancelled", journey: { step: "booked", cancelled: true, complete: false } }]) {
    expect(records(withJob({ ...full, ...patch })).map((row) => row.kind)).toEqual(kinds);
  }
});

test("cancelling needs an open, claimed job with a booked visit; reporting needs canReport", () => {
  const booked = { nextVisit: { visitId: "visit-1", window: { startsAt: 1, endsAt: 2 } } };
  expect(manageActions(withJob(booked), false).cancel).toBe("/portal/jobs/job-1/cancel?visit=visit-1");
  expect(manageActions(withJob({ ...booked, journey: { step: "booked", cancelled: true, complete: false } }), false).cancel).toBeNull();
  expect(manageActions(base, false).cancel).toBeNull();
  expect(manageActions(withJob({ ...booked, state: "closed" }), false).cancel).toBeNull();
  expect(manageActions(withJob({ ...booked, state: "cancelled" }), false).cancel).toBeNull();
  expect(manageActions(withJob({ ...booked, providerName: null, siteZone: null }), false).cancel).toBeNull();
  expect(manageActions(withJob(full), false).reportProblem).toBeNull();
  expect(manageActions(withJob({ ...full, canReport: true }), false).reportProblem).toBe("/portal/jobs/job-1/cases/new");
});

test("cancelling is offered only until the visit's booked start and only while its work has not begun", () => {
  const nextVisit = { visitId: "visit-1", window: { startsAt: 1, endsAt: 2 } };
  const cancel = (visit: object | undefined, started: boolean) => manageActions(withJob({ nextVisit, visit }), started).cancel;
  const visit = (visitId: string, status: string) => ({ visitId, status, step: null, arrivalWindow: null, source: null });
  const path = "/portal/jobs/job-1/cancel?visit=visit-1";
  expect(cancel(undefined, false)).toBe(path);
  expect(cancel(undefined, true)).toBeNull();
  expect(cancel(visit("visit-1", "on_the_way"), false)).toBe(path);
  expect(cancel(visit("visit-1", "on_the_way"), true)).toBeNull();
  expect(cancel(visit("visit-1", "working"), false)).toBeNull();
  expect(cancel(visit("visit-0", "finished"), false)).toBe(path);
});

test("request again carries only the words, the place and the language the words were written in", () => {
  const job = withJob({ requestText: { text: "Leaking tap", language: null }, attachmentIds: ["media-1"] });
  expect(manageActions(job, false).requestAgain).toEqual({ requestAgain: { text: "Leaking tap", placeId: "place-1", language: null } });
  const written = withJob({ requestText: { text: "Grifo roto", language: "es" } });
  expect(manageActions(written, false).requestAgain).toEqual({ requestAgain: { text: "Grifo roto", placeId: "place-1", language: "es" } });
});

test("a legacy claimed job without a thread id opens the inbox", () => {
  expect(records(base)[0]).toEqual({ kind: "messages", to: "/portal/messages" });
  expect(records(withJob({ chatThreadId: "thread-9" }))[0]).toEqual({ kind: "messages", to: "/portal/messages/thread-9" });
});

test("the next action follows the server's step and needs its record where the link does", () => {
  const step = (kind: string) => withJob({ ...full, nextStep: { kind, recordId: null, at: null, waitingOn: null } });
  expect(nextAction(step("sign_off"))).toEqual({ id: "reviewCompletion", to: "/portal/jobs/job-1/completion" });
  expect(nextAction(withJob({ nextStep: { kind: "pick_window", recordId: "window-2", at: null, waitingOn: null } }))?.to).toBe("/portal/jobs/job-1/windows?window=window-2");
  expect(nextAction(step("see_bill"))?.to).toBe("/portal/jobs/job-1/bill");
  expect(nextAction(step("review_change"))?.to).toBe("/portal/jobs/job-1/change/change-1");
  expect(nextAction(withJob({ rating: "open", nextStep: { kind: "rate_job", recordId: null, at: null, waitingOn: null } }))?.to).toBe("/portal/jobs/job-1/rating");
  expect(nextAction(withJob({ ...full, rating: "submitted", nextStep: { kind: "rate_job", recordId: null, at: null, waitingOn: null } }))).toBeNull();
  expect(nextAction(withJob({ nextStep: { kind: "review_change", recordId: null, at: null, waitingOn: null } }))).toBeNull();
  expect(nextAction(withJob({ ...full, journey: { step: "booked", cancelled: true, complete: false }, nextStep: { kind: "sign_off", recordId: null, at: null, waitingOn: null } }))).toBeNull();
  expect(nextAction(withJob({ cases: [{ caseId: "case-2", reference: "BB-C2", state: "awaiting_plan" }], nextStep: { kind: "open_case", recordId: null, at: null, waitingOn: null } }))?.to)
    .toBe("/portal/jobs/job-1/cases/case-2");
});

test("the visit times page, and with it contract withdrawal, stays reachable from the approval until after the job", () => {
  const path = "/portal/jobs/job-1/windows";
  const nextVisit = { visitId: "visit-1", window: { startsAt: 1, endsAt: 2 } };
  expect(visitTimesPath(withJob({ nextVisit }))).toBe(path);
  expect(visitTimesPath(withJob({ quote: full.quote }))).toBe(path);
  expect(visitTimesPath(withJob({ ...full, state: "closed" }))).toBe(path);
  const cancelled = { state: "cancelled", journey: { step: "booked", cancelled: true, complete: false } };
  expect(visitTimesPath(withJob({ ...full, ...cancelled }))).toBe(path);
  expect(visitTimesPath(withJob({ ...cancelled, nextVisit }))).toBeNull();
  expect(visitTimesPath(withJob({ quote: { ...full.quote, state: "issued" } }))).toBeNull();
  expect(visitTimesPath(base)).toBeNull();
});

test("the calendar offers only a future visit on an open job", () => {
  const visit = { visitId: "visit-1", window: { startsAt: 2_000, endsAt: 3_000 } };
  expect(calendarVisit(withJob({ nextVisit: visit }), 1_000)).toEqual({ visitId: "visit-1", startsAt: 2_000, endsAt: 3_000 });
  expect(calendarVisit(withJob({ nextVisit: visit }), 2_000)).toBeNull();
  expect(calendarVisit(withJob({ nextVisit: visit, state: "cancelled" }), 1_000)).toBeNull();
  expect(calendarVisit(base, 1_000)).toBeNull();
});

test("a visit leads the job page while it is live or still ahead, and gives way once it is over", () => {
  const booked = { visitId: "visit-1", window: { startsAt: 1_000, endsAt: 2_000 } };
  const visit = (status: string | null, source: object | null = null) => ({ visitId: "visit-1", status, step: null, arrivalWindow: null, source });
  const step = (kind: string) => ({ nextStep: { kind, recordId: null, at: null, waitingOn: null } });
  const quote = { quote: full.quote, ...step("review_quote") };
  const leads = (patch: Record<string, unknown>, now: number) => leadVisit(withJob({ todayVisitId: "visit-1", ...patch }), now) !== null;

  expect(leads({ ...quote, visit: visit("working") }, 9_000)).toBe(true);
  expect(leads({ ...quote, visit: visit(null, { at: 1, sharedByName: "Mateo" }) }, 9_000)).toBe(true);
  expect(leads({ ...quote, visit: visit(null), tripVisit: booked }, 1_500)).toBe(true);
  expect(leads({ ...quote, visit: visit(null), tripVisit: booked }, 2_000)).toBe(false);
  expect(leads({ ...quote, visit: visit("confirmed") }, 1_500)).toBe(false);
  expect(leads({ ...step("visit"), visit: visit(null), tripVisit: booked }, 2_000)).toBe(true);

  expect(leads({ ...step("wait_for_windows"), visit: visit("finished") }, 9_000)).toBe(true);
  expect(leads({ ...step("sign_off"), visit: visit("finished") }, 9_000)).toBe(false);
  expect(leads({ completion: full.completion, visit: visit("finished") }, 9_000)).toBe(false);
  expect(leads({ nextVisit: { visitId: "visit-2", window: { startsAt: 99_000, endsAt: 99_500 } }, visit: visit("finished") }, 9_000)).toBe(false);
});
