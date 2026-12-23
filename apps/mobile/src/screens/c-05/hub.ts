import type { JobDetail, JobRequestText } from "@plannearby/api-contract";
import { canManageVisit } from "@plannearby/domain";
import type { RequestDraft } from "../c-02/draft";

export type Job = Extract<Extract<JobDetail, { audience: "customer" }>["job"], { view: "whole" }>;

export const inboxPath = "/c/messages";

export function jobRoot(job: Job) { return `/c/jobs/${job.jobId}`; }

/** A claimed job with no thread yet still opens Messages: the inbox creates the legacy thread on read. */
export function messagesPath(job: Job): string | null {
  if (job.chatThreadId) return `/threads/${job.chatThreadId}`;
  return job.providerName ? inboxPath : null;
}

export type PrimaryLabel =
  | "reviewQuote" | "readQuote" | "reviewChange" | "pickWindow" | "reviewRevised" | "signOff" | "reviewCompletion"
  | "seeBill" | "openCase" | "rate" | "message";
export type HubPrimary = { label: PrimaryLabel; path: string } | { label: "withdraw" };

/** The server's next step decides; a step whose record is missing offers nothing rather than a dead end. */
export function hubPrimary(job: Job): HubPrimary | null {
  if (job.journey.cancelled) return null;
  const root = jobRoot(job);
  const { quote, change, bill, openCase, completion } = job;
  switch (job.nextStep?.kind) {
    case "review_quote": return quote ? { label: "reviewQuote", path: `${root}/quote/${quote.versionId}` } : null;
    case "read_quote": return quote ? { label: "readQuote", path: `${root}/quote/${quote.versionId}` } : null;
    // Someone else holds the decision, so this is a read of whichever proposal is waiting.
    case "wait_for_approver":
      if (change?.state === "issued") return { label: "reviewChange", path: `${root}/change/${change.versionId}` };
      return quote ? { label: "readQuote", path: `${root}/quote/${quote.versionId}` } : null;
    case "pick_window": return { label: "pickWindow", path: `${root}/windows` };
    case "review_revised_visit": return { label: "reviewRevised", path: `${root}/windows` };
    case "review_change": return change ? { label: "reviewChange", path: `${root}/change/${change.versionId}` } : null;
    case "review_completion": return { label: "reviewCompletion", path: `${root}/completion` };
    case "sign_off": return { label: completion && !completion.canSignOff ? "reviewCompletion" : "signOff", path: `${root}/completion` };
    case "see_bill": return bill ? { label: "seeBill", path: `${root}/bill` } : null;
    case "open_case": return openCase ? { label: "openCase", path: `${root}/case/${openCase.caseId}` } : null;
    case "rate_job": return { label: "rate", path: `${root}/rating` };
    case "wait_for_windows": case "visit": {
      const path = messagesPath(job);
      return path ? { label: "message", path } : null;
    }
    case "wait_for_provider": return { label: "withdraw" };
    default: return null;
  }
}

export type HubRecord =
  | { kind: "messages"; path: string }
  | { kind: "change"; path: string; change: NonNullable<Job["change"]> }
  | { kind: "completion"; path: string; completion: NonNullable<Job["completion"]> }
  | { kind: "bill"; path: string; bill: NonNullable<Job["bill"]> }
  | { kind: "case"; path: string; reference: string; state: NonNullable<Job["cases"]>[number]["state"] }
  | { kind: "rating"; path: string; state: NonNullable<Job["rating"]> };

/** Rows exist only for records the response carries; every optional field may be absent. */
export function hubRecords(job: Job, primary: HubPrimary | null): HubRecord[] {
  const root = jobRoot(job);
  const records: HubRecord[] = [];
  const messages = messagesPath(job);
  if (messages) records.push({ kind: "messages", path: messages });
  if (job.change) records.push({ kind: "change", path: `${root}/change/${job.change.versionId}`, change: job.change });
  if (job.completion) records.push({ kind: "completion", path: `${root}/completion`, completion: job.completion });
  if (job.bill) records.push({ kind: "bill", path: `${root}/bill`, bill: job.bill });
  for (const item of job.cases ?? []) records.push({ kind: "case", path: `${root}/case/${item.caseId}`, reference: item.reference, state: item.state });
  // An open rating is already the primary action; repeating it would show the same prompt twice.
  if (job.rating === "submitted" || (job.rating === "open" && primary?.label !== "rate")) {
    records.push({ kind: "rating", path: `${root}/rating`, state: job.rating });
  }
  return records;
}

export type HubManage = { report: string | null; cancel: string | null; requestAgain: boolean };

export function hubManage(job: Job): HubManage {
  const root = jobRoot(job);
  return {
    report: job.canReport ? `${root}/case/new` : null,
    cancel: canManageVisit(job) ? `${root}/cancel?visitId=${job.nextVisit!.visitId}` : null,
    requestAgain: !!job.requestText,
  };
}

/**
 * The visit the "today" view follows. A late trip outlives `nextVisit`, and one after midnight opens the evening before.
 * Once today's visit is finished, the next one may be weeks away and is not followed.
 */
export function followedVisitId(job: Job) {
  return job.tripVisit?.visitId ?? (job.nextVisit?.visitId === job.todayVisitId ? job.todayVisitId : undefined);
}

export function showVisitRow(job: Job): boolean {
  if (job.nextVisit) return true;
  if (job.quote?.state === "approved") return true;
  const kind = job.nextStep?.kind;
  return kind === "pick_window" || kind === "review_revised_visit" || kind === "wait_for_windows";
}

/**
 * Only the words, their language and the place carry over: contact, note and media belong to the visit
 * they were given for. The fields are spelled out here because c-02/draft pulls in native modules.
 */
export function requestAgainDraft(request: JobRequestText, placeId: string): RequestDraft {
  return {
    step: "describe", description: request.text, language: request.language ?? "", placeId,
    arrivalArrangement: "requester", arrivalContactName: "", safeNote: "", attachments: [], pendingOperation: null,
  };
}
