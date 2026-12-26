import type { JobWindows } from "@plannearby/api-contract";

/** The visit a proposal link is about, whether its window is still on offer or booked by now. */
export function visitOfWindow(visits: JobWindows["visits"], windowId: string | null): string | null {
  if (!windowId) return null;
  return visits.find(visit => visit.bookedWindow?.id === windowId || visit.offeredWindows.some(offered => offered.id === windowId))?.id ?? null;
}
