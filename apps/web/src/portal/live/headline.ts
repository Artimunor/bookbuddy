import type { CustomerLiveVisit } from "@plannearby/api-contract";
import { visitLabels, type T } from "../now/common";

export type VisitStatus = NonNullable<CustomerLiveVisit["live"]["status"]>;
export type VisitHeadline = { label: string; kind: "live" | "quiet" | "paused" | "finished" };

/** What a visit's card says first, the same on Now, the job page and the live page. */
export function visitHeadline(t: T, { status, hasSource, estimatePassed }: { status: VisitStatus | null; hasSource: boolean; estimatePassed: boolean }): VisitHeadline {
  if (estimatePassed) return { label: t("web.portal.schedule.passed"), kind: "quiet" };
  if (!status) return { label: hasSource ? t("web.portal.schedule.quiet") : t("web.portal.work.eventVisitBooked"), kind: "quiet" };
  const kind = status === "cover_arranging" || status === "no_crew_available" ? "quiet" : status === "finished" || status === "paused" ? status : "live";
  return { label: visitLabels(t)[status], kind };
}
