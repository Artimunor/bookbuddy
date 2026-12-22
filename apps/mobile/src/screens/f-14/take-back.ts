import type { CompletionProjection, JobDetail } from "@plannearby/api-contract";

type ForemanCompletion = Extract<CompletionProjection, { audience: "foreman" }>;

// The server accepts a return only from the accountable foreman, whose projection is the foreman one,
// and only while the current completion is still waiting for sign-off.
export function canTakeBack(data: ForemanCompletion | null): boolean {
  return data?.submission?.state === "submitted";
}

// The completion projection carries neither the job's state nor its revision. The command is guarded by both,
// and the server rejects it unless the job is open, so a job that is no longer open yields no revision to send.
export function takeBackRevision(detail: JobDetail): number | null {
  return detail.audience === "foreman" && detail.job.view === "whole" && detail.job.state === "open" ? detail.job.revision : null;
}
