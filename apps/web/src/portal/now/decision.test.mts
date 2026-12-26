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
