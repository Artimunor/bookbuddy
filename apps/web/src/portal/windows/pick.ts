import type { JobWindows } from "@plannearby/api-contract";
import { currentVisit } from "./common";

type Visit = JobWindows["visits"][number];

/** `visitId` comes from the address or from the page's first load. A linked window that is gone opens no visit, so nobody answers for another one by mistake. */
export function pickVisit(data: JobWindows | null, visitId: string | null, windowId: string | null): { visit: Visit | null; gone: boolean } {
  if (visitId || !windowId || !data) return { visit: currentVisit(data, visitId), gone: false };
  const visit = data.visits.find(({ bookedWindow, offeredWindows }) => bookedWindow?.id === windowId || offeredWindows.some(({ id }) => id === windowId)) ?? null;
  return { visit, gone: !visit };
}

/** Deadlines only for windows this reader can confirm; `shared` when one line can speak for all of them. */
export function replyDeadlines(windows: Visit["offeredWindows"]): { shared: number | null; each: ReadonlyMap<string, number> } {
  const open = windows.filter(({ confirmationMode }) => confirmationMode !== null);
  const first = open[0]?.expiresAt;
  if (first !== undefined && open.every(({ expiresAt }) => expiresAt === first)) return { shared: first, each: new Map() };
  return { shared: null, each: new Map(open.map(({ id, expiresAt }) => [id, expiresAt])) };
}
