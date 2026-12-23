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
