import { expect, test } from "bun:test";
import { getHomeRoute, getJobRoute, getJobsRoute, notificationsRoute } from "../src";

const journey = { step: "requested", cancelled: false, complete: false };
const card = {
  jobId: "job-1", reference: "BB-1042", title: "Leaking tap", siteZone: "Lisbon", journey, state: "closed",
  place: { placeId: "place-1", alias: "Home" }, nextVisit: null, finalAt: null, providerName: null, nextStep: null, live: false,
};
const page = { cursor: null, hasMore: false };
// What an API from before the job hub records sends: none of the optional fields.
const oldWhole = {
  audience: "customer",
  job: {
    ...card, view: "whole", revision: 3, hasTodayView: false, quote: null, foremanName: null, chatThreadId: null,
    attachmentIds: [], change: null, openCase: null, bill: null, history: { items: [], page },
  },
};

test("a job from an API that predates the hub records still parses, with the records absent", () => {
  const parsed = getJobRoute.output.parse(oldWhole);
  if (parsed.audience !== "customer" || parsed.job.view !== "whole") throw new Error("expected the customer whole view");
  expect(parsed.job.completion).toBeUndefined();
  expect(parsed.job.cases).toBeUndefined();
  expect(parsed.job.rating).toBeUndefined();
  expect(parsed.job.requestText).toBeUndefined();
});

test("the customer whole view carries the hub records and bounds the case list", () => {
  const records = {
    completion: { completionId: "completion-1", state: "submitted", canSignOff: true },
    cases: [{ caseId: "case-1", reference: "BB-77", state: "awaiting_plan" }],
    rating: "open", requestText: { text: "The tap drips", language: null },
  };
  const parsed = getJobRoute.output.parse({ ...oldWhole, job: { ...oldWhole.job, ...records } });
  expect(parsed).toMatchObject({ job: records });
  const parse = (job: object) => getJobRoute.output.safeParse({ ...oldWhole, job: { ...oldWhole.job, ...job } }).success;
  expect(parse({ completion: null, rating: null, requestText: null, cases: [] })).toBe(true);
  expect(parse({ cases: Array.from({ length: 21 }, (_, i) => ({ caseId: `case-${i}`, reference: "BB-1", state: "open" })) })).toBe(false);
  expect(parse({ rating: "late" })).toBe(false);
  expect(parse({ completion: { completionId: "completion-1", state: "submitted" } })).toBe(false);
});

test("home and job lists accept the unread message counts and parse without them", () => {
  const home = { audience: "customer", unreadCount: 2, place: null, liveVisits: [], decisions: [], upcoming: [], recent: [] };
  const jobs = { audience: "customer", unreadCount: 2, page, segment: "active", activeCount: 0, pastCount: 0, items: [], live: null };
  for (const [route, payload] of [[getHomeRoute, home], [getJobsRoute, jobs]] as const) {
    expect(route.output.parse(payload)).not.toHaveProperty("unreadMessages");
    const unreadMessages = { jobs: 1, sessions: 0 };
    expect(route.output.parse({ ...payload, unreadMessages })).toMatchObject({ unreadMessages });
    expect(route.output.safeParse({ ...payload, unreadMessages: { jobs: -1, sessions: 0 } }).success).toBe(false);
  }
});

test("a live visit parses with its place, and without one from an API that predates it", () => {
  const { jobId, reference, title, siteZone, place } = card;
  const live = { jobId, reference, title, siteZone, journey, providerName: "Provider", crewName: null, visit: {
    visitId: "visit-1", window: { startsAt: 1, endsAt: 2 }, step: null, status: "confirmed", arrival: null, nextUpdateAt: null, source: { at: 1, by: null } } };
  const home = (visit: object) => getHomeRoute.output.parse({ audience: "customer", unreadCount: 0, place, liveVisits: [visit], decisions: [], upcoming: [], recent: [] });
  expect(home(live)).not.toHaveProperty("liveVisits.0.place");
  expect(home({ ...live, place })).toMatchObject({ liveVisits: [{ place }] });
});

const legacyRow = { id: "n-1", kind: "quote_ready", linkToken: "token-1", createdAt: 1, readAt: null };

test("an inbox row without a subject still parses, and a subject needs the job it names", () => {
  const parse = (row: object) => notificationsRoute.output.safeParse({ items: [row], page });
  expect(parse(legacyRow).success).toBe(true);
  expect(parse({ ...legacyRow, subject: null }).success).toBe(true);
  expect(parse({ ...legacyRow, subject: { jobId: "job-1", reference: "BB-1042", title: null } }).success).toBe(true);
  expect(parse({ ...legacyRow, subject: { jobId: "job-1", reference: "1042", title: null } }).success).toBe(false);
  expect(parse({ ...legacyRow, body: "message text" }).success).toBe(false);
});

test("the inbox query accepts only the subject include", () => {
  const parse = (query: object) => notificationsRoute.input.safeParse({ query: { contextId: "ctx-1", ...query } }).success;
  expect(parse({})).toBe(true);
  expect(parse({ include: "subject" })).toBe(true);
  expect(parse({ include: "body" })).toBe(false);
});
