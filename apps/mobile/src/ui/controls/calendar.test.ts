import { describe, expect, test } from "bun:test";
import { enabledLocales } from "@plannearby/i18n/locales";
import {
  addMonths, dayEnd, dayTimes, firstWeekday, monthDays, moveDay, openingTime, sameTimeOn, siteDate, spanFits, spanTimes, timeLabel, wallInstant,
} from "./calendar";

const zurich = "Europe/Zurich", santiago = "America/Santiago";
const quarter = 15 * 60_000;
const at = (iso: string) => Date.parse(iso);
const labels = (date: string, zone: string) => dayTimes(date, zone).map((time) => timeLabel(time, date, zone, "en"));

describe("the times of a day", () => {
  test("an ordinary day has every quarter hour once, from midnight", () => {
    const day = labels("2026-11-24", zurich);
    expect(day).toHaveLength(96);
    expect(new Set(day).size).toBe(96);
    expect([day[0], day[57], day[95]]).toEqual(["00:00", "14:15", "23:45"]);
  });

  test("the hour that Zurich skips in March is not offered", () => {
    const day = labels("2026-03-29", zurich);
    expect(day).toHaveLength(92);
    expect(day.slice(7, 9)).toEqual(["01:45", "03:00"]);
  });

  test("the hour that Zurich repeats in October is offered twice and told apart", () => {
    const times = dayTimes("2026-10-25", zurich);
    expect(times).toHaveLength(100);
    expect(times.every((time, i) => !i || time - times[i - 1]! === quarter)).toBe(true);
    expect(labels("2026-10-25", zurich).slice(7, 17)).toEqual([
      "01:45", "02:00 GMT+2", "02:15 GMT+2", "02:30 GMT+2", "02:45 GMT+2", "02:00 GMT+1", "02:15 GMT+1", "02:30 GMT+1", "02:45 GMT+1", "03:00",
    ]);
  });

  test("Santiago skips midnight itself in September, so the day starts at 01:00", () => {
    const day = labels("2026-09-06", santiago);
    expect(day).toHaveLength(92);
    expect(day[0]).toBe("01:00");
    expect(dayEnd("2026-09-05", santiago)).toBe(dayTimes("2026-09-06", santiago)[0]!);
  });

  test("Santiago repeats the last hour of a day in April", () => {
    const day = labels("2026-04-04", santiago);
    expect(day).toHaveLength(100);
    expect(day.slice(91, 97)).toEqual(["22:45", "23:00 GMT-3", "23:15 GMT-3", "23:30 GMT-3", "23:45 GMT-3", "23:00 GMT-4"]);
    expect(dayEnd("2026-04-04", santiago)).toBe(dayTimes("2026-04-04", santiago).at(-1)! + quarter);
  });

  test("the end of a day reads 24:00 in every language, and the start of the next one 00:00", () => {
    const end = dayEnd("2026-11-24", zurich);
    for (const { tag } of enabledLocales) {
      expect(timeLabel(end, "2026-11-24", zurich, tag)).toMatch(/^24[:.]00/);
      expect(timeLabel(end, "2026-11-25", zurich, tag)).toMatch(/^00[:.]00/);
    }
  });
});

test("a date near midnight is the site's, not UTC's", () => {
  expect(siteDate(at("2026-11-24T23:30:00Z"), zurich)).toBe("2026-11-25");
  expect(siteDate(at("2026-11-25T02:30:00Z"), santiago)).toBe("2026-11-24");
});

test("a wall time is null when the day skips or repeats it", () => {
  expect(wallInstant("2026-11-24", "08:00", zurich)).toBe(at("2026-11-24T07:00:00Z"));
  expect(wallInstant("2026-03-29", "02:30", zurich)).toBeNull();
  expect(wallInstant("2026-10-25", "02:30", zurich)).toBeNull();
});

describe("moving a time to another date", () => {
  const halfPastTwo = at("2026-10-24T00:30:00Z");
  test("keeps the time on the clock across a change of offset, off-step minutes included", () => {
    expect(sameTimeOn("2026-10-26", halfPastTwo, zurich)).toBe(at("2026-10-26T01:30:00Z"));
    expect(sameTimeOn("2026-11-25", at("2026-11-24T08:07:00Z"), zurich)).toBe(at("2026-11-25T08:07:00Z"));
  });
  test("gives nothing where the time is skipped or repeated", () => {
    expect(sameTimeOn("2026-03-29", halfPastTwo, zurich)).toBeNull();
    expect(sameTimeOn("2026-10-25", halfPastTwo, zurich)).toBeNull();
  });
});

describe("start and end of a span", () => {
  const date = "2026-11-24";
  const times = dayTimes(date, zurich);
  const wall = (time: string) => wallInstant(date, time, zurich)!;

  test("only times still ahead can start, and the last one needs an end after it", () => {
    const { starts, ends } = spanTimes(times, null, { after: wall("22:07") });
    expect(starts.map((time) => timeLabel(time, date, zurich, "en"))).toEqual(["22:15", "22:30", "22:45", "23:00", "23:15", "23:30"]);
    expect(ends).toEqual([]);
  });

  test("a day with nothing left has no start", () => {
    expect(spanTimes(times, null, { after: wall("23:30") }).starts).toEqual([]);
  });

  test("hours already taken cannot be touched or spanned", () => {
    const taken = [{ startsAt: wall("12:00"), endsAt: wall("14:00") }];
    const { starts, ends } = spanTimes(times, wall("10:00"), { taken });
    expect(starts).toContain(wall("11:45"));
    expect(starts).not.toContain(wall("12:00"));
    expect(starts).not.toContain(wall("13:45"));
    expect(starts).toContain(wall("14:00"));
    expect([ends[0], ends.at(-1)]).toEqual([wall("10:15"), wall("12:00")]);
  });

  test("the end of the day can end a span and cannot start one", () => {
    const end = dayEnd(date, zurich);
    const { starts, ends } = spanTimes([...times, end], wall("22:00"), {});
    expect(ends.at(-1)).toBe(end);
    expect(starts.at(-1)).toBe(wall("23:45"));
  });

  test("an off-step start keeps every later step as an end", () => {
    expect(spanTimes(times, wall("09:07"), {}).ends[0]).toBe(wall("09:15"));
  });

  test("a later start no longer fits the end before it", () => {
    expect(spanFits(wall("09:00"), wall("10:00"), {})).toBe(true);
    expect(spanFits(wall("10:00"), wall("10:00"), {})).toBe(false);
    expect(spanFits(wall("11:00"), wall("10:00"), {})).toBe(false);
  });
});

test("a list opens at the chosen time, else in the morning of a whole day, else at its first row", () => {
  const date = "2026-11-24";
  const times = dayTimes(date, zurich);
  const wall = (time: string) => wallInstant(date, time, zurich)!;
  expect(openingTime(times, wall("23:45"), date, zurich)).toBe(wall("23:45"));
  expect(openingTime(times, null, date, zurich)).toBe(wall("09:00"));
  expect(openingTime(times.slice(60), null, date, zurich)).toBe(wall("15:00"));
  expect(openingTime([], null, date, zurich)).toBeNull();
});

describe("the month grid", () => {
  test("holds six whole weeks from the first weekday", () => {
    const monday = monthDays("2026-11-24", 1), sunday = monthDays("2026-11-24", 0);
    expect([monday.length, monday[0], monday[41]]).toEqual([42, "2026-10-26", "2026-12-06"]);
    expect(sunday[0]).toBe("2026-11-01");
  });

  test("keys move by day, week and month, and a shorter month takes its last day", () => {
    expect(moveDay("2027-01-31", "PageDown", 1)).toBe("2027-02-28");
    expect(moveDay("2028-01-31", "PageDown", 1)).toBe("2028-02-29");
    expect(moveDay("2026-12-31", "ArrowRight", 1)).toBe("2027-01-01");
    expect(moveDay("2026-11-25", "ArrowUp", 1)).toBe("2026-11-18");
    expect([moveDay("2026-11-25", "Home", 1), moveDay("2026-11-25", "End", 1)]).toEqual(["2026-11-23", "2026-11-29"]);
    expect([moveDay("2026-11-22", "Home", 0), moveDay("2026-11-22", "Home", 1)]).toEqual(["2026-11-22", "2026-11-16"]);
    expect(moveDay("2026-11-25", "a", 1)).toBeNull();
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
  });

  test("weeks start as CLDR says for the region of each language", () => {
    for (const { tag, flag } of enabledLocales) {
      const region = new Intl.Locale(new Intl.Locale(tag).language, { region: flag }) as Intl.Locale & { getWeekInfo(): { firstDay: number } };
      expect([tag, firstWeekday(tag)]).toEqual([tag, (region.getWeekInfo().firstDay % 7)]);
    }
  });
});
