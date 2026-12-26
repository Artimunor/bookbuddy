import type { JobWindows } from "@plannearby/api-contract";

type Visit = JobWindows["visits"][number];
export type ManageOption = "choose" | "request" | "cancel";

/** What the server accepts for this visit now, each by its own flag: a request already under way rules out a second one, but not cancelling. */
export function manageOptions(visit: Pick<Visit, "offeredWindows" | "bookedWindow" | "actions"> | null): ManageOption[] {
  if (!visit) return [];
  const options: ManageOption[] = [];
  if (visit.offeredWindows.some(({ confirmationMode }) => confirmationMode !== null)) options.push("choose");
  if (visit.actions.canRequestReschedule) options.push("request");
  if (visit.actions.canCancelFeeFree && visit.bookedWindow) options.push("cancel");
  return options;
}

/** Cancelling is never chosen for the reader, not even when nothing else is left. */
export function chosenOption(options: readonly ManageOption[], choice: ManageOption | null): ManageOption | null {
  return choice && options.includes(choice) ? choice : options.find((option) => option !== "cancel") ?? null;
}

/**
 * Why nothing can be done, as far as the visit itself tells. The server gives one refusal for a reader without the right and for
 * work that began before its booked start, so `rights` has to name both. `now` is on the server's clock.
 */
export function refusal(visit: Pick<Visit, "state" | "offeredWindows" | "bookedWindow" | "actions">, now: number): "started" | "unbooked" | "rights" | null {
  if (visit.state === "cancelled" || manageOptions(visit).length > 0) return null;
  if (visit.state === "finished" || (visit.bookedWindow && visit.bookedWindow.startsAt <= now)) return "started";
  return visit.bookedWindow ? "rights" : "unbooked";
}
