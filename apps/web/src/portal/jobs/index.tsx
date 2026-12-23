import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, type To } from "react-router";
import { ActionLink, Button, Card, Dialog, Glyph, JobLine, Stamp, StatusBanner } from "../../ui";
import { ErrorState, LoadingState } from "../../ui/states";
import { claimed, jobTitle, Frame, line, momentGlyph, momentLabel, money, PortalClock, stageLabel, usePortal, usePortalViewerZone, visitLabels, type T } from "../now/common";
import { jobHomeVisitLinks, liveVisitPath, visitOnSiteDay } from "../live/navigation";
import { VisitSummaryCard } from "../live/summary";
import { takeCheckedOpening } from "../notifications/handoff";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { visitCalendar } from "./calendar";
import { calendarVisit, manageActions, nextAction, records, type NextActionId, type RecordRow, type WholeJob } from "./hub";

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

function Row({ to, label, detail }: { to: To; label: string; detail?: ReactNode }) {
  return <li><Link to={to} className="flex min-h-11 items-center justify-between gap-3">
    <span className="min-w-0"><span className="block text-label" dir="auto">{label}</span>{detail && <span className="block text-supporting text-muted" dir="auto">{detail}</span>}</span>
    <Glyph name="chevron" />
  </Link></li>;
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
    case "messages": return <Row to={row.to} label={t("web.portal.work.messages")} />;
    case "quote": return <Row to={row.to} label={t("web.portal.work.quote")}
      detail={[t("web.portal.work.version", { version: row.quote.version }), money(locale, row.quote.total.minor, row.quote.total.currency), quoteState(t, row.quote.state)].join(" · ")} />;
    case "change": {
      const { delta, state } = row.change;
      const amount = `${delta.minor > 0 ? "+" : ""}${money(locale, delta.minor, delta.currency)}`;
      const status = state === "issued" ? t("web.portal.work.needsYou") : state === "approved" ? t("web.portal.work.approved") : t("web.portal.work.declined");
      return <Row to={row.to} label={t("web.portal.hub.change")} detail={`${amount} · ${status}`} />;
    }
    case "completion": return <Row to={row.to} label={t("web.portal.hub.completion")} detail={t("web.portal.hub.completionState", { state: row.completion.state })} />;
    case "bill": {
      const { status, total } = row.bill;
      const label = status === "due" ? t("web.portal.closeout.billDueDate") : status === "checking" ? t("shared.notice.billChecking") : t("web.portal.work.paid");
      return <Row to={row.to} label={t("web.portal.closeout.bill")} detail={`${money(locale, total.minor, total.currency)} · ${label}`} />;
    }
    case "case": return <Row to={row.to} label={t("web.portal.hub.case", { reference: row.item.reference })} detail={t("web.portal.hub.caseState", { state: row.item.state })} />;
    case "rating": return row.rating === "open"
      ? <Row to={row.to} label={t("web.portal.closeout.rating")} />
      : <Row to={row.to} label={t("web.portal.hub.rating")} detail={t("web.portal.closeout.sent")} />;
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
  const viewerZone = usePortalViewerZone();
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
  const todayWindow = !job || job.visit || !visitLinks?.live ? undefined : job.tripVisit?.window
    ?? (nextVisit && nextVisit.visitId === job.todayVisitId && (job.live || visitOnSiteDay(nextVisit.window, job.siteZone, Date.now()))
      ? nextVisit.window : undefined);
  const waiting = job?.nextStep?.kind === "wait_for_provider";
  const withdrawing = withdraw.state === "sending" || withdraw.state === "checking";
  const action = job ? nextAction(job) : null;
  const rows = job ? records(job) : [];
  const manage = job ? manageActions(job) : null;
  const canWithdraw = waiting && job?.state === "open";
  const showManage = !!manage && !!(manage.cancel || manage.reportProblem || manage.requestAgain || canWithdraw);
  // A closed job has neither a visit to show nor a crew to wait for, so its Details card would be a bare heading.
  const showVisit = !!job && (!!job.nextVisit || job.state === "open");
  const showCrew = !!job && (!!job.foremanName || job.state === "open");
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
  return <Frame title={job ? jobTitle(t, job.title, job.reference) : t("web.portal.work.untitled")}><Link to="/portal/bookings">{t("web.portal.work.bookings")}</Link>
    {!job && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration((n) => n + 1)} />}
    {job && <><header className="space-y-1"><h1 className="text-page-title" dir="auto">{jobTitle(t, job.title, job.reference)}</h1><p className="text-supporting text-muted"><bdi>{job.reference}</bdi> · <bdi>{job.place.alias}</bdi></p>
        {job.siteAddress !== undefined && <p className="text-supporting text-muted" dir="auto">{job.siteAddress ?? t("shared.job.addressNotRecorded")}</p>}</header>
      {visitLinks?.live && claimed(job)
        ? <><VisitSummaryCard item={job} to={visitLinks.live} t={t} locale={locale} viewerZone={viewerZone} bookedWindow={todayWindow} live={job.live || !!job.tripVisit} />
          {!!job.otherLiveVisits?.length && <Card><ul className="bb-inset-list">{job.otherLiveVisits.map(({ visitId, window, status }) =>
            <Row key={visitId} to={liveVisitPath(id, visitId)} label={status ? visitLabels(t)[status] : t("web.portal.work.visit")}
              detail={<PortalClock at={window.startsAt} end={window.endsAt} zone={job.siteZone} locale={locale} viewerZone={viewerZone} />} />)}</ul></Card>}
          {actionButton}</>
        : <Card><div className="space-y-3">
          <p className="text-supporting text-muted" dir="auto">{job.providerName ?? t("web.portal.work.waitingForProvider")}</p>
          <h2 className="text-page-title">{job.journey.cancelled ? t("web.portal.work.cancelled") : stageLabel(t, job.journey.step)}</h2>
          {job.journey.cancelled && job.cancellation && <PortalClock at={job.cancellation.at} zone={job.siteZone} locale={locale} viewerZone={viewerZone} />}
          {detail && <p>{detail}</p>}
          {actionButton}
          <JobLine {...line(t, job.journey)} labelAll />
        </div></Card>}
      {withdraw.state === "failed" && <p role="alert">{t("web.portal.work.notRecorded")}</p>}
      {withdraw.state === "checking" && <StatusBanner title={t("web.portal.work.checking")} action={<Button onClick={withdraw.check}>{t("web.portal.work.checkAgain")}</Button>} />}
      <PendingReceiptNotice state={withdraw.state} />
      <Dialog open={confirmWithdraw} onOpenChange={setConfirmWithdraw} title={t("web.portal.work.withdrawRequest")} description={t("web.portal.work.withdrawRequestEffect")} closeLabel={t("web.portal.work.close")}>
        <Button disabled={withdrawing} onClick={() => { setConfirmWithdraw(false); withdraw.start({ operationId: crypto.randomUUID() }); }}>{t("web.portal.work.withdrawRequest")}</Button>
      </Dialog>
      {(showVisit || showCrew) && <Card title={t("web.portal.hub.details")}><div className="bb-inset-list">
        {showVisit && <div><h3 className="text-label">{t("web.portal.work.visit")}</h3>
          {job.nextVisit
            ? <Link to={`/portal/jobs/${encodeURIComponent(id)}/windows`}><PortalClock at={job.nextVisit.window.startsAt} end={job.nextVisit.window.endsAt} zone={job.siteZone} locale={locale} viewerZone={viewerZone} /></Link>
            : <p>{t("web.portal.work.noVisit")}</p>}
          {calendar && <Button variant="text" className="-ms-3.5" onClick={addToCalendar}>{t("web.portal.hub.addToCalendar")}</Button>}
        </div>}
        {showCrew && <div><h3 className="text-label">{t("web.portal.work.crew")}</h3><p dir="auto">{job.foremanName ?? t("web.portal.work.noCrew")}</p></div>}
      </div></Card>}
      {rows.length > 0 && <Card title={t("web.portal.hub.records")}><ul className="bb-inset-list">
        {rows.map((row) => <RecordLine key={row.kind === "case" ? row.item.caseId : row.kind} row={row} locale={locale} t={t} />)}
      </ul></Card>}
      {manage && showManage && <Card title={t("web.portal.hub.manage")}><ul className="bb-inset-list">
        {manage.reportProblem && <Row to={manage.reportProblem} label={t("web.portal.closeout.problem")} />}
        {manage.cancel && <Row to={manage.cancel} label={t("web.portal.schedule.manage")} />}
        {manage.requestAgain && <li><Button variant="text" className="-ms-3.5" onClick={() => navigate("/portal/new/describe", { state: manage.requestAgain })}>{t("web.portal.hub.requestAgain")}</Button></li>}
        {canWithdraw && <li><Button variant="text" className="-ms-3.5" disabled={withdrawing} pending={withdraw.state === "sending"} onClick={() => setConfirmWithdraw(true)}>{t("web.portal.work.withdrawRequest")}</Button></li>}
      </ul></Card>}
      {job.history.items.length > 0 && <Card title={t("web.portal.work.history")}><div className="bb-moments">
        {job.history.items.map((moment) => <Stamp key={`${moment.recordId}-${moment.at}`} kind="system" glyph={momentGlyph(moment.kind)} title={momentLabel(t, moment.kind)} time={<PortalClock at={moment.at} zone={job.siteZone} locale={locale} viewerZone={viewerZone} />} actor={moment.by ? { name: moment.by, role: "" } : undefined} />)}
      </div></Card>}
    </>}
  </Frame>;
}
