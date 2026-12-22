import type { HomeProjection } from "@plannearby/api-contract";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ActionLink, Card, EmptyState, ErrorState, Glyph, LoadingState, NeedsYouCard, Stamp } from "../../ui";
import { liveVisitPath, splitUpcomingVisits } from "../live/navigation";
import { VisitSummaryCard } from "../live/summary";
import { useUnreadFeed } from "../session/unread";
import { Booking, claimed, Frame, jobTitle, momentGlyph, momentLabel, money, PortalClock, usePortal, usePortalViewerZone } from "./common";

type Home = Extract<HomeProjection, { audience: "customer" }>;
export function Now() {
  const { jobs, locale, t, bootstrap, activeContext } = usePortal();
  const viewerZone = usePortalViewerZone();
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
  // A recent event carries only its job's id; the job's name is known only when the job is also live, waiting on the customer or upcoming.
  const zones = new Map<string, string>();
  const names = new Map<string, string>();
  if (data?.recent.length) {
    for (const group of [data.liveVisits, data.decisions, data.upcoming]) {
      for (const item of group) {
        if (item.siteZone) zones.set(item.jobId, item.siteZone);
        const where = "place" in item ? item.place.alias : item.reference;
        names.set(item.jobId, [jobTitle(t, item.title, item.reference), where].join(" · "));
      }
    }
  }
  const visits = data ? splitUpcomingVisits(data, Date.now()) : null;
  const empty = data !== null && !data.liveVisits.length && !data.decisions.length && !data.upcoming.length && !data.recent.length;
  const newRequest = <ActionLink className="bb-ask" to="/portal/new/describe" variant="secondary">{t("web.portal.ps.description")}<Glyph name="next" /></ActionLink>;
  return <Frame current="now" title={t("web.portal.work.now")}><h1 className="text-page-title">{t("web.portal.work.now")}</h1>
    {!data && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration((n) => n + 1)} />}
    {data && <>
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
        return <NeedsYouCard key={decision.recordId} title={jobTitle(t, decision.title, decision.reference)} detail={[decision.reference, decision.amount && money(locale, decision.amount.minor, decision.amount.currency)].filter(Boolean).join(" · ")} deadline={decision.dueAt === null ? undefined : <PortalClock at={decision.dueAt} zone={decision.siteZone} locale={locale} viewerZone={viewerZone} />} action={{ label, to }} />;
      })}</section>}
      {visits && visits.today.length > 0 && <section className="space-y-3">
        <h2 className="text-section-title">{t("web.portal.work.todayVisits")}</h2>
        {visits.today.filter(claimed).map((item) => <VisitSummaryCard key={item.nextVisit.visitId} item={item} to={liveVisitPath(item.jobId, item.nextVisit.visitId)}
          t={t} locale={locale} viewerZone={viewerZone} bookedWindow={item.nextVisit.window} />)}
      </section>}
      {visits && visits.later.length > 0 && <section className="space-y-3"><h2 className="text-section-title">{t("web.portal.work.upcoming")}</h2>{visits.later.map((item) => <Booking key={item.jobId} item={item} viewerZone={viewerZone} />)}</section>}
      {empty ? <Card><EmptyState title={t("web.portal.work.noActiveBookings")} glyph="calendar" action={<ActionLink to="/portal/new/describe">{t("web.portal.ps.describe")}</ActionLink>} /></Card> : newRequest}
    </>}
    {(data || failed) && <ActionLink className="bb-ask" to="/portal/market" variant="secondary">
      <Glyph name="crew" />
      <span className="min-w-0 flex-1">
        {t("shared.market.title")}
        <span className="block text-supporting text-muted">{t("shared.market.intro")}</span>
      </span>
      <Glyph name="next" />
    </ActionLink>}
    {data && data.recent.length > 0 && <Card title={t("web.portal.work.latest")}><div className="bb-moments text-ink [&_.bb-stamp]:animate-none">{data.recent.map((moment) =>
      <Link key={`${moment.recordId}-${moment.at}`} className="bb-moment-link" to={`/portal/jobs/${encodeURIComponent(moment.jobId)}`}>
        <Stamp kind="system" glyph={momentGlyph(moment.kind)} title={momentLabel(t, moment.kind)} context={names.get(moment.jobId)} time={<PortalClock at={moment.at} zone={zones.get(moment.jobId) ?? null} locale={locale} viewerZone={viewerZone} />} actor={moment.by ? { name: moment.by, role: "" } : undefined} />
      </Link>,
    )}</div></Card>}
  </Frame>;
}
