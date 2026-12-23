import { expect, test } from "bun:test";
import { attendanceInReview, departEntry, mayCheckInAgain, tripEstimate } from "./arrival";

const minute = 60_000;
const startsAt = 1_000 * minute;
const endsAt = startsAt + 60 * minute;
const nothing = { arrival: null, departure: null };
const shift = {
  attendance: { arrival: null, departure: null, pendingReviewEventIds: ["arrival"] },
  bookedWindow: { startsAt, endsAt }, work: null, nextAction: "check_out" as const,
};
const accepted = { ...shift, attendance: { ...shift.attendance, arrival: { id: "accepted" } } };
const both = { ...shift, attendance: { ...shift.attendance, pendingReviewEventIds: ["arrival", "departure"] }, nextAction: null };

test("a second phone tells a flagged arrival from a flagged pair", () => {
  expect(attendanceInReview(shift)).toBe("arrival");
  expect(attendanceInReview({ ...shift, nextAction: "view_briefing" })).toBe("arrival");
  // Two flagged arrivals are not a pair.
  expect(attendanceInReview({ ...both, nextAction: "check_out" })).toBe("arrival");
  expect(attendanceInReview(both)).toBe("both");
});

test("nothing is in review without a flagged event or once an arrival is accepted", () => {
  expect(attendanceInReview({ ...shift, attendance: { ...shift.attendance, pendingReviewEventIds: [] }, nextAction: null })).toBeNull();
  expect(attendanceInReview(accepted)).toBeNull();
  expect(attendanceInReview(null)).toBeNull();
});

test("a flagged arrival can be followed by a valid one on either phone", () => {
  expect(mayCheckInAgain(shift, nothing, startsAt)).toBe(true);
  expect(mayCheckInAgain(shift, { arrival: { status: "needs_review" }, departure: null }, startsAt)).toBe(true);
  expect(mayCheckInAgain(shift, nothing, startsAt - 30 * minute)).toBe(true);
  expect(mayCheckInAgain(shift, nothing, startsAt - 30 * minute - 1)).toBe(false);
  expect(mayCheckInAgain(shift, nothing, endsAt + 60 * minute + 1)).toBe(false);
});

test("a second check-in is not offered while one is pending, after leaving, or once it is pointless", () => {
  for (const status of ["saved_on_device", "checking", "sent", "recorded", "conflict", "failed"] as const) {
    expect(mayCheckInAgain(shift, { arrival: { status }, departure: null }, startsAt)).toBe(false);
  }
  expect(mayCheckInAgain(shift, { arrival: { status: "needs_review" }, departure: {} }, startsAt)).toBe(false);
  expect(mayCheckInAgain(both, nothing, startsAt)).toBe(false);
  expect(mayCheckInAgain(accepted, { arrival: { status: "needs_review" }, departure: null }, startsAt)).toBe(false);
  expect(mayCheckInAgain({ ...shift, work: { kind: "work_finished" } }, nothing, startsAt)).toBe(false);
  expect(mayCheckInAgain({ ...shift, attendance: { ...shift.attendance, pendingReviewEventIds: [] } }, nothing, startsAt)).toBe(false);
});

test("the depart sheet stays in reach until arrival, and leads again when the last departure was too early to count", () => {
  const travelling = { arrived: false, held: false };
  const opensAt = startsAt - 180 * minute, closesAt = endsAt + 180 * minute;
  const left = (at: number | null) => ({ bookedWindow: { startsAt, endsAt }, estimate: at === null ? null : { at } });
  expect(departEntry(left(null), travelling, startsAt)).toBe("main");
  // Late, and not on the way yet.
  expect(departEntry(left(null), travelling, endsAt + 60 * minute)).toBe("main");
  expect(departEntry(left(opensAt - 5 * minute), travelling, opensAt)).toBe("main");
  expect(tripEstimate(left(opensAt - 1))).toBeNull();
  // After a stop, a refused permission or more than three hours of driving.
  expect(departEntry(left(opensAt), travelling, opensAt + minute)).toBe("row");
  expect(departEntry(left(opensAt), travelling, closesAt - 1)).toBe("row");
  expect(departEntry(left(null), { ...travelling, held: true }, startsAt)).toBe("row");
  expect(departEntry(left(opensAt), { ...travelling, arrived: true }, startsAt)).toBeNull();
  expect(departEntry(left(null), travelling, closesAt)).toBeNull();
});
