import { formatSiteTime } from "@plannearby/domain";
import type { LocaleTag } from "@plannearby/i18n/locales";

// Dates are `YYYY-MM-DD`. Times are instants: when clocks go back, only an instant tells the two 02:30s apart.

const step = 15 * 60_000;
const dayLength = 24 * 60 * 60_000;
const clocks = new Map<string, Intl.DateTimeFormat>();

/** What a clock in `zone` shows at an instant, written as if it were UTC, to the minute. */
function wallClock(at: number, zone: string): number {
  let clock = clocks.get(zone);
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    clocks.set(zone, clock);
  }
  const parts: Record<string, number> = {};
  for (const { type, value } of clock.formatToParts(at)) parts[type] = Number(value);
  return Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!);
}

function offsetsNear(wall: number, zone: string, days: readonly number[]): number[] {
  return [...new Set(days.map((n) => { const at = wall + n * dayLength; return wallClock(at, zone) - at; }))];
}

/** None for a time the clocks skip, two for one they repeat. */
function instantsOf(wall: number, zone: string): number[] {
  const offsets = offsetsNear(wall, zone, [-1, 0, 1]);
  return offsets.map((offset) => wall - offset).filter((at) => offsets.length === 1 || wallClock(at, zone) === wall);
}

const isoDate = (wall: number) => new Date(wall).toISOString().slice(0, 10);

export function siteDate(at: number, zone: string): string {
  return isoDate(wallClock(at, zone));
}

export function addDays(date: string, days: number): string {
  return isoDate(Date.parse(date) + days * dayLength);
}

/** Every quarter of an hour the day has in `zone`, in order. */
export function dayTimes(date: string, zone: string): number[] {
  const midnight = Date.parse(date);
  // Two days on, because a change late in the day in the Americas falls on the next day in UTC.
  const offsets = offsetsNear(midnight, zone, [-1, 0, 1, 2]);
  return offsets.flatMap((offset) => Array.from({ length: dayLength / step }, (_, i) => midnight + i * step - offset)
    .filter((at) => offsets.length === 1 || wallClock(at, zone) - at === offset)).sort((a, b) => a - b);
}

/** The first instant of the next day, which is not midnight where the clocks skip it. */
export function dayEnd(date: string, zone: string): number {
  return dayTimes(addDays(date, 1), zone)[0]!;
}

/** Null for a time that the day skips or repeats. */
export function wallInstant(date: string, time: string, zone: string): number | null {
  const found = instantsOf(Date.parse(`${date}T${time}:00Z`), zone);
  return found.length === 1 ? found[0]! : null;
}

/** The same time of day on another date. Null when that date skips or repeats it, so nobody's choice is guessed. */
export function sameTimeOn(date: string, at: number, zone: string): number | null {
  const found = instantsOf(Date.parse(date) + wallClock(at, zone) % dayLength, zone);
  return found.length === 1 ? found[0]! : null;
}

export type SpanLimits = { after?: number; taken?: readonly { startsAt: number; endsAt: number }[] };

export function spanFits(start: number, end: number, { after = -Infinity, taken = [] }: SpanLimits): boolean {
  return start < end && start > after && !taken.some((span) => span.startsAt < end && span.endsAt > start);
}

export function spanTimes(times: readonly number[], start: number | null, limits: SpanLimits): { starts: number[]; ends: number[] } {
  return {
    // If any end suits a start, the nearest one does.
    starts: times.filter((at, i) => i + 1 < times.length && spanFits(at, times[i + 1]!, limits)),
    ends: start === null ? [] : times.filter((at) => spanFits(start, at, limits)),
  };
}

export function timeLabel(at: number, date: string, zone: string, locale: LocaleTag): string {
  const wall = wallClock(at, zone);
  // The end of the day reads 24:00. Android cannot format that itself: it treats `h24` as `h23`.
  if (isoDate(wall) > date) return formatSiteTime(0, "UTC", locale).replace("00", "24");
  return formatSiteTime(at, zone, locale, { showOffset: instantsOf(wall, zone).length > 1 });
}

/** The row a list of times opens at: the chosen time, or the start of the working day in a list that begins at midnight. */
export function openingTime(times: readonly number[], value: number | null, date: string, zone: string): number | null {
  if (value !== null) return value;
  const first = times[0];
  if (first === undefined) return null;
  const morning = wallInstant(date, "09:00", zone);
  return (morning !== null && first === dayTimes(date, zone)[0] ? times.find((at) => at >= morning) : undefined) ?? first;
}

/**
 * 0 is Sunday, as in `Date.getUTCDay`. From CLDR week data for each locale's region in locales.json, because
 * Hermes on iOS has no week info to ask.
 */
export function firstWeekday(locale: LocaleTag): 0 | 1 {
  return locale === "is" || locale === "mt" || locale === "pt-PT" ? 0 : 1;
}

const sinceWeekStart = (date: string, first: number) => (new Date(date).getUTCDay() - first + 7) % 7;

/** Six whole weeks around the month of `date`, so a calendar keeps its height from month to month. */
export function monthDays(date: string, first: number): string[] {
  const opening = `${date.slice(0, 7)}-01`;
  const start = addDays(opening, -sinceWeekStart(opening, first));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** The same day of another month, or that month's last day when it is shorter. */
export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return isoDate(Date.UTC(year, month - 1 + months, Math.min(day, lastDay)));
}

export function moveDay(date: string, key: string, first: number): string | null {
  switch (key) {
    case "ArrowLeft": return addDays(date, -1);
    case "ArrowRight": return addDays(date, 1);
    case "ArrowUp": return addDays(date, -7);
    case "ArrowDown": return addDays(date, 7);
    case "Home": return addDays(date, -sinceWeekStart(date, first));
    case "End": return addDays(date, 6 - sinceWeekStart(date, first));
    case "PageUp": return addMonths(date, -1);
    case "PageDown": return addMonths(date, 1);
    default: return null;
  }
}
