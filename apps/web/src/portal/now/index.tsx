import type { HomeProjection } from "@plannearby/api-contract";
import { useEffect, useState } from "react";
import { ActionLink, Button, Card, Glyph, NeedsYouCard, Stamp, StatusBanner } from "../../ui";
import { liveVisitPath, splitUpcomingVisits } from "../live/navigation";
import { VisitSummaryCard } from "../live/summary";
import { Booking, claimed, Frame, jobTitle, momentLabel, money, PortalClock, usePortal, usePortalViewerZone } from "./common";

type Home = Extract<HomeProjection, { audience: "customer" }>;
export function Now() {
  const { jobs, locale, t, bootstrap, activeContext } = usePortal();
  const viewerZone = usePortalViewerZone();
  const [data, setData] = useState<Home | null>(null);
  const [failed, setFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null); setFailed(false);
    void jobs.getHome({}, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok && result.data.audience === "customer") setData(result.data); else setFailed(true);
    });
    return () => controller.abort();
  }, [jobs, generation, bootstrap?.sessionId, activeContext?.contextId]);
  const zones = new Map<string, string>();
  if (data?.recent.length) {
    for (const group of [data.liveVisits, data.decisions, data.upcoming]) {
      for (const item of group) if (item.siteZone) zones.set(item.jobId, item.siteZone);
    }
  }
  const visits = data ? splitUpcomingVisits(data, Date.now()) : null;
  return <Frame current="now" title={t("web.portal.work.now")}><h1 className="text-page-title">{t("web.portal.work.now")}</h1>
    <ActionLink className="bb-ask" to="/portal/market" variant="secondary">
      <Glyph name="crew" />
      <span className="min-w-0 flex-1">
        {t("shared.market.title")}
        <span className="block text-supporting text-muted">{t("shared.market.intro")}</span>
      </span>
      <Glyph name="next" />
    </ActionLink>
    {!data && !failed && <p role="status">{t("web.portal.work.loading")}</p>}
    {failed && <StatusBanner title={t("web.portal.work.failed")} tone="critical" action={<Button onClick={() => setGeneration((n) => n + 1)}>{t("web.portal.work.retry")}</Button>} />}
    {data && <>
      <ActionLink className="bb-ask" to="/portal/new/describe" variant="secondary">{t("web.portal.ps.description")}<Glyph name="next" /></ActionLink>
      {data.liveVisits.length > 0 && <section className="space-y-3">
        <h2 className="text-section-title">{t("web.portal.work.live")}</h2>
        {data.liveVisits.map((item) => <VisitSummaryCard key={item.visit.visitId} item={item} to={liveVisitPath(item.jobId, item.visit.visitId)}
          t={t} locale={locale} viewerZone={viewerZone} />)}
      </section>}
      {data.decisions.length > 0 && <section className="space-y-3"><h2 className="text-section-title">{t("web.portal.work.needsYou")}</h2>{data.decisions.map((decision) => {
        const jobBase = `/portal/jobs/${encodeURIComponent(decision.jobId)}`;
        const to = decision.kind === "review_quote" ? `${jobBase}/quote/${encodeURIComponent(decision.recordId)}`
          : decision.kind === "pick_window" || decision.kind === "review_revised_visit" ? `${jobBase}/windows`
          : decision.kind === "review_change" ? `${jobBase}/change/${encodeURIComponent(decision.recordId)}`
          : decision.kind === "review_completion" || decision.kind === "sign_off" ? `${jobBase}/completion`
          : decision.kind === "see_bill" ? `${jobBase}/bill`
          : jobBase;
        const label = decision.kind === "review_quote" ? t("web.portal.work.reviewQuote")
          : decision.kind === "pick_window" ? t("web.portal.schedule.windows")
          : decision.kind === "review_revised_visit" ? t("web.portal.schedule.acceptWindow")
          : decision.kind === "review_change" ? t("web.portal.schedule.change")
          : decision.kind === "review_completion" || decision.kind === "sign_off" ? t("web.portal.closeout.review")
          : decision.kind === "see_bill" ? t("web.portal.closeout.seeBill")
          : t("web.portal.work.open");
        return <NeedsYouCard key={decision.recordId} title={label} detail={[jobTitle(t,decision.title,decision.reference), decision.reference, decision.amount && money(locale, decision.amount.minor, decision.amount.currency)].filter(Boolean).join(" · ")} deadline={decision.dueAt === null ? undefined : <PortalClock at={decision.dueAt} zone={decision.siteZone} locale={locale} viewerZone={viewerZone} />} action={{ label, to }} />;
      })}</section>}
      {visits && visits.today.length > 0 && <section className="space-y-3">
        <h2 className="text-section-title">{t("web.portal.work.todayVisits")}</h2>
        {visits.today.filter(claimed).map((item) => <VisitSummaryCard key={item.nextVisit.visitId} item={item} to={liveVisitPath(item.jobId, item.nextVisit.visitId)}
          t={t} locale={locale} viewerZone={viewerZone} bookedWindow={item.nextVisit.window} />)}
      </section>}
      {visits && visits.later.length > 0 && <section className="space-y-3"><h2 className="text-section-title">{t("web.portal.work.upcoming")}</h2>{visits.later.map((item) => <Booking key={item.jobId} item={item} viewerZone={viewerZone} />)}</section>}
      {data.recent.length > 0 && <Card title={t("web.portal.work.latest")}><div className="bb-moments text-ink [&_.bb-stamp]:animate-none">{data.recent.map((moment) =>
        <Stamp key={`${moment.recordId}-${moment.at}`} kind="system" title={momentLabel(t, moment.kind)} time={<PortalClock at={moment.at} zone={zones.get(moment.jobId) ?? null} locale={locale} viewerZone={viewerZone} />} actor={moment.by ? { name: moment.by, role: "" } : undefined} />,
      )}</div></Card>}
      {!data.liveVisits.length && !data.decisions.length && !data.upcoming.length && !data.recent.length && <Card>{t("web.portal.work.noActiveBookings")}</Card>}
    </>}
  </Frame>;
}
