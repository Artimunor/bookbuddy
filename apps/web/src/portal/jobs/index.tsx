import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { ActionLink, Button, Card, Dialog, ErrorState, JobLine, LoadingState, Row, RowList, Stamp, StatusBanner } from "../../ui";
import { claimed, jobTitle, Frame, line, momentGlyph, momentLabel, money, PortalClock, stageLabel, usePortal, useTimes, visitLabels, type T } from "../now/common";
import { jobHomeVisitLinks, liveVisitPath, visitOnSiteDay } from "../live/navigation";
import { VisitSummaryCard } from "../live/summary";
import { takeCheckedOpening } from "../notifications/handoff";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { visitCalendar } from "./calendar";
import { calendarVisit, manageActions, nextAction, records, visitFact, type NextActionId, type RecordRow, type WholeJob } from "./hub";

function nextActionLabel(t: T, id: NextActionId) {
  switch (id) {
    case "reviewQuote": return t("web.portal.work.reviewQuote");
    case "chooseTime": return t("web.portal.schedule.chooseTime");
    case "reviewChange": return t("web.portal.schedule.change");
    case "reviewCompletion": return t("web.portal.closeout.review");
    case "seeBill": return t("web.portal.closeout.seeBill");
    case "openCase": return t("web.portal.hub.openCase");
    case "rate": return t("web.portal.closeout.rating");
  }
}

function quoteState(t: T, state: NonNullable<WholeJob["quote"]>["state"]) {
  switch (state) {
    case "approved": return t("web.portal.work.approved");
    case "declined": return t("web.portal.work.declined");
    case "superseded": return t("web.portal.work.replaced");
    case "withdrawn": return t("web.portal.work.withdrawn");
    case "issued": return t("web.portal.work.current");
  }
}

function RecordLine({ row, locale, t }: { row: RecordRow; locale: string; t: T }) {
  switch (row.kind) {
    case "messages": return <Row to={row.to} title={t("web.portal.work.messages")} />;
    case "quote": return <Row to={row.to} title={t("web.portal.work.quote")}
      detail={[t("web.portal.work.version", { version: row.quote.version }), money(locale, row.quote.total.minor, row.quote.total.currency), quoteState(t, row.quote.state)].join(" · ")} />;
    case "change": {
      const { delta, state } = row.change;
      const amount = `${delta.minor > 0 ? "+" : ""}${money(locale, delta.minor, delta.currency)}`;
      const status = state === "issued" ? t("web.portal.work.needsYou") : state === "approved" ? t("web.portal.work.approved") : t("web.portal.work.declined");
      return <Row to={row.to} title={t("web.portal.hub.change")} detail={`${amount} · ${status}`} />;
    }
    case "completion": return <Row to={row.to} title={t("web.portal.hub.completion")} detail={t("web.portal.hub.completionState", { state: row.completion.state })} />;
    case "bill": {
      const { status, total } = row.bill;
      const label = status === "due" ? t("web.portal.closeout.billDueDate") : status === "checking" ? t("shared.notice.billChecking") : t("web.portal.work.paid");
      return <Row to={row.to} title={t("web.portal.closeout.bill")} detail={`${money(locale, total.minor, total.currency)} · ${label}`} />;
    }
    case "case": return <Row to={row.to} title={t("web.portal.hub.case", { reference: row.item.reference })} detail={t("web.portal.hub.caseState", { state: row.item.state })} />;
    case "rating": return row.rating === "open"
      ? <Row to={row.to} title={t("web.portal.closeout.rating")} />
      : <Row to={row.to} title={t("web.portal.hub.rating")} detail={t("web.portal.closeout.sent")} />;
  }
}

function waitingDetail(t: T, step: WholeJob["nextStep"]) {
  switch (step?.kind) {
    case "wait_for_provider": return t("web.portal.work.waitingForProviderDetail");
    case "wait_for_quote": return t("web.portal.work.noQuote");
    case "wait_for_approver": return step.waitingOn ? t("web.portal.work.approver", { name: step.waitingOn }) : t("web.portal.work.notApprover");
    case "wait_for_windows": return t("web.portal.schedule.none");
    default: return null;
  }
}

function saveCalendar(name: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Safari starts the download after the click returns, so the object URL outlives it.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function JobHome() {
  const { id = "" } = useParams();
  const location = useLocation(); const navigate = useNavigate();
  const { jobs, locale, t, bootstrap, activeContext } = usePortal();
  const times = useTimes();
  const [job, setJob] = useState<WholeJob | null>(null);
  const [failed, setFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const leave = () => navigate("/portal/bookings", { replace: true });
  // A business may claim the request first; the refetch then shows the job with its provider.
  const withdraw = usePendingOperation(`withdraw-request:${id}`,
    (input: { operationId: string }) => jobs.withdrawRequest(id, { operationId: input.operationId, payload: {} }),
    leave, () => setGeneration((n) => n + 1), { onCommitted: leave });
  useEffect(() => {
    const checked = generation === 0 ? takeCheckedOpening(location.state, bootstrap?.sessionId, activeContext?.contextId ?? null) : null;
    if (checked?.kind === "job" && checked.record.audience === "customer" && checked.record.job.view === "whole" && checked.record.job.jobId === id) { setJob(checked.record.job); setFailed(false); return; }
    const controller = new AbortController(); setJob(null); setFailed(false);
    void jobs.getJob(id, { view: "whole" }, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok && result.data.audience === "customer" && result.data.job.view === "whole") setJob(result.data.job); else setFailed(true);
    });
    return () => controller.abort();
  }, [id, jobs, generation, location.state, bootstrap?.sessionId, activeContext?.contextId]);
  const visitLinks = job ? jobHomeVisitLinks(job) : null;
  const nextVisit = job?.nextVisit;
  const bookedWindow = !job || !visitLinks?.live ? undefined : job.tripVisit?.window
    ?? (nextVisit && nextVisit.visitId === (job.visit?.visitId ?? job.todayVisitId) && (job.live || visitOnSiteDay(nextVisit.window, job.siteZone, Date.now()))
      ? nextVisit.window : undefined);
  const waiting = job?.nextStep?.kind === "wait_for_provider";
  const withdrawing = withdraw.state === "sending" || withdraw.state === "checking";
  const action = job ? nextAction(job) : null;
  const rows = job ? records(job) : [];
  const manage = job ? manageActions(job) : null;
  const canWithdraw = waiting && job?.state === "open";
  const showManage = !!manage && !!(manage.cancel || manage.reportProblem || manage.requestAgain || canWithdraw);
  const fact = job ? visitFact(job) : "none";
  const showVisit = fact !== "none";
  const showCrew = showVisit || !!job?.foremanName;
  const calendar = job ? calendarVisit(job, Date.now()) : null;
  const detail = job ? waitingDetail(t, job.nextStep) : null;
  const addToCalendar = () => {
    if (!job) return;
    const now = Date.now();
    const visit = calendarVisit(job, now);
    if (!visit) return;
    saveCalendar(`${job.reference}.ics`, visitCalendar({
      ...visit, summary: [jobTitle(t, job.title, job.reference), job.providerName].filter(Boolean).join(" · "),
      location: job.place.alias, description: job.reference,
    }, now));
  };
  const actionButton = action && <ActionLink to={action.to}>{nextActionLabel(t, action.id)}</ActionLink>;
  const place = job && [job.reference, job.place.alias, job.siteAddress === undefined ? null : job.siteAddress ?? t("shared.job.addressNotRecorded")].filter(Boolean).join(" · ");
  const side = job && <>
    {(showVisit || showCrew) && <Card title={t("web.portal.hub.details")}><RowList>
      {job.nextVisit ? <Row lead="calendar" title={t("web.portal.work.visit")} detail={<PortalClock at={job.nextVisit.window.startsAt} end={job.nextVisit.window.endsAt} zone={job.siteZone} />} to={`/portal/jobs/${encodeURIComponent(id)}/windows`} />
        : showVisit && <Row lead="calendar" title={t("web.portal.work.visit")} detail={t("web.portal.work.noVisit")} />}
      {calendar && <Row title={t("web.portal.hub.addToCalendar")} onClick={addToCalendar} />}
      {showCrew && <Row lead="crew" title={t("web.portal.work.crew")} detail={job.foremanName ?? t("web.portal.work.noCrew")} />}
    </RowList></Card>}
    {manage && showManage && <Card title={t("web.portal.hub.manage")}><RowList>
      {manage.reportProblem && <Row to={manage.reportProblem} title={t("web.portal.closeout.problem")} />}
      {manage.cancel && <Row to={manage.cancel} title={t("web.portal.schedule.manage")} />}
      {manage.requestAgain && <Row title={t("web.portal.hub.requestAgain")} onClick={() => navigate("/portal/new/describe", { state: manage.requestAgain })} />}
      {canWithdraw && <Row title={t("web.portal.work.withdrawRequest")} disabled={withdrawing} pending={withdraw.state === "sending"} onClick={() => setConfirmWithdraw(true)} />}
    </RowList></Card>}
  </>;
  return <Frame title={job ? jobTitle(t, job.title, job.reference) : t("web.portal.work.untitled")} back={{ to: "/portal/bookings", label: t("web.portal.work.bookings") }} context={place} aside={side}>
    {!job && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration((n) => n + 1)} />}
    {job && <>
      {visitLinks?.live && claimed(job)
        ? <><VisitSummaryCard item={job} to={visitLinks.live} t={t} times={times} bookedWindow={bookedWindow} />
          {!!job.otherLiveVisits?.length && <RowList label={t("web.portal.work.live")}>{job.otherLiveVisits.map(({ visitId, window, status }) =>
            <Row key={visitId} to={liveVisitPath(id, visitId)} title={status ? visitLabels(t)[status] : t("web.portal.work.visit")}
              detail={<PortalClock at={window.startsAt} end={window.endsAt} zone={job.siteZone} />} />)}</RowList>}
          {actionButton && <div>{actionButton}</div>}</>
        : <Card><div className="space-y-3">
          <p className="text-supporting text-muted" dir="auto">{job.providerName ?? t("web.portal.work.waitingForProvider")}</p>
          <h2 className="text-page-title">{job.journey.cancelled ? t("web.portal.work.cancelled") : stageLabel(t, job.journey.step)}</h2>
          {job.journey.cancelled && job.cancellation && <PortalClock at={job.cancellation.at} zone={job.siteZone} />}
          {detail && <p>{detail}</p>}
          {actionButton}
          <JobLine {...line(t, job.journey)} labelAll />
        </div></Card>}
      {withdraw.state === "failed" && <p role="alert">{t("web.portal.work.notRecorded")}</p>}
      {withdraw.state === "checking" && <StatusBanner title={t("web.portal.work.checking")} action={<Button variant="secondary" onClick={withdraw.check}>{t("web.portal.work.checkAgain")}</Button>} />}
      <PendingReceiptNotice state={withdraw.state} />
      <Dialog open={confirmWithdraw} onOpenChange={setConfirmWithdraw} title={t("web.portal.work.withdrawRequest")} description={t("web.portal.work.withdrawRequestEffect")} closeLabel={t("web.portal.work.close")}>
        <Button disabled={withdrawing} onClick={() => { setConfirmWithdraw(false); withdraw.start({ operationId: crypto.randomUUID() }); }}>{t("web.portal.work.withdrawRequest")}</Button>
      </Dialog>
      {rows.length > 0 && <Card title={t("web.portal.hub.records")}><RowList>
        {rows.map((row) => <RecordLine key={row.kind === "case" ? row.item.caseId : row.kind} row={row} locale={locale} t={t} />)}
      </RowList></Card>}
      {job.history.items.length > 0 && <Card title={t("web.portal.work.history")}><div className="bb-moments">
        {job.history.items.map((moment) => <Stamp key={`${moment.recordId}-${moment.at}`} kind="system" glyph={momentGlyph(moment.kind)} title={momentLabel(t, moment.kind)} time={<PortalClock at={moment.at} zone={job.siteZone} />} actor={moment.by ? { name: moment.by, role: "" } : undefined} />)}
      </div></Card>}
    </>}
  </Frame>;
}
