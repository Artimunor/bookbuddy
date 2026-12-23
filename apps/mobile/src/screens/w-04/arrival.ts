import type { WorkerFieldShift } from "@plannearby/api-contract";
import { ATTENDANCE_REVIEW_POLICY, visitTripRange } from "@plannearby/domain";
import type { AttendanceProgress } from "../../repository/attendance";

export type ReviewedShift = Pick<WorkerFieldShift, "nextAction"> & {
  attendance: { arrival: object | null; departure: object | null; pendingReviewEventIds: readonly string[] };
  bookedWindow: { startsAt: number; endsAt: number };
  work: { kind: string } | null;
};
type LocalAttendance = { arrival: Pick<AttendanceProgress, "status"> | null; departure: object | null };

/**
 * What the server holds for review while no arrival is accepted. This is the only sign on a phone that did not
 * record it. The server flags a departure only after an arrival, and then names no next action.
 */
export function attendanceInReview(shift: ReviewedShift | null): "arrival" | "both" | null {
  if (!shift || shift.attendance.arrival || !shift.attendance.pendingReviewEventIds.length) return null;
  return shift.nextAction === null ? "both" : "arrival";
}

/**
 * Work cannot start without an accepted arrival, so a flagged one may be followed by a valid one. The app knows only
 * the booked window, which contains the assignment; the server decides against the assignment's own times.
 */
export function mayCheckInAgain(shift: ReviewedShift | null, local: LocalAttendance, now: number): boolean {
  if (!shift || shift.attendance.arrival || shift.attendance.departure || local.departure || shift.work?.kind === "work_finished") return false;
  const review = attendanceInReview(shift);
  if (review === "both" || (local.arrival ? local.arrival.status !== "needs_review" : review === null)) return false;
  return now >= shift.bookedWindow.startsAt - ATTENDANCE_REVIEW_POLICY.arrivalBeforeStartMs
    && now <= shift.bookedWindow.endsAt + ATTENDANCE_REVIEW_POLICY.arrivalAfterStartMs;
}

type TravellingShift<Estimate> = { bookedWindow: { startsAt: number; endsAt: number }; estimate: Estimate | null };

/** The last departure, if it counts: one from before the trip opened told the customer nothing and could share nothing. */
export function tripEstimate<Estimate extends { at: number }>(shift: TravellingShift<Estimate> | null): Estimate | null {
  return shift?.estimate && shift.estimate.at >= visitTripRange(shift.bookedWindow).opensAt ? shift.estimate : null;
}

/**
 * Where the shift offers the depart sheet. It is the only way to start sharing, so it stays in reach until the worker
 * arrives: after a stop, a refused permission or a trip longer than one phone shares. The server refuses it past the trip.
 */
export function departEntry(shift: TravellingShift<{ at: number }> | null, { arrived, held }: { arrived: boolean; held: boolean }, now: number): "main" | "row" | null {
  if (!shift || arrived || now >= visitTripRange(shift.bookedWindow).closesAt) return null;
  return held || tripEstimate(shift) ? "row" : "main";
}
