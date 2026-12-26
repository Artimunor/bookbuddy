import type { JobWindows } from "@plannearby/api-contract";
import { manageOptions } from "../cancel/options";
import { visitOnSiteDay } from "../live/navigation";
import { currentVisit } from "./common";

type Visit = JobWindows["visits"][number];

/** `visitId` comes from the address or from the page's first load. A linked window that is gone opens no visit, so nobody answers for another one by mistake. */
export function pickVisit(data: JobWindows | null, visitId: string | null, windowId: string | null): { visit: Visit | null; gone: boolean } {
  if (visitId || !windowId || !data) return { visit: currentVisit(data, visitId), gone: false };
  const visit = data.visits.find(({ bookedWindow, offeredWindows }) => bookedWindow?.id === windowId || offeredWindows.some(({ id }) => id === windowId)) ?? null;
  return { visit, gone: !visit };
}

/** Withdrawing from the contract outlives cancelling a visit, and no other page links to it, so it takes the row over instead of disappearing with it. */
export function visitExit(visit: Visit | null, withdrawable: boolean): "manage" | "withdrawal" | null {
  if (visit && (visit.actions.canCancelFeeFree || visit.actions.canRequestReschedule)) return "manage";
  return withdrawable ? "withdrawal" : null;
}

/** The page shows one visit and the job page links to one, so any other visit with something left to do is only found from here. */
export function otherVisits(data: JobWindows | null, shown: Visit | null): Visit[] {
  return shown && data ? data.visits.filter((visit) => visit.id !== shown.id && manageOptions(visit).length > 0) : [];
}

/**
 * How a booked window stands on the server's clock. Once it is over the crew may still be at work, which this page cannot tell,
 * so the visit counts as past only when the server calls it finished or the day at the site has gone by.
 */
export function bookingStage({ state, bookedWindow }: Pick<Visit, "state" | "bookedWindow">, siteZone: string, now: number): "ahead" | "due" | "past" {
  if (state === "finished") return "past";
  if (!bookedWindow || now < bookedWindow.endsAt) return "ahead";
  return visitOnSiteDay(bookedWindow, siteZone, now) ? "due" : "past";
}

/** Deadlines only for windows this reader can confirm; `shared` when one line can speak for all of them. */
export function replyDeadlines(windows: Visit["offeredWindows"]): { shared: number | null; each: ReadonlyMap<string, number> } {
  const open = windows.filter(({ confirmationMode }) => confirmationMode !== null);
  const first = open[0]?.expiresAt;
  if (first !== undefined && open.every(({ expiresAt }) => expiresAt === first)) return { shared: first, each: new Map() };
  return { shared: null, each: new Map(open.map(({ id, expiresAt }) => [id, expiresAt])) };
}
