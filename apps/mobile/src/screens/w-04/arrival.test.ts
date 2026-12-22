import { expect, test } from "bun:test";
import { arrivalAwaitsReview } from "./arrival";

test("a second phone learns of a flagged arrival from the server action alone", () => {
  const attendance = { arrival: null };
  expect(arrivalAwaitsReview({ attendance, nextAction: "check_out" })).toBe(true);
  expect(arrivalAwaitsReview({ attendance, nextAction: "view_briefing" })).toBe(true);
  for (const nextAction of ["depart", "check_in", null] as const) expect(arrivalAwaitsReview({ attendance, nextAction })).toBe(false);
});

test("an accepted arrival is not awaiting review", () => {
  expect(arrivalAwaitsReview({ attendance: { arrival: { id: "arrival" } }, nextAction: "check_out" })).toBe(false);
  expect(arrivalAwaitsReview(null)).toBe(false);
});
