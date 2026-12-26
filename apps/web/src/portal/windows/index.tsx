import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { ActionLink, Button, Card, ChoiceGroup, Dialog, EmptyState, ErrorState, FactList, Glyph, LoadingState, Row, RowList, Section, StatusBanner, TwoClock } from "../../ui";
import { jobTitle, Frame, money, PortalClock, usePortal, useTimes } from "../now/common";
import "../quote/styles.css";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { currentVisit, useWindows } from "./common";
import { bookingStage, otherVisits, pickVisit, replyDeadlines, visitExit } from "./pick";

export function Windows() {
  const { id = "" } = useParams(); const [search] = useSearchParams(); const { t, locale } = usePortal(); const times = useTimes();
  const { data, setData, serverAhead, schedule, failed, refresh } = useWindows(id);
  // Once a window is confirmed its link no longer matches an offer, so the visit found first stays: the page must not jump to another one.
  const opened = useRef<{ link: string; visit: string } | null>(null); const link = `${id}?${search}`;
  const { visit, gone } = pickVisit(data, search.get("visit") ?? (opened.current?.link === link ? opened.current.visit : null), search.get("window"));
  const current = gone ? currentVisit(data) : null;
  if (visit && data?.job.id === id && opened.current?.link !== link) opened.current = { link, visit: visit.id };
  const [selection, setSelection] = useState<string | null>(null); const [taken, setTaken] = useState(false); const [dialog, setDialog] = useState(false);
  const command = usePendingOperation(`window:${id}`, (p: { windowId: string; operationId: string; expectedRevision: number; approvedQuoteVersionId: string | null }) => schedule.confirmVisitWindow(p.windowId, { operationId: p.operationId, expectedRevision: p.expectedRevision, payload: { approvedQuoteVersionId: p.approvedQuoteVersionId } }), value => { setData(old => old ? { ...old, visits: old.visits.map(v => v.id === value.visit.id ? value.visit : v) } : old); setSelection(null); setDialog(false); }, code => { if (["CONFLICT", "STALE_REVISION", "NOT_FOUND"].includes(code)) { setTaken(true); setSelection(null); void refresh(); } }, {
    onCommitted: () => { setData(null); setSelection(null); setDialog(false); void refresh(); },
  });
  useEffect(() => { if (command.state === "checking" || command.state === "failed") setDialog(false); }, [command.state]);
  // Another visit of the same job opens in this same page, and nothing said or chosen about the last one holds for it.
  useEffect(() => { setSelection(null); setTaken(false); setDialog(false); }, [link]);
  useEffect(() => { if (!taken && visit?.offeredWindows.length === 1 && visit.offeredWindows[0]?.confirmationMode) setSelection(visit.offeredWindows[0].id); }, [visit?.id, visit?.revision, taken]);
  const windows = visit?.offeredWindows ?? []; const selected = windows.find(w => w.id === selection); const booked = visit?.bookedWindow; const busy = command.state === "sending" || command.state === "checking";
  const action = booked ? t("web.portal.schedule.acceptWindow") : t("web.portal.schedule.confirmWindow");
  const stage = visit && data ? bookingStage(visit, data.siteZone, Date.now() + serverAhead) : null;
  const others = otherVisits(data, visit);
  const exit = visitExit(visit, !!data?.withdrawalQuoteVersionId);
  const manage = `/portal/jobs/${encodeURIComponent(id)}/cancel${visit ? `?visit=${encodeURIComponent(visit.id)}` : ""}`;
  const proposed = windows.length > 0; const requested = visit?.rescheduleRequest?.state === "requested" ? visit.rescheduleRequest : null;
  const chooseBy = (at: number) => t("web.portal.work.chooseBy", { time: times.text(at, data?.siteZone ?? null) });
  // Windows sent together usually share one deadline, which then needs saying only once.
  const deadlines = replyDeadlines(windows);
  const facts = data && [
    ...(data.foremanName ? [{ label: t("web.portal.work.crew"), value: data.foremanName }] : []),
    ...(data.approvedQuote ? [{ label: t("web.portal.work.approvedQuote"), value: <>{t("web.portal.work.version", {version:data.approvedQuote.number})} · <bdi>{money(locale,data.approvedQuote.totalMinor,data.approvedQuote.currency)}</bdi></> }] : []),
  ];
  return <Frame title={(booked && !proposed) || visit?.state === "cancelled" ? t("web.portal.schedule.yourVisit") : t("web.portal.schedule.windows")} back={{ to: `/portal/jobs/${encodeURIComponent(id)}`, label: t("web.portal.closeout.back") }}
    context={data && `${jobTitle(t,data.job.title,data.job.reference)} · ${data.job.reference}`}
    status={!booked ? undefined : stage === "past" ? { label: t("web.portal.schedule.pastVisit"), glyph: "clock" } : booked.crewAvailability === "no_crew_available" ? { label: t("web.portal.schedule.noCrew"), tone: "critical" }
      : proposed || stage === "due" ? undefined : { label: t("web.portal.work.eventVisitBooked"), tone: "success", glyph: "calendar" }}
    asideFirst={!!booked && proposed}
    aside={facts && ((booked && proposed) || facts.length > 0) && <section className="bb-card decision-panel" aria-label={t("web.portal.hub.details")}>
      <FactList stacked items={[...(booked && proposed ? [{ label: t("web.portal.schedule.current"), value: <PortalClock at={booked.startsAt} end={booked.endsAt} zone={data!.siteZone} /> }] : []), ...facts]} />
    </section>}
    actions={proposed ? { primary: { label: action, disabled: !selected?.confirmationMode || busy, onClick: () => setDialog(true) } } : undefined}>
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => void refresh()} />}
    {!data && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {taken && <StatusBanner tone="attention" announce="assertive" title={t("web.portal.schedule.taken")} />}
    {command.state === "checking" && <StatusBanner tone="attention" title={t("web.portal.work.checking")} action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>} />}
    {command.state === "failed" && !taken && <StatusBanner tone="critical" announce="assertive" title={t("web.portal.work.notRecorded")} />}
    <PendingReceiptNotice state={command.state} />
    {data && <>
      {booked && !proposed && <Card>
        <p className="decision-when"><TwoClock {...times.clock(booked.startsAt, data.siteZone, { end: booked.endsAt })} size="display" /></p>
        <p className="mt-2">{stage === "ahead" ? t("web.portal.schedule.arrivalNote") : t("web.portal.schedule.arrivalPast")}</p>
      </Card>}
      {requested && <StatusBanner title={t("web.portal.schedule.requested")} detail={t("web.portal.schedule.replyBy", { time: times.text(requested.replyBy, data.siteZone) })} />}
      {proposed && <div className="decision-times">
        <ChoiceGroup label={t("web.portal.schedule.arriveWhen")} value={selection} disabled={busy} onValueChange={value => { setSelection(value); setTaken(false); }}
          options={[...windows].sort((a,b)=>a.startsAt-b.startsAt).map(w => ({
            value:w.id, disabled:!w.confirmationMode, label:<PortalClock at={w.startsAt} end={w.endsAt} zone={data.siteZone} />,
            ...(deadlines.each.has(w.id) ? { detail: chooseBy(w.expiresAt) } : {}),
          }))} />
        {deadlines.shared !== null && <p className="decision-check"><Glyph name="clock" />{chooseBy(deadlines.shared)}</p>}
        {booked && <p className="decision-line">{t("web.portal.schedule.keep")}</p>}
      </div>}
      {gone && <EmptyState glyph="clock" title={t("web.portal.schedule.taken")} action={(current?.offeredWindows.length || (current?.bookedWindow && current.state === "booked"))
        ? <ActionLink to={`/portal/jobs/${encodeURIComponent(id)}/windows`}>{current.offeredWindows.some(w => w.confirmationMode) ? t("web.portal.schedule.choose") : t("web.portal.schedule.yourVisit")}</ActionLink> : undefined} />}
      {visit?.state === "cancelled" && <StatusBanner title={t("web.portal.schedule.cancelledDone")} {...(visit.cancellation ? { detail: times.text(visit.cancellation.at, data.siteZone) } : {})} />}
      {!gone && !proposed && !booked && visit?.state !== "cancelled" && <EmptyState glyph="calendar" title={t("web.portal.schedule.none")} />}
      {exit === "manage" && <RowList><Row lead="replace" to={manage} title={t("web.portal.schedule.manage")} /></RowList>}
      {exit === "withdrawal" && <RowList><Row lead="decision" to={`/portal/jobs/${encodeURIComponent(id)}/withdrawal`} title={t("web.portal.schedule.withdrawal")} detail={t("web.portal.schedule.withdrawalExplain")} /></RowList>}
      {others.length > 0 && <Section title={t("web.portal.schedule.otherVisits")}><RowList>{others.map(other => {
        const offered = other.offeredWindows.some(w => w.confirmationMode);
        return <Row key={other.id} lead="calendar" to={`/portal/jobs/${encodeURIComponent(id)}/windows?visit=${encodeURIComponent(other.id)}`}
          title={other.bookedWindow ? offered ? t("web.portal.status.newTime") : t("web.portal.work.eventVisitBooked") : offered ? t("web.portal.schedule.choose") : t("web.portal.status.visitTimes")}
          detail={other.bookedWindow && <PortalClock at={other.bookedWindow.startsAt} end={other.bookedWindow.endsAt} zone={data.siteZone} />} />;
      })}</RowList></Section>}
      <Dialog open={dialog} onOpenChange={setDialog} title={action} closeLabel={t("web.portal.work.close")} footer={<Button disabled={!selected || !visit || busy} onClick={() => { if (selected && visit) command.start({windowId:selected.id, operationId:crypto.randomUUID(),expectedRevision:visit.revision,approvedQuoteVersionId:data.approvedQuote?.id ?? null}); }}>{action}</Button>}>
        <div className="space-y-4">
          <div>
            {selected && <p className="decision-when"><PortalClock at={selected.startsAt} end={selected.endsAt} zone={data.siteZone} /></p>}
            <p className="mt-1">{t("web.portal.schedule.arrivalNote")}</p>
          </div>
          {booked && <p>{t("web.portal.schedule.keep")}</p>}
          <p className="decision-line">{data.job.reference} · {jobTitle(t,data.job.title,data.job.reference)}</p>
        </div>
      </Dialog>
    </>}
  </Frame>;
}
