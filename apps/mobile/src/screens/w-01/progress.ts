import { withinVisitTrip } from "@plannearby/domain";
import { attendanceInReview, tripEstimate, type ReviewedShift } from "../w-04/arrival";

export type NowProgress = 0 | 1 | 2 | 4;

type OwnShift = ReviewedShift & { state: string; estimate: { at: number } | null };

/**
 * Where the worker's own visit stands. Setting off is a fact of its own: it does not depend on whether a position is
 * shared. Only the worker's own record counts, so a cancelled or released assignment falls back to "confirmed", and so
 * does a tap from before the trip opened. A check-in under review ends the trip without putting the worker on site.
 */
export function nowProgress(shift: OwnShift | null | undefined): NowProgress {
  if (!shift || shift.state !== "confirmed") return 0;
  if (shift.attendance.departure) return 4;
  if (shift.attendance.arrival) return 2;
  return tripEstimate(shift) && !attendanceInReview(shift) ? 1 : 0;
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>();
export function sameDay(a: number, b: number, zone: string) {
  try {
    let f = dayFormatters.get(zone);
    if (!f) {
      f = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
      dayFormatters.set(zone, f);
    }
    return f.format(a) === f.format(b);
  } catch {
    return false;
  }
}

type AgendaShift = { nextAction: string; shift: { startsAt: number; endsAt: number; siteZone: string } };
const mayAttend = ({ nextAction }: AgendaShift) => nextAction === "check_in" || nextAction === "check_out";
const needsBriefing = ({ nextAction }: AgendaShift) => nextAction === "check_briefing";
export const needsWorker = (row: AgendaShift) => mayAttend(row) || needsBriefing(row);

/**
 * The one shift Now shows, of `rows` in the order they start. The latest to check in to or out of comes first, so that one
 * nobody checked into or out of cannot hide it. A night shift keeps its place after midnight for as long as its trip is open.
 */
export function currentShift<Row extends AgendaShift>(rows: readonly Row[], now: number): Row | undefined {
  const near = rows.filter(({ shift }) => sameDay(shift.startsAt, now, shift.siteZone) || withinVisitTrip(shift, now));
  return near.filter(mayAttend).at(-1) ?? near.find(needsBriefing) ?? near[0];
}
