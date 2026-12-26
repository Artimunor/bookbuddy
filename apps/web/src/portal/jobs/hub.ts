import type { JobDetail } from "@plannearby/api-contract";
import { canManageVisit } from "@plannearby/domain";
import { jobHomeVisitLinks, manageVisitPath, visitOnSiteDay } from "../live/navigation";
import { claimed } from "../now/common";

export type WholeJob = Extract<Extract<JobDetail, { audience: "customer" }>["job"], { view: "whole" }>;
type Case = NonNullable<WholeJob["cases"]>[number];

export type NextActionId = "reviewQuote" | "chooseTime" | "reviewChange" | "reviewCompletion" | "seeBill" | "openCase" | "rate";
export type NextAction = { id: NextActionId; to: string };

export type RecordRow =
  | { kind: "messages"; to: string }
  | { kind: "quote"; to: string; quote: NonNullable<WholeJob["quote"]> }
  | { kind: "change"; to: string; change: NonNullable<WholeJob["change"]> }
  | { kind: "completion"; to: string; completion: NonNullable<WholeJob["completion"]> }
  | { kind: "bill"; to: string; bill: NonNullable<WholeJob["bill"]> }
  | { kind: "case"; to: string; item: Case }
  | { kind: "rating"; to: string; rating: NonNullable<WholeJob["rating"]> };

const root = (jobId: string) => `/portal/jobs/${encodeURIComponent(jobId)}`;

// Every optional field is absent from a response written before the hub existed; each branch then simply has no record.
export function nextAction(job: WholeJob): NextAction | null {
  if (job.journey.cancelled) return null;
  const home = root(job.jobId);
  switch (job.nextStep?.kind) {
    case "review_quote": case "read_quote":
      return job.quote ? { id: "reviewQuote", to: `${home}/quote/${encodeURIComponent(job.quote.versionId)}` } : null;
    case "pick_window": case "review_revised_visit": {
      const to = jobHomeVisitLinks(job).windows;
      const windowId = job.nextStep.recordId;
      return to ? { id: "chooseTime", to: windowId ? `${to}?window=${encodeURIComponent(windowId)}` : to } : null;
    }
    case "review_change":
      return job.change ? { id: "reviewChange", to: `${home}/change/${encodeURIComponent(job.change.versionId)}` } : null;
    case "review_completion": case "sign_off":
      return { id: "reviewCompletion", to: `${home}/completion` };
    case "see_bill":
      return { id: "seeBill", to: `${home}/bill` };
    case "open_case": {
      const caseId = job.openCase?.caseId ?? job.cases?.find((item) => item.state === "open" || item.state === "awaiting_plan")?.caseId;
      return caseId ? { id: "openCase", to: `${home}/cases/${encodeURIComponent(caseId)}` } : null;
    }
    case "rate_job":
      return job.rating === "submitted" ? null : { id: "rate", to: `${home}/rating` };
    default:
      return null;
  }
}

// A row exists only for a record that does. State never hides one: closed and cancelled jobs keep their paperwork.
export function records(job: WholeJob): RecordRow[] {
  const home = root(job.jobId);
  const rows: RecordRow[] = [];
  // A claimed job without a thread id still has a conversation; the inbox creates the legacy thread on open.
  if (job.chatThreadId) rows.push({ kind: "messages", to: `/portal/messages/${encodeURIComponent(job.chatThreadId)}` });
  else if (claimed(job)) rows.push({ kind: "messages", to: "/portal/messages" });
  if (job.quote) rows.push({ kind: "quote", to: `${home}/quote/${encodeURIComponent(job.quote.versionId)}`, quote: job.quote });
  if (job.change) rows.push({ kind: "change", to: `${home}/change/${encodeURIComponent(job.change.versionId)}`, change: job.change });
  if (job.completion) rows.push({ kind: "completion", to: `${home}/completion`, completion: job.completion });
  if (job.bill) rows.push({ kind: "bill", to: `${home}/bill`, bill: job.bill });
  for (const item of job.cases ?? []) rows.push({ kind: "case", to: `${home}/cases/${encodeURIComponent(item.caseId)}`, item });
  if (job.rating) rows.push({ kind: "rating", to: `${home}/rating`, rating: job.rating });
  return rows;
}

export type RequestAgainState = { requestAgain: { text: string; placeId: string; language: string | null } };

/** `started` says whether the booked start of `nextVisit` has passed on the server's clock. */
export function manageActions(job: WholeJob, started: boolean) {
  const home = root(job.jobId);
  const visitId = job.nextVisit?.visitId;
  // `visit` reports on today's visit, which need not be the one that can still be moved.
  const status = job.visit?.visitId === visitId ? job.visit?.status ?? null : null;
  return {
    cancel: visitId && canManageVisit(job) ? manageVisitPath(job.jobId, { visitId, live: { status } }, started) : null,
    reportProblem: job.canReport ? `${home}/cases/new` : null,
    // Contact, note and media belong to the original visit and are never carried into a new request.
    requestAgain: job.requestText ? { requestAgain: { text: job.requestText.text, placeId: job.place.placeId, language: job.requestText.language } } satisfies RequestAgainState : null,
  };
}

/**
 * The visit the job page leads with. A visit nobody reported on stops leading once its window is over or unknown and the
 * job has moved on, and a finished one leads only until its work is submitted.
 */
export function leadVisit(job: WholeJob, now: number): { to: string; window?: NonNullable<WholeJob["nextVisit"]>["window"] } | null {
  const to = jobHomeVisitLinks(job).live;
  if (!to || job.state !== "open") return null;
  const { nextVisit, visit } = job;
  const window = job.tripVisit?.window
    ?? (nextVisit && nextVisit.visitId === (visit?.visitId ?? job.todayVisitId) && (job.live || visitOnSiteDay(nextVisit.window, job.siteZone, now))
      ? nextVisit.window : undefined);
  const status = visit?.status ?? null;
  const unreported = status === "confirmed" || (!status && !visit?.source);
  const leads = unreported ? !!window && (now < window.endsAt || job.nextStep?.kind === "visit")
    : status !== "finished" || (!nextVisit && !job.completion && !nextAction(job));
  return leads ? { to, window } : null;
}

/**
 * The visit times page, which is also the way to withdraw from the contract. That right starts with the approval and can
 * outlive the visit and the job, even a cancelled one, so an approved quote alone keeps the page linked.
 */
export function visitTimesPath(job: WholeJob): string | null {
  return job.quote?.state === "approved" || (!job.journey.cancelled && job.nextVisit) ? `${root(job.jobId)}/windows` : null;
}

export function calendarVisit(job: WholeJob, now: number) {
  const visit = job.nextVisit;
  if (!visit || job.journey.cancelled || job.state !== "open" || visit.window.startsAt <= now) return null;
  return { visitId: visit.visitId, startsAt: visit.window.startsAt, endsAt: visit.window.endsAt };
}
