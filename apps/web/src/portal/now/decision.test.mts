import { expect, test } from "bun:test";
import { createWebTranslator } from "@plannearby/i18n/web";
import { createTimes } from "../time";
import { decisionDeadline, decisionStatus } from "./decision";

const { t } = createWebTranslator("en");
const at = Date.parse("2026-11-26T08:00:00Z");

test("a bill is announced without a demand or a due date, because its collection may be on hold", () => {
  expect(decisionStatus(t, "see_bill").label).toBe("Bill issued");
  expect(decisionDeadline(t, createTimes("en"), "see_bill", at, "Europe/Madrid")).toBeNull();
});

test("a deadline gives its date and time on the site's clock, and the reader's own where that differs", () => {
  expect(decisionDeadline(t, createTimes("en"), "pick_window", at, "Europe/Madrid")).toBe("Choose by Thu 26 Nov, 09:00 Spain time");
  expect(decisionDeadline(t, createTimes("en", "Europe/London"), "review_quote", at, "Europe/Madrid"))
    .toBe("Valid until Thu 26 Nov, 09:00 Spain time · 08:00 your time");
});
