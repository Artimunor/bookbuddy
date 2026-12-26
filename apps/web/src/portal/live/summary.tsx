import type { HomeProjection, JobDetail } from "@plannearby/api-contract";
import { LiveCapsule } from "../../ui";
import { dayLine, jobTitle, line, type T, visitLabels } from "../now/common";
import { clockText, type Times } from "../time";
import { useArrivalExpired } from "./arrival";
import { visitHeadline } from "./headline";

type LiveItem = Extract<HomeProjection, { audience: "customer" }>["liveVisits"][number];
type WholeJob = Extract<Extract<JobDetail, { audience: "customer" }>["job"], { view: "whole" }>;
type SummaryProps = {
  item: Pick<LiveItem, "title" | "reference" | "providerName" | "siteZone" | "journey" | "place"> & {
    visit?: LiveItem["visit"] | WholeJob["visit"];
    crewName?: LiveItem["crewName"];
  };
  to: string;
  t: T;
  times: Times;
  bookedWindow?: LiveItem["visit"]["window"];
  /** On the job's own page, whose header already names the job, its place and its reference. */
  onJobPage?: boolean;
};

export function VisitSummaryCard({ item, to, t, times, bookedWindow, onJobPage }: SummaryProps) {
  const { visit, crewName, providerName, reference, title, place, siteZone, journey } = item;
  const wholeVisit = visit && "arrivalWindow" in visit ? visit : undefined;
  const homeVisit = visit && "window" in visit ? visit : undefined;
  const estimate = wholeVisit?.arrivalWindow ? { startsAt: wholeVisit.arrivalWindow.start, endsAt: wholeVisit.arrivalWindow.end } : homeVisit?.arrival;
  const onTheWay = visit?.status === "on_the_way";
  // Now sends a visit nobody has reported on as "confirmed" without a step; its source is the booking, not an update.
  const update = homeVisit?.status === "confirmed" && !homeVisit.step ? undefined : visit;
  const status = update?.status ?? null;
  const hasSource = !!update?.source;
  const booked = homeVisit?.window ?? bookedWindow;
  const unreported = status === "confirmed" || (!status && !hasSource);
  const estimatePassed = useArrivalExpired(onTheWay ? estimate?.endsAt : unreported ? booked?.endsAt : undefined);
  const state = visitHeadline(t, { status, hasSource, estimatePassed });
  const band = onTheWay ? estimatePassed ? null : estimate ?? booked : unreported ? booked : null;
  const clocks = band ? times.clock(band.startsAt, siteZone, { end: band.endsAt, show: "time" }) : undefined;
  // On the way, a time reads as the crew's estimate, so the booked window says that it is not one.
  const clocksLabel = onTheWay && band === booked ? t("web.portal.schedule.current") : undefined;
  const source = update?.source;
  const time = source ? times.text(source.at, siteZone, { show: "short" }) : "";
  const sharedByName = source && ("by" in source ? source.by : source.sharedByName);
  const shared = sharedByName && time ? t("web.portal.schedule.shared", { name: sharedByName, time }) : time;
  const provenance = [crewName, !onJobPage && providerName, shared].filter(Boolean).join(" · ");
  const step = estimatePassed && visit?.step === "on_the_way" ? null : visit?.step ?? null;
  const stageLine = wholeVisit || homeVisit?.step ? dayLine(visitLabels(t), step, t) : { ...line(t, journey), labelAll: true };
  const sourceLabel = onJobPage ? providerName : [title ? jobTitle(t, title, reference) : providerName, place?.alias].filter(Boolean).join(" · ");
  const shownReference = onJobPage ? "" : reference;
  const accessibleName = [sourceLabel, shownReference, state.label, clocks && [clocksLabel, clockText(clocks)].filter(Boolean).join(" "), stageLine.ariaLabel, provenance].filter(Boolean).join(" · ");

  return <LiveCapsule to={to} source={sourceLabel} reference={shownReference} state={state}
    clocks={clocks} clocksLabel={clocksLabel} provenance={provenance} stageLine={stageLine} size="hero" ariaLabel={accessibleName} />;
}
