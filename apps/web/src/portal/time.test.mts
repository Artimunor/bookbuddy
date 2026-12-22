import { expect, test } from "bun:test";
import { formatPortalClock } from "./time";

const at = Date.UTC(2026, 10, 23, 7, 36);

test("a second clock that reads the same moment on the same day is not shown", () => {
  expect(formatPortalClock(at, "Europe/Madrid", "en", "Europe/Paris")?.viewer).toBeUndefined();
});

test("a second clock in another zone is kept, also when only the day differs", () => {
  expect(formatPortalClock(at, "Europe/Madrid", "en", "UTC")?.viewer?.value).toBe("07:36");
  expect(formatPortalClock(Date.UTC(2026, 10, 23, 23, 30), "Europe/Madrid", "en", "UTC")?.viewer?.value).toContain("23:30");
});
