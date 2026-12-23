import { tripEstimate } from "../w-04/arrival";

export type NowProgress = 0 | 1 | 2 | 4;

type OwnShift = {
  state: string; bookedWindow: { startsAt: number; endsAt: number }; estimate: { at: number } | null;
  attendance: { arrival: unknown; departure: unknown };
};

/**
 * Where the worker's own visit stands. Setting off is a fact of its own: it does not depend on whether a position is
 * shared. Only the worker's own record counts, so a cancelled or released assignment falls back to "confirmed", and so
 * does a tap from before the trip opened.
 */
export function nowProgress(shift: OwnShift | null | undefined): NowProgress {
  if (!shift || shift.state !== "confirmed") return 0;
  if (shift.attendance.departure) return 4;
  if (shift.attendance.arrival) return 2;
  return tripEstimate(shift) ? 1 : 0;
}

const needsAction = new Set(["check_in", "check_out", "check_briefing"]);

/**
 * The shift Now puts first. A shift whose time is over and that nobody checked into stays on the agenda for a while, and
 * must not hide a later shift that has started or that the worker set off for.
 */
export function urgentShift<Row extends { nextAction: string; shift: { endsAt: number } }>(rows: readonly Row[], now: number): Row | undefined {
  const urgent = rows.filter(row => needsAction.has(row.nextAction));
  return urgent.find(row => row.shift.endsAt > now) ?? urgent[0];
}
