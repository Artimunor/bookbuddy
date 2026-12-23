import { expect, test } from "bun:test";
import { VISIT_TRIP_LEAD_MS } from "@plannearby/domain";
import { currentShift, nowProgress } from "./progress";

const bookedWindow = { startsAt: 100 * 3_600_000, endsAt: 101 * 3_600_000 };
const opens = bookedWindow.startsAt - VISIT_TRIP_LEAD_MS;
const attendance = { arrival: null, departure: null, pendingReviewEventIds: [] };
const shift = (patch: object = {}) => ({ state: "confirmed", bookedWindow, estimate: null, attendance, nextAction: null, work: null, ...patch });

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
  expect(nowProgress(shift({ estimate, attendance: { ...attendance, arrival: { actualAt: 5 } } }))).toBe(2);
  expect(nowProgress(shift({ estimate, state: "dropped" }))).toBe(0);
});

const hour = 3_600_000;
const row = (id: string, nextAction: string, startsAt: number, endsAt: number) => ({ id, nextAction, shift: { startsAt, endsAt, siteZone: "Europe/Madrid" } });

test("Now shows the latest shift to check in to or out of, then a briefing, then the first of the day", () => {
  const noon = Date.UTC(2026, 10, 24, 12);
  const missed = row("missed", "check_in", noon - 4 * hour, noon - 2 * hour);
  const forgotten = row("forgotten", "check_out", noon - 4 * hour, noon - hour);
  const started = row("started", "check_in", noon - hour, noon + hour);
  const briefing = row("briefing", "check_briefing", noon + 2 * hour, noon + 3 * hour);
  const later = row("later", "view_shift", noon + 4 * hour, noon + 5 * hour);
  const tomorrow = row("tomorrow", "check_briefing", noon + 20 * hour, noon + 21 * hour);
  const shown = (...rows: ReturnType<typeof row>[]) => currentShift(rows, noon)?.id;
  expect(shown(missed, started, later)).toBe("started");
  expect(shown(forgotten, started, later)).toBe("started");
  expect(shown(forgotten, briefing, later)).toBe("forgotten");
  expect(shown({ ...later, id: "first" }, briefing, tomorrow)).toBe("briefing");
  expect(shown(later, tomorrow)).toBe("later");
  expect(shown(tomorrow)).toBeUndefined();
});

test("a night shift is on Now from the evening before, and stays after midnight while its trip is open", () => {
  // 23:00 to 01:00 in Madrid.
  const night = row("night", "check_out", Date.UTC(2026, 10, 24, 22), Date.UTC(2026, 10, 25));
  expect(currentShift([night], Date.UTC(2026, 10, 24, 23, 30))?.id).toBe("night");
  expect(currentShift([night], night.shift.endsAt + 3 * hour - 1)?.id).toBe("night");
  expect(currentShift([night], night.shift.endsAt + 3 * hour)).toBeUndefined();
  const early = row("early", "check_in", Date.UTC(2026, 10, 25), Date.UTC(2026, 10, 25, 1));
  expect(currentShift([early], early.shift.startsAt - 2 * hour)?.id).toBe("early");
});

test("the worker's Now follows every state of the visit", () => {
  const afterEnd = bookedWindow.endsAt + 60_000;
  const arrived = { ...attendance, arrival: { actualAt: 5 } };
  const review = { ...attendance, pendingReviewEventIds: ["arrival"] };
  expect(nowProgress(shift())).toBe(0); // confirmed
  expect(nowProgress(shift({ estimate: { at: opens - 1 } }))).toBe(0); // early tap
  expect(nowProgress(shift({ estimate: { at: opens } }))).toBe(1); // on the way
  expect(nowProgress(shift({ estimate: { at: afterEnd } }))).toBe(1); // late on the way
  expect(nowProgress(shift({ estimate: { at: opens }, attendance: arrived }))).toBe(2); // checked in, early or on time
  // A check-in under review ends the trip and is not yet an arrival.
  expect(nowProgress(shift({ estimate: { at: opens }, attendance: review, nextAction: "check_out" }))).toBe(0);
  expect(nowProgress(shift({ estimate: { at: opens }, attendance: { ...arrived, departure: { actualAt: 9 } } }))).toBe(4); // checked out
  expect(nowProgress(shift({ estimate: { at: opens }, state: "released" }))).toBe(0); // cancelled
});
