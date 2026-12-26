import type { HomeProjection } from "@plannearby/api-contract";
import { useEffect, useState } from "react";
import { ActionLink, ErrorState, LoadingState, Row, RowList, Section, TwoClock } from "../../ui";
import { liveVisitPath, splitUpcomingVisits } from "../live/navigation";
import { VisitSummaryCard } from "../live/summary";
import { useUnreadFeed } from "../session/unread";
import { claimed, Frame, jobTitle, momentGlyph, momentLabel, PortalClock, usePortal, useTimes, visitLabels, type T } from "./common";
import { Decision, decisionAmount, decisionDeadline, decisionPath, decisionStatus } from "./decision";
import { Dotted, TopHeader } from "./header";
import "./styles.css";

type Home = Extract<HomeProjection, { audience: "customer" }>;
const latestShown = 5;

function jobAndPlace(t: T, { title, reference, place }: { title: string | null; reference: string; place?: { alias: string } }) {
  return [jobTitle(t, title, reference), place?.alias].filter(Boolean).join(" · ");
}

function Marketplace({ t }: { t: T }) {
  return <Row to="/portal/market" lead="crew" title={t("shared.market.title")} detail={t("shared.market.intro")} />;
}

function Start({ t, newcomer }: { t: T; newcomer: boolean }) {
  return <>
    <div className="now-welcome">
      <section className="bb-card now-start" aria-labelledby="now-start">
        <h2 id="now-start">{t("web.portal.ps.description")}</h2>
        <p>{newcomer ? t("web.portal.ps.anyLanguage") : t("web.portal.work.startRequest")}</p>
        <div><ActionLink to="/portal/new/describe">{t("web.portal.ps.describe")}</ActionLink></div>
      </section>
      {newcomer && <Section title={t("web.portal.work.howItWorks")}>
        <ol className="bb-steps now-steps">
          {[
            [t("web.portal.help.guide.customer.requestTitle"), t("web.portal.work.startRequest")],
            [t("web.portal.help.guide.customer.quoteTitle"), t("web.portal.work.startQuote")],
            [t("web.portal.help.guide.customer.timeTitle"), t("web.portal.work.startVisit")],
          ].map(([title, body], index) => <li key={title}>
            <span className="bb-steps-mark" aria-hidden="true">{index + 1}</span>
            <div><h3 className="text-label">{title}</h3><p>{body}</p></div>
          </li>)}
        </ol>
      </Section>}
    </div>
    <RowList>
      {newcomer && <Row to="/portal/help" lead="info" title={t("web.public.nav.help")} detail={t("web.portal.help.guide.intro")} />}
      <Marketplace t={t} />
    </RowList>
  </>;
}

export function Now() {
  const { jobs, locale, t, bootstrap, activeContext } = usePortal();
  const times = useTimes();
  const unread = useUnreadFeed();
  const [data, setData] = useState<Home | null>(null);
  const [failed, setFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null); setFailed(false);
    void jobs.getHome({}, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok && result.data.audience === "customer") { setData(result.data); unread.seed(result.data); } else setFailed(true);
    });
    return () => controller.abort();
  }, [jobs, generation, bootstrap?.sessionId, activeContext?.contextId]);
  const title = t("web.portal.work.now");
  if (!data) return <Frame current="now" title={title}>
    {failed ? <>
      <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration((n) => n + 1)} />
      <RowList><Marketplace t={t} /></RowList>
    </> : <LoadingState label={t("web.portal.work.loading")} />}
  </Frame>;

  const { liveVisits, decisions } = data;
  const { today, later } = splitUpcomingVisits(data, Date.now());
  const visitsToday = today.filter(claimed);
  const recent = data.recent.slice(0, latestShown);
  // A recent event carries only its job's id; the job's name is known only when the job is also live, waiting on the customer or upcoming.
  const known = new Map<string, { zone: string | null; name: string }>();
  for (const group of [liveVisits, decisions, data.upcoming]) {
    for (const item of group) known.set(item.jobId, { zone: item.siteZone, name: jobAndPlace(t, item) });
  }
  // These rows record what happened, and some come without a site zone, so all of them use the reader's clock. It is named only
  // where a bare time stands on a page that also shows a site's different one.
  const readerTime = (at: number) => times.clock(at, null, { show: "short" }).main;
  const namesReader = recent.some(({ at }) => readerTime(at).value === times.clock(at, null, { show: "time" }).main.value)
    && [...known.values()].some(({ zone }) => zone && times.clock(Date.now(), zone, { show: "short" }).main.zoneLabel);
  const [firstLive, ...otherLive] = liveVisits;
  const [firstDecision, ...otherDecisions] = decisions;
  const leadToday = !firstLive && !firstDecision ? visitsToday[0] : undefined;
  const rowsToday = leadToday ? visitsToday.slice(1) : visitsToday;
  const waiting = !!firstLive || !!firstDecision;
  const nextVisit = !waiting && !visitsToday.length ? later[0] : undefined;
  const rowsLater = nextVisit ? later.slice(1) : later;
  const start = !waiting && !data.upcoming.length;

  return <Frame current="now" title={title}
    header={<TopHeader t={t} title={title} action={!start} context={!waiting && !visitsToday.length && (data.upcoming.length > 0 || recent.length > 0) && t("web.portal.work.nothingWaiting")} />}
    aside={recent.length > 0 && <Section title={t("web.portal.work.latest")}
      action={namesReader && <span className="text-supporting text-muted">{times.clock(Date.now(), null).main.zoneLabel}</span>}><RowList>
      {recent.map((moment) => <Row key={`${moment.recordId}-${moment.at}`} to={`/portal/jobs/${encodeURIComponent(moment.jobId)}`}
        lead={momentGlyph(moment.kind)} title={momentLabel(t, moment.kind)}
        detail={<Dotted>{known.get(moment.jobId)?.name ?? moment.by}<TwoClock main={readerTime(moment.at)} /></Dotted>} />)}
    </RowList></Section>}>
    {firstDecision && <Section title={t("web.portal.work.needsYou")}>
      <Decision t={t} level={3} featured={!firstLive} kind={firstDecision.kind} to={decisionPath(firstDecision.jobId, firstDecision.kind, firstDecision.recordId)}
        subject={jobAndPlace(t, firstDecision)} reference={firstDecision.reference} amount={decisionAmount(locale, firstDecision.kind, firstDecision.amount)}
        detail={firstDecision.dueAt === null && firstDecision.sent.by
          ? [t("web.portal.work.sent", { name: firstDecision.sent.by, date: times.text(firstDecision.sent.at, firstDecision.siteZone, { show: "short" }) })]
          : decisionDeadline(t, times, firstDecision.kind, firstDecision.dueAt, firstDecision.siteZone)} />
      {otherDecisions.length > 0 && <div className="decision-rows amount-rows"><RowList>{otherDecisions.map((item) => {
        const status = decisionStatus(t, item.kind);
        return <Row key={item.recordId} to={decisionPath(item.jobId, item.kind, item.recordId)} lead={status.glyph ?? "decision"} title={status.label}
          detail={<Dotted>{jobAndPlace(t, item)}{decisionDeadline(t, times, item.kind, item.dueAt, item.siteZone)}</Dotted>}
          end={item.amount && <bdi>{decisionAmount(locale, item.kind, item.amount)}</bdi>} />;
      })}</RowList></div>}
    </Section>}
    {firstLive && <Section title={t("web.portal.work.live")}>
      <VisitSummaryCard item={firstLive} to={liveVisitPath(firstLive.jobId, firstLive.visit.visitId)} t={t} times={times} />
      {otherLive.length > 0 && <RowList>{otherLive.map((item) => <Row key={item.visit.visitId} to={liveVisitPath(item.jobId, item.visit.visitId)} lead="van"
        title={item.visit.step ? visitLabels(t)[item.visit.status] : t("web.portal.work.eventVisitBooked")} detail={[jobAndPlace(t, item), item.providerName].join(" · ")}
        end={(!item.visit.step || item.visit.status === "on_the_way") && <>
          {item.visit.status === "on_the_way" && <>{t("web.portal.schedule.current")}: </>}
          <PortalClock at={item.visit.window.startsAt} end={item.visit.window.endsAt} zone={item.siteZone} show="time" />
        </>} />)}</RowList>}
    </Section>}
    {visitsToday.length > 0 && <Section title={t("web.portal.work.todayVisits")}>
      {leadToday && <VisitSummaryCard item={leadToday} to={liveVisitPath(leadToday.jobId, leadToday.nextVisit.visitId)} t={t} times={times} bookedWindow={leadToday.nextVisit.window} />}
      {rowsToday.length > 0 && <RowList>{rowsToday.map((item) => <Row key={item.jobId} to={liveVisitPath(item.jobId, item.nextVisit.visitId)}
        lead="calendar" title={jobAndPlace(t, item)} detail={item.providerName}
        end={<PortalClock at={item.nextVisit.window.startsAt} end={item.nextVisit.window.endsAt} zone={item.siteZone} show="time" />} />)}</RowList>}
    </Section>}
    {later.length > 0 && <Section title={t("web.portal.work.upcoming")}>
      {nextVisit && <article className="bb-card now-next">
        <p className="decision-card-subject"><bdi>{jobAndPlace(t, nextVisit)}</bdi><bdi className="tabular-nums">{nextVisit.reference}</bdi></p>
        <h3><TwoClock {...times.clock(nextVisit.nextVisit.window.startsAt, nextVisit.siteZone, { end: nextVisit.nextVisit.window.endsAt })} size="display" /></h3>
        {nextVisit.providerName && <p>{nextVisit.providerName}</p>}
        <div><ActionLink variant="secondary" to={`/portal/jobs/${encodeURIComponent(nextVisit.jobId)}`}>{t("web.portal.hub.visitDetails")}</ActionLink></div>
      </article>}
      {rowsLater.length > 0 && <RowList>{rowsLater.map((item) => <Row key={item.jobId} to={`/portal/jobs/${encodeURIComponent(item.jobId)}`} lead="calendar"
      title={jobAndPlace(t, item)} detail={item.providerName} end={<PortalClock at={item.nextVisit.window.startsAt} end={item.nextVisit.window.endsAt} zone={item.siteZone} />} />)}</RowList>}
    </Section>}
    {start && <Start t={t} newcomer={!recent.length} />}
  </Frame>;
}
