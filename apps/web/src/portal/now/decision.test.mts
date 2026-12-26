import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test";
import { createWebTranslator } from "@plannearby/i18n/web";
import { createTimes } from "../time";
import { decisionDeadline, decisionPath, decisionStatus } from "./decision";

const { t } = createWebTranslator("en");
const at = Date.parse("2026-11-26T08:00:00Z");

// A date shows its year only outside the current one, so the expected texts need a fixed today.
beforeAll(() => { setSystemTime(new Date("2026-11-25T12:00:00Z")); });
afterAll(() => { setSystemTime(); });

test("a bill is announced without a demand or a due date, because its collection may be on hold", () => {
  expect(decisionStatus(t, "see_bill").label).toBe("Bill issued");
  expect(decisionDeadline(t, createTimes("en"), "see_bill", at, "Europe/Madrid")).toEqual([]);
});

test("a deadline gives its date and time on the site's clock, and the reader's own where that differs", () => {
  expect(decisionDeadline(t, createTimes("en"), "pick_window", at, "Europe/Madrid")).toEqual(["Choose by Thu 26 Nov, 09:00 Spain time"]);
  expect(decisionDeadline(t, createTimes("en", "Europe/London"), "review_quote", at, "Europe/Madrid"))
    .toEqual(["Valid until Thu 26 Nov, 09:00 Spain time", "08:00 your time"]);
});

test("a decision about visit times names its window, so a job with several proposals opens the right visit", () => {
  expect(decisionPath("job-1", "pick_window", "window-2")).toBe("/portal/jobs/job-1/windows?window=window-2");
  expect(decisionPath("job-1", "review_revised_visit", "window-2")).toBe("/portal/jobs/job-1/windows?window=window-2");
});
