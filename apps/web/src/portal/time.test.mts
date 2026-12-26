import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { clockText, portalClock } from "./time";

const at = Date.UTC(2026, 10, 23, 7, 36);
const hour = 3_600_000;
beforeEach(() => { setSystemTime(at); });
afterEach(() => { setSystemTime(); });

test("one line names the day, the site's clock and the reader's own", () => {
  expect(clockText(portalClock(at, "Europe/Madrid", "en", "UTC"))).toBe("Mon 23 Nov, 08:36 Spain time · 07:36 your time");
  expect(clockText(portalClock(at, "Europe/Madrid", "en"))).toBe("Mon 23 Nov, 08:36 Spain time");
});

test("a second clock that reads the same moment on the same day is not shown", () => {
  expect(portalClock(at, "Europe/Madrid", "en", "Europe/Paris").own).toBeUndefined();
});

test("a reader's clock on another day carries its date", () => {
  const late = Date.UTC(2026, 10, 23, 23, 30);
  expect(clockText(portalClock(late, "Europe/Madrid", "en", "UTC", { show: "time" }))).toBe("00:30 Spain time · Mon 23 Nov, 23:30 your time");
});

test("a range repeats the date only when it ends on another day", () => {
  expect(portalClock(at, "Europe/Madrid", "en", undefined, { end: at + hour }).main.value).toBe("Mon 23 Nov, 08:36\u2060–\u206009:36");
  expect(portalClock(at, "Europe/Madrid", "en", undefined, { end: at + hour, show: "time" }).main.value).toBe("08:36\u2060–\u206009:36");
  expect(portalClock(at, "Europe/Madrid", "en", undefined, { end: at + 24 * hour, show: "time" }).main.value).toBe("Mon 23 Nov, 08:36 – Tue 24 Nov, 08:36");
});

test("another year is named", () => {
  expect(portalClock(Date.UTC(2025, 10, 23, 7, 36), "Europe/Madrid", "en").main.value).toBe("Sun 23 Nov 2025, 08:36");
  expect(portalClock(Date.UTC(2025, 10, 23, 7, 36), "Europe/Madrid", "de", undefined, { show: "short" }).main.value).toContain("2025");
});

test("a list edge shows the time today, the date otherwise, and the zone only when it could mislead", () => {
  const short = { show: "short" } as const;
  expect(clockText(portalClock(at, "Europe/Madrid", "en", "UTC", short))).toBe("08:36 Spain time");
  expect(clockText(portalClock(at, "Europe/Madrid", "en", "Europe/Paris", short))).toBe("08:36");
  expect(clockText(portalClock(at - 48 * hour, "Europe/Madrid", "en", "UTC", short))).toBe("21 Nov");
});

test("a day alone names the zone only when the reader is on another day", () => {
  const date = { show: "date" } as const;
  expect(portalClock(at, "Europe/Madrid", "en", "UTC", date)).toMatchObject({ main: { value: "Mon 23 Nov", zoneLabel: "" } });
  const late = portalClock(Date.UTC(2026, 10, 23, 23, 30), "Europe/Madrid", "en", "UTC", date);
  expect(late.main).toMatchObject({ value: "Tue 24 Nov", zoneLabel: "Spain time" });
  expect(late.own).toBeUndefined();
  expect(portalClock(Date.UTC(2025, 10, 23, 7, 36), "Europe/Madrid", "en", "UTC", date).main.value).toBe("Sun 23 Nov 2025");
});

test("without a usable site zone the reader's clock stands alone and says whose it is", () => {
  expect(clockText(portalClock(at, null, "en", "Asia/Tokyo"))).toBe("Mon 23 Nov, 16:36 your time");
  expect(clockText(portalClock(at, "Not/AZone", "en", "Asia/Tokyo"))).toBe("Mon 23 Nov, 16:36 your time");
});
