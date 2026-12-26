import type { CustomerLiveVisit } from "@plannearby/api-contract";
import { Glyph, LiveCapsule, Row, RowList, Section } from "../../ui";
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
  const hasSource = !!live.source;
  const unreported = status === "confirmed" || (!status && !hasSource);
  const windowPassed = useArrivalExpired(status === "on_the_way" ? arrival?.endsAt : unreported ? visit.window.endsAt : undefined);
  const estimatePassed = !!expiredArrival || windowPassed;
  const state = visitHeadline(t, { status, hasSource, estimatePassed });
  const step = estimatePassed && live.step === "on_the_way" ? visit.confirmedCrewNames.length > 0 ? "confirmed" : null : live.step;
  const band = unreported ? visit.window : estimatePassed ? arrival : status === "on_the_way" ? arrival ?? visit.window : null;
  const clocks = band ? times.clock(band.startsAt, siteZone, { end: band.endsAt, show: "time" }) : undefined;
  // On the way, a time reads as the crew's estimate, so the booked window says that it is not one.
  const clocksLabel = status === "on_the_way" && !arrival ? t("web.portal.schedule.current") : undefined;
  const source = live.source ? times.text(live.source.at, siteZone, { show: "short" }) : "";
  const provenance = live.source?.sharedByName ? t("web.portal.schedule.shared", { name: live.source.sharedByName, time: source }) : source;

  return <div className="live-status">
    <LiveCapsule ariaLabel={state.label} source={visit.providerName} reference={visit.job.reference}
      state={state} clocks={clocks} clocksLabel={clocksLabel} provenance={provenance} stageLine={dayLine(visitLabels(t), step, t)} />
    {live.nextUpdateAt && <p className="live-next"><Glyph name="clock" />{t("web.portal.schedule.updateBy", { time: times.text(live.nextUpdateAt, siteZone, { show: "short" }) })}</p>}
  </div>;
}

export function initials(name: string) {
  return name.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();
}

export function VisitCrew({ visit: { confirmedCrewNames, foremanName }, t }: { visit: CustomerLiveVisit; t: T }) {
  if (!confirmedCrewNames.length) return null;
  const people = foremanName && !confirmedCrewNames.includes(foremanName) ? [foremanName, ...confirmedCrewNames] : confirmedCrewNames;
  return <div className="live-crew"><Section title={t("web.portal.schedule.crew")}>
    <RowList>
      {people.map((name, index) => <Row key={`${index}:${name}`} lead={{ initials: initials(name), tone: index % 2 ? "d" : "b" }}
        title={name} detail={name === foremanName && t("web.portal.work.crew")} />)}
    </RowList>
  </Section></div>;
}
