import { expect, test } from "bun:test";
import { nowProgress } from "./progress";

const attendance = { arrival: null, departure: null };
const shift = (patch: object = {}) => ({ state: "confirmed", estimate: null, attendance, ...patch });

test("the worker's Now reads confirmed before setting off and on the way after, whatever is shared", () => {
  expect(nowProgress(shift())).toBe(0);
  expect(nowProgress(shift({ estimate: { at: 1 } }))).toBe(1);
  expect(nowProgress(null)).toBe(0);
});

test("a check-in moves the visit on, and a lost assignment falls back to confirmed", () => {
  expect(nowProgress(shift({ estimate: { at: 1 }, attendance: { arrival: { actualAt: 5 }, departure: null } }))).toBe(2);
  expect(nowProgress(shift({ estimate: { at: 1 }, state: "dropped" }))).toBe(0);
});
