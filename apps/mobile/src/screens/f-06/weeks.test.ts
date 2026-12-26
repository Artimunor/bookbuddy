import { describe, expect, test } from "bun:test";
import { addDays } from "../../ui/controls/calendar";
import { missingWeek, openingWeek, weekStart } from "./weeks";

const madrid = "Europe/Madrid", auckland = "Pacific/Auckland", honolulu = "Pacific/Honolulu";
const window = (iso: string) => ({ startsAt: Date.parse(iso) });
const now = Date.parse("2026-11-25T10:00:00Z"); // A Wednesday.
const past = window("2026-11-18T09:00:00Z"), thisWeek = window("2026-11-27T09:00:00Z");
const nextWeek = window("2026-12-02T09:00:00Z"), later = window("2026-12-16T09:00:00Z");
const daysOf = (...weeks: string[]) => new Set(weeks.flatMap((week) => Array.from({ length: 7 }, (_, i) => addDays(week, i))));

/** Runs an opening to its end and lists the weeks read. `answer` gives the days a week comes back with, or null when it fails. */
function open(windows: { startsAt: number }[], { zone = madrid, guess = zone, at = now, answer = (week: string) => daysOf(week) as Set<string> | null } = {}) {
  const first = openingWeek(windows, at, guess);
  const current = weekStart(new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(at));
  const reads = [first ?? "current"], days = daysOf(first ?? current), read = new Set([first ?? current]);
  let shown = first ?? current;
  for (let next; (next = missingWeek(windows, { now: at, zone, days, read })); ) {
    if (reads.length > 9) throw new Error("It never stops reading");
    reads.push(next.week);
    const found = answer(next.week);
    if (!found) break;
    read.add(next.week);
    for (const day of found) days.add(day);
    if (next.earliest) shown = next.week;
  }
  return { reads, shown };
}

test("weeks open on Monday, across months and years", () => {
  expect(["2026-11-23", "2026-11-29", "2026-11-30", "2027-01-01"].map(weekStart)).toEqual(["2026-11-23", "2026-11-23", "2026-11-30", "2026-12-28"]);
});

describe("the weeks read when the schedule opens", () => {
  test("only the current one without a draft, with past windows, or with windows in it", () => {
    for (const windows of [[], [past], [thisWeek], [past, thisWeek]]) expect(open(windows)).toEqual({ reads: ["current"], shown: "2026-11-23" });
  });

  test("only the other one when every window to come is in it", () => {
    expect(open([past, nextWeek])).toEqual({ reads: ["2026-11-30"], shown: "2026-11-30" });
  });

  test("each other one once, showing the earliest whatever the order of the draft", () => {
    expect(open([later, nextWeek, { startsAt: later.startsAt + 3_600_000 }])).toEqual({ reads: ["2026-11-30", "2026-12-14"], shown: "2026-11-30" });
    expect(open([later, thisWeek])).toEqual({ reads: ["current", "2026-12-14"], shown: "2026-11-23" });
  });

  test("not again when the answer lacks the day, and the weeks after it still follow", () => {
    const last = window("2026-12-23T09:00:00Z");
    expect(open([nextWeek, later, last], { answer: (week) => week === "2026-12-14" ? new Set() : daysOf(week) }).reads)
      .toEqual(["2026-11-30", "2026-12-14", "2026-12-21"]);
  });

  test("none after one that failed", () => {
    expect(open([nextWeek, later, window("2026-12-23T09:00:00Z")], { answer: () => null }).reads).toEqual(["2026-11-30", "2026-12-14"]);
  });
});

describe("a window near midnight at a week boundary", () => {
  test("needs one read when the phone is in the site's zone", () => {
    // Monday 00:30 in Auckland is still Sunday in UTC; Sunday 23:00 in Honolulu is already Monday.
    expect(open([window("2026-12-06T11:30:00Z")], { zone: auckland })).toEqual({ reads: ["2026-12-07"], shown: "2026-12-07" });
    expect(open([window("2026-12-07T09:00:00Z")], { zone: honolulu })).toEqual({ reads: ["2026-11-30"], shown: "2026-11-30" });
  });

  test("is still found and shown when the phone is in another zone", () => {
    expect(open([window("2026-12-06T11:30:00Z")], { zone: auckland, guess: madrid })).toEqual({ reads: ["2026-11-30", "2026-12-07"], shown: "2026-12-07" });
    expect(open([window("2026-11-29T11:30:00Z")], { zone: auckland, guess: madrid })).toEqual({ reads: ["current", "2026-11-30"], shown: "2026-11-30" });
  });
});
