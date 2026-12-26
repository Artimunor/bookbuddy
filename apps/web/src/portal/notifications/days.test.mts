import { expect, test } from "bun:test";
import { byDay } from "./days";

const at = (iso: string) => ({ createdAt: Date.parse(iso) });
const labels = (zone: string, now: string, ...items: string[]) => byDay(items.map(at), "en", zone, Date.parse(now)).map(({ label, items }) => [label.replace(",", ""), items.length]);

test("notices are split by the reader's calendar day, not by UTC", () => {
  const items = ["2026-06-10T21:30:00Z", "2026-06-10T22:30:00Z"].reverse();
  expect(labels("UTC", "2026-06-10T23:00:00Z", ...items)).toEqual([["Today", 2]]);
  expect(labels("Europe/Madrid", "2026-06-10T23:00:00Z", ...items)).toEqual([["Today", 1], ["Yesterday", 1]]);
});

test("the day after a clock change is still yesterday, and an older year is named", () => {
  expect(labels("Europe/Madrid", "2026-10-25T23:10:00Z", "2026-10-24T22:05:00Z", "2025-10-24T12:00:00Z"))
    .toEqual([["Yesterday", 1], ["Friday 24 October 2025", 1]]);
});
