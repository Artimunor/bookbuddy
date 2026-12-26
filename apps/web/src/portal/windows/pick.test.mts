import { expect, test } from "bun:test";
import type { JobWindows } from "@plannearby/api-contract";
import { otherVisits, pickVisit, replyDeadlines, visitExit } from "./pick";

type Offer = JobWindows["visits"][number]["offeredWindows"][number];
const offer = (id: string, expiresAt = 1, confirmationMode: Offer["confirmationMode"] = "booking") => ({ id, expiresAt, confirmationMode }) as unknown as Offer;
const visit = (id: string, booked: string | null, offeredWindows: Offer[]) => ({ id, state: booked ? "booked" : "planned", bookedWindow: booked ? { id: booked } : null, offeredWindows });
const data = { visits: [visit("first", null, [offer("a")]), visit("second", "booked", [offer("c")])] } as unknown as JobWindows;
const picked = (visitId: string | null, windowId: string | null) => {
  const { visit, gone } = pickVisit(data, visitId, windowId);
  return [visit?.id ?? null, gone];
};

test("a proposal link opens the visit its window belongs to, on offer or booked by now", () => {
  expect(picked(null, "c")).toEqual(["second", false]);
  expect(picked(null, "booked")).toEqual(["second", false]);
});

test("a linked window that is gone opens no other visit", () => {
  expect(picked(null, "expired")).toEqual([null, true]);
});

test("the visit already open stays after its linked window is gone, and a plain address takes the default", () => {
  expect(picked("second", "expired")).toEqual(["second", false]);
  expect(picked(null, null)).toEqual(["first", false]);
});

test("a link is not called gone before the visits have loaded", () => {
  expect(pickVisit(null, null, "c")).toEqual({ visit: null, gone: false });
});

test("a deadline is given only for windows the reader can confirm", () => {
  expect(replyDeadlines([offer("a", 5, null), offer("b", 5, null)])).toEqual({ shared: null, each: new Map() });
  expect(replyDeadlines([offer("a", 5), offer("b", 5), offer("c", 9, null)])).toEqual({ shared: 5, each: new Map() });
  expect(replyDeadlines([offer("a", 5), offer("b", 9), offer("c", 7, null)])).toEqual({ shared: null, each: new Map([["a", 5], ["b", 9]]) });
});

test("a visit that cannot be moved or cancelled links to neither, but the way to withdrawal stays", () => {
  const started = { actions: { canCancelFeeFree: false, canRequestReschedule: false } } as unknown as JobWindows["visits"][number];
  const requested = { actions: { canCancelFeeFree: true, canRequestReschedule: false } } as unknown as JobWindows["visits"][number];
  expect(visitExit(requested, true)).toBe("manage");
  expect(visitExit(started, true)).toBe("withdrawal");
  expect(visitExit(null, true)).toBe("withdrawal");
  expect(visitExit(started, false)).toBeNull();
});

test("with one visit under way, the job's other visits that can still be acted on stay reachable", () => {
  const none = { canCancelFeeFree: false, canRequestReschedule: false };
  const visits = [
    { ...visit("today", "w1", []), actions: none },
    { ...visit("tomorrow", "w2", []), actions: { canCancelFeeFree: true, canRequestReschedule: false } },
    { ...visit("proposed", null, [offer("o1")]), actions: none },
    { ...visit("read-only", null, [offer("o2", 1, null)]), actions: none },
    { ...visit("over", "w3", []), actions: none },
  ];
  const job = { visits } as unknown as JobWindows;
  const others = (id: string) => otherVisits(job, job.visits.find(item => item.id === id)!).map(item => item.id as string);
  expect(others("today")).toEqual(["tomorrow", "proposed"]);
  expect(others("tomorrow")).toEqual(["proposed"]);
  expect(otherVisits(job, null)).toEqual([]);
});
