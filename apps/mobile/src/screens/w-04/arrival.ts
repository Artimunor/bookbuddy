import type { WorkerFieldShift } from "@plannearby/api-contract";

/**
 * Whether the server holds an arrival it has not accepted. The projection carries no time for it, but the server
 * names these two actions only once an arrival is on record. This is the only sign on a phone that did not record it.
 */
export function arrivalAwaitsReview(shift: { attendance: { arrival: object | null }; nextAction: WorkerFieldShift["nextAction"] } | null): boolean {
  return !!shift && !shift.attendance.arrival && (shift.nextAction === "check_out" || shift.nextAction === "view_briefing");
}
