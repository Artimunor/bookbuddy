import type { JobWindows } from "@plannearby/api-contract";

export type ManageOption = "choose" | "request" | "cancel";

/** What the server accepts for this visit now, each by its own flag: a request already under way rules out a second one, but not cancelling. */
export function manageOptions(visit: Pick<JobWindows["visits"][number], "offeredWindows" | "bookedWindow" | "actions"> | null): ManageOption[] {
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
