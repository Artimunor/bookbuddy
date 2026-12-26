import { expect, test } from "bun:test";
import type { JobWindows } from "@plannearby/api-contract";
import { visitOfWindow } from "./pick";

type Visit = JobWindows["visits"][number];
const visit = (id: string, booked: string | null, offered: string[]) => ({
  id, bookedWindow: booked ? { id: booked } : null, offeredWindows: offered.map(window => ({ id: window })),
}) as unknown as Visit;
const visits = [visit("first", null, ["a", "b"]), visit("second", "booked", ["c"])];

test("a proposal link opens the visit that window belongs to, not the first one with proposals", () => {
  expect(visitOfWindow(visits, "c")).toBe("second");
  expect(visitOfWindow(visits, "booked")).toBe("second");
  expect(visitOfWindow(visits, "b")).toBe("first");
});

test("a window that is gone, or no window at all, leaves the choice to the page", () => {
  expect(visitOfWindow(visits, "expired")).toBeNull();
  expect(visitOfWindow(visits, null)).toBeNull();
});
