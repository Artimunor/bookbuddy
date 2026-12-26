import type { CustomerLiveVisit } from "@plannearby/api-contract";
import { Card, CrewDots, LiveCapsule } from "../../ui";
import { dayLine, type T, visitLabels } from "../now/common";
import type { Times } from "../time";
import { useArrivalExpired } from "./arrival";
import { visitHeadline } from "./headline";

export function VisitStatus({ visit, t, times }: { visit: CustomerLiveVisit; t: T; times: Times }) {
  const { live, siteZone } = visit;
  const { status } = live;
  const travel = status === null ? visit.moments.find(({ kind }) =>
    kind === "on_the_way" || kind === "arrival_revised" || kind === "arrival_withdrawn" || kind === "cover_arranging") : undefined;
  const expiredArrival = (travel?.kind === "on_the_way" || travel?.kind === "arrival_revised") &&
    live.source?.at === travel.recordedAt ? travel.band : undefined;
  const arrival = live.arrival?.band ?? expiredArrival;
  const estimateExpired = useArrivalExpired(status === "on_the_way" ? arrival?.endsAt : undefined);
  const estimatePassed = !!expiredArrival || estimateExpired;
  const hasSource = !!live.source;
  const state = visitHeadline(t, { status, hasSource, estimatePassed });
  const hasConfirmedCrew = visit.confirmedCrewNames.length > 0;
  const step = estimatePassed && live.step === "on_the_way" ? hasConfirmedCrew ? "confirmed" : null : live.step;
  const band = estimatePassed ? arrival : status === "on_the_way" ? arrival ?? visit.window
    : status === "confirmed" || (!status && !hasSource) ? visit.window : null;
  const clocks = band ? times.clock(band.startsAt, siteZone, { end: band.endsAt, show: "time" }) : undefined;
  const source = live.source ? times.text(live.source.at, siteZone, { show: "short" }) : "";
  const provenance = live.source?.sharedByName ? t("web.portal.schedule.shared", { name: live.source.sharedByName, time: source }) : source;
  const gap = status === "cover_arranging" || status === "no_crew_available";
  const crew = estimatePassed ? "confirmed" : status === "on_site" || status === "working" ? "on-site" : status === "on_the_way" ? "on-the-way" : gap ? "gap" : "confirmed";

  return <>
    <LiveCapsule ariaLabel={state.label} source={visit.providerName} reference={visit.job.reference}
      state={state} clocks={clocks} provenance={provenance} stageLine={dayLine(visitLabels(t), step, t)} />
    {live.nextUpdateAt && <p className="text-supporting text-muted">{t("web.portal.schedule.updateBy", { time: times.text(live.nextUpdateAt, siteZone) })}</p>}
    {hasConfirmedCrew && <Card title={t("web.portal.schedule.crew")}><CrewDots
      people={visit.confirmedCrewNames.map((name, i) => ({ id: String(i), name, initials: name.split(/\s+/).map(x => x[0]).join("").slice(0, 2).toUpperCase(), role: "", tone: i % 2 ? "d" : "b" }))}
      status={crew} statusLabel={state.label} /></Card>}
  </>;
}
