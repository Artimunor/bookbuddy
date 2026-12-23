import { expect, test } from "bun:test";
import { idSchemaFor, jobDetailSchema } from "@plannearby/api-contract";
import { testRepository } from "../../repository/sqlite.test-kit";
import { followedVisitId, hubManage, hubPrimary, hubRecords, inboxPath, messagesPath, requestAgainDraft, showVisitRow, type Job } from "./hub";

const at = Date.UTC(2026, 10, 23, 7, 14);
const visit = { visitId: idSchemaFor<"visit">().parse("visit-1"), window: { startsAt: at + 86_400_000, endsAt: at + 90_000_000 } };

function job(overrides: Record<string, unknown> = {}): Job {
  const detail = jobDetailSchema.parse({ audience: "customer", job: {
    view: "whole", jobId: "job-1", reference: "BB-1042", title: "Terrace door", siteZone: "Europe/Madrid",
    place: { placeId: "villa-mar", alias: "Villa Mar" }, state: "open", journey: { step: "booked", cancelled: false, complete: false },
    nextVisit: null, finalAt: null, providerName: "Reformas Ruiz", nextStep: null, live: false, revision: 1, hasTodayView: false, quote: null,
    foremanName: null, chatThreadId: null, change: null, openCase: null, bill: null, attachmentIds: [],
    history: { items: [], page: { cursor: null, hasMore: false } }, ...overrides,
  } });
  if (detail.audience !== "customer" || detail.job.view !== "whole") throw new Error("Invalid fixture");
  return detail.job;
}
const step = (kind: string) => ({ nextStep: { kind, recordId: null, at: null, waitingOn: null } });
const completion = (state: string, canSignOff = false) => ({ completion: { completionId: "completion-1", state, canSignOff } });
const bill = { billId: "bill-1", total: { minor: 24000, currency: "EUR" }, status: "due" };

test("a response without any optional field shows no record and no manage action", () => {
  const bare = job({ providerName: null, nextStep: { kind: "wait_for_quote", recordId: null, at: null, waitingOn: null } });
  expect(hubRecords(bare, hubPrimary(bare))).toEqual([]);
  expect(hubManage(bare)).toEqual({ report: null, cancel: null, requestAgain: false });
  expect(messagesPath(bare)).toBeNull();
  expect(showVisitRow(bare)).toBe(false);
});

test("messages open the thread, or the inbox for a claimed job that has none yet", () => {
  expect(messagesPath(job({ chatThreadId: "thread-1" }))).toBe("/threads/thread-1");
  expect(messagesPath(job())).toBe(inboxPath);
});

test("a step whose record is missing offers no action instead of a dead end", () => {
  expect(hubPrimary(job(step("see_bill")))).toBeNull();
  expect(hubPrimary(job(step("open_case")))).toBeNull();
  expect(hubPrimary(job(step("review_change")))).toBeNull();
  expect(hubPrimary(job({ ...step("see_bill"), bill }))).toEqual({ label: "seeBill", path: "/c/jobs/job-1/bill" });
  expect(hubPrimary(job({ ...step("open_case"), openCase: { caseId: "case-1", state: "open" } }))).toEqual({ label: "openCase", path: "/c/jobs/job-1/case/case-1" });
});

test("sign off is offered only to someone who can sign, others review the work", () => {
  expect(hubPrimary(job({ ...step("sign_off"), ...completion("submitted", true) }))?.label).toBe("signOff");
  expect(hubPrimary(job({ ...step("sign_off"), ...completion("submitted") }))?.label).toBe("reviewCompletion");
  expect(hubPrimary(job(step("sign_off")))?.label).toBe("signOff");
});

test("a cancelled job offers no primary action", () => {
  expect(hubPrimary(job({ ...step("sign_off"), journey: { step: "booked", cancelled: true, complete: false } }))).toBeNull();
});

test("records list only what the response carries, in the designed order", () => {
  const full = job({
    chatThreadId: "thread-1", change: { versionId: "change-1", state: "approved", delta: { minor: 1000, currency: "EUR" } }, bill,
    ...completion("signed_off"), cases: [{ caseId: "case-2", reference: "BB-C2", state: "open" }, { caseId: "case-1", reference: "BB-C1", state: "closed" }],
    rating: "submitted",
  });
  expect(hubRecords(full, null).map(record => record.path)).toEqual([
    "/threads/thread-1", "/c/jobs/job-1/change/change-1", "/c/jobs/job-1/completion", "/c/jobs/job-1/bill",
    "/c/jobs/job-1/case/case-2", "/c/jobs/job-1/case/case-1", "/c/jobs/job-1/rating",
  ]);
});

test("an open rating is not repeated when it is already the primary action", () => {
  const rateable = job({ ...step("rate_job"), rating: "open" });
  expect(hubRecords(rateable, hubPrimary(rateable)).some(record => record.kind === "rating")).toBe(false);
  expect(hubRecords(job({ rating: "open" }), null).some(record => record.kind === "rating")).toBe(true);
});

test("report needs the server's canReport, cancel needs an open claimed job with a booked visit, request again needs the request text", () => {
  const booked = { nextVisit: visit };
  expect(hubManage(job(booked))).toEqual({ report: null, cancel: "/c/jobs/job-1/cancel?visitId=visit-1", requestAgain: false });
  expect(hubManage(job({ ...booked, ...completion("signed_off") })).report).toBeNull();
  expect(hubManage(job({ ...booked, ...completion("signed_off"), canReport: true, requestText: { text: "Fix it", language: null } })))
    .toEqual({ report: "/c/jobs/job-1/case/new", cancel: "/c/jobs/job-1/cancel?visitId=visit-1", requestAgain: true });
  expect(hubManage(job({ ...booked, state: "closed", ...completion("signed_off") })).cancel).toBeNull();
  expect(hubManage(job({ ...booked, state: "cancelled", journey: { step: "booked", cancelled: true, complete: false } })).cancel).toBeNull();
  expect(hubManage(job({ ...booked, providerName: null })).cancel).toBeNull();
  expect(hubManage(job()).cancel).toBeNull();
});

test("the live view follows the visit whose trip is open, also when it is no longer the next one", () => {
  const late = { ...visit, visitId: "visit-late" };
  expect(followedVisitId(job({ tripVisit: late, hasTodayView: true }))).toBe(late.visitId as never);
  expect(followedVisitId(job({ tripVisit: late, nextVisit: visit, hasTodayView: true }))).toBe(late.visitId as never);
  expect(followedVisitId(job({ nextVisit: visit, hasTodayView: true, todayVisitId: visit.visitId }))).toBe(visit.visitId);
  expect(followedVisitId(job({ nextVisit: visit }))).toBeUndefined();
  // Today's visit is finished and the next one is weeks away.
  expect(followedVisitId(job({ nextVisit: visit, hasTodayView: true, todayVisitId: "visit-done" as never }))).toBeUndefined();
});

test("request again carries the words and the place and nothing else", () => {
  const draft = requestAgainDraft({ text: "The door sticks", language: null }, "villa-mar");
  expect(draft).toMatchObject({ step: "describe", description: "The door sticks", language: "", placeId: "villa-mar" });
  expect(draft).toMatchObject({ arrivalContactName: "", safeNote: "", attachments: [], pendingOperation: null });
  expect(draft.mediaStages).toBeUndefined();
  expect(draft.mediaPlaceId).toBeUndefined();
  expect(requestAgainDraft({ text: "Puerta", language: "es" }, "p").language).toBe("es");
});

test("saving it under a new id leaves the customer's other request draft untouched", async () => {
  const { repository } = await testRepository();
  const existing = { ...requestAgainDraft({ text: "Half-typed", language: null }, "other"), arrivalContactName: "Ana", safeNote: "Gate code is on the fob" };
  await repository.saveDraft("request:first", existing);
  await repository.saveDraft("request:second", requestAgainDraft({ text: "The door sticks", language: "en" }, "villa-mar"));
  expect((await repository.getDraft("request:first"))?.value).toEqual(existing);
  const saved = (await repository.getDraft<typeof existing>("request:second"))?.value;
  expect(saved).toMatchObject({ description: "The door sticks", placeId: "villa-mar", arrivalContactName: "", safeNote: "" });
});
