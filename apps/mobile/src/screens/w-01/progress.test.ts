import { expect, test } from "bun:test";
import { VISIT_TRIP_LEAD_MS } from "@plannearby/domain";
import { nowProgress, urgentShift } from "./progress";

const bookedWindow = { startsAt: 100 * 3_600_000, endsAt: 101 * 3_600_000 };
const opens = bookedWindow.startsAt - VISIT_TRIP_LEAD_MS;
const attendance = { arrival: null, departure: null };
const shift = (patch: object = {}) => ({ state: "confirmed", bookedWindow, estimate: null, attendance, ...patch });

test("the worker's Now reads confirmed before setting off and on the way after, whatever is shared", () => {
  expect(nowProgress(shift())).toBe(0);
  expect(nowProgress(shift({ estimate: { at: opens } }))).toBe(1);
  expect(nowProgress(null)).toBe(0);
});

test("a tap from before the trip opened does not put the worker on the way", () => {
  expect(nowProgress(shift({ estimate: { at: opens - 1 } }))).toBe(0);
});

test("a check-in moves the visit on, and a lost assignment falls back to confirmed", () => {
  const estimate = { at: opens };
  expect(nowProgress(shift({ estimate, attendance: { arrival: { actualAt: 5 }, departure: null } }))).toBe(2);
  expect(nowProgress(shift({ estimate, state: "dropped" }))).toBe(0);
});

test("a shift nobody checked into does not hide a later shift that has started or that the worker set off for", () => {
  const missed = { nextAction: "check_in", shift: { endsAt: 100 }, id: "missed" };
  const started = { nextAction: "check_in", shift: { endsAt: 400 }, id: "started" };
  const later = { nextAction: "view_shift", shift: { endsAt: 500 }, id: "later" };
  expect(urgentShift([missed, started, later], 200)?.id).toBe("started");
  expect(urgentShift([missed, later], 200)?.id).toBe("missed");
  expect(urgentShift([later], 200)).toBeUndefined();
});
