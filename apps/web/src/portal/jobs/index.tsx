import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { ActionLink, Button, Dialog, ErrorState, Glyph, JobLine, LoadingState, Row, RowList, Section, StatusBanner, TwoClock } from "../../ui";
import { claimed, jobStatus, jobTitle, Frame, line, momentGlyph, momentLabel, money, PortalClock, usePortal, useTimes, visitLabels, type T } from "../now/common";
import { Decision, decisionAmount, decisionDeadline, isDecision } from "../now/decision";
import { Dotted } from "../now/header";
import { useArrivalExpired } from "../live/arrival";
import { jobHomeVisitLinks, liveVisitPath } from "../live/navigation";
import { VisitSummaryCard } from "../live/summary";
import { AttachmentThumb } from "../media";
import { takeChecked } from "../notifications/handoff";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { visitCalendar } from "./calendar";
import { calendarVisit, leadVisit, manageActions, nextAction, records, visitTimesPath, type NextActionId, type RecordRow, type WholeJob } from "./hub";
import "./styles.css";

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
    case "messages": return <Row lead="message" to={row.to} title={t("web.portal.work.messages")} />;
    case "quote": return <Row lead="decision" to={row.to} title={t("web.portal.work.quote")} end={money(locale, row.quote.total.minor, row.quote.total.currency)}
      detail={[t("web.portal.work.version", { version: row.quote.version }), quoteState(t, row.quote.state)].join(" · ")} />;
    case "change": {
      const { delta, state } = row.change;
      return <Row lead="replace" to={row.to} title={t("web.portal.hub.change")} end={<bdi>{decisionAmount(locale, "review_change", delta)}</bdi>}
        detail={state === "issued" ? t("web.portal.work.needsYou") : state === "approved" ? t("web.portal.work.approved") : t("web.portal.work.declined")} />;
    }
    case "completion": return <Row lead="check" to={row.to} title={t("web.portal.hub.completion")} detail={t("web.portal.hub.completionState", { state: row.completion.state })} />;
    case "bill": {
      const { status, total } = row.bill;
      return <Row lead="decision" to={row.to} title={t("web.portal.closeout.bill")} end={money(locale, total.minor, total.currency)}
        detail={status === "due" ? t("web.portal.closeout.billIssued") : status === "checking" ? t("shared.notice.billChecking") : t("web.portal.work.paid")} />;
    }
    case "case": return <Row lead="alert" to={row.to} title={t("web.portal.hub.case", { reference: row.item.reference })}
      {...(row.item.state === "open" || row.item.state === "awaiting_plan"
        ? { status: { label: t("web.portal.hub.caseState", { state: row.item.state }), tone: "critical" } } : { detail: t("web.portal.hub.caseState", { state: row.item.state }) })} />;
    case "rating": return row.rating === "open"
      ? <Row lead="star" to={row.to} title={t("web.portal.closeout.rating")} />
      : <Row lead="star" to={row.to} title={t("web.portal.hub.rating")} detail={t("web.portal.closeout.sent")} />;
  }
}

function stateDetail(t: T, { nextStep, providerName, journey, bill }: WholeJob) {
  switch (nextStep?.kind) {
    case "wait_for_provider": return t("web.portal.work.waitingForProviderDetail");
    case "wait_for_quote": return providerName && t("web.portal.hub.quoteWait", { provider: providerName });
    case "wait_for_approver": return nextStep.waitingOn ? t("web.portal.work.approver", { name: nextStep.waitingOn }) : t("web.portal.work.notApprover");
    case "wait_for_windows": return t("web.portal.schedule.none");
    default: return providerName && journey.step === "signed_off" && !bill ? t("web.portal.closeout.noBill", { provider: providerName }) : null;
  }
}

/** What the job page leads with when neither a visit nor a decision does. */
function JobState({ job, t, children }: { job: WholeJob; t: T; children: ReactNode }) {
  const times = useTimes();
  const status = jobStatus(t, job);
  const visit = job.journey.cancelled ? null : job.nextVisit;
  const detail = job.journey.cancelled ? job.cancellation && <PortalClock at={job.cancellation.at} zone={job.siteZone} /> : stateDetail(t, job);
  return <section className="bb-card job-state" aria-labelledby="job-state">
    <div className="job-state-copy">
      {job.providerName && <p className="job-state-provider"><bdi>{job.providerName}</bdi></p>}
      <h2 id="job-state" className="job-state-heading text-page-title">
        <span className="job-state-icon bb-tone" data-tone={status.tone ?? "neutral"}><Glyph name={status.glyph ?? (status.tone === "success" ? "check" : status.tone === "critical" ? "alert" : "info")} /></span>
        {status.label}
      </h2>
      {visit && <p className="job-state-time"><TwoClock {...times.clock(visit.window.startsAt, job.siteZone, { end: visit.window.endsAt })} size="display" /></p>}
      {detail && <p>{detail}</p>}
    </div>
    {children}
    <JobLine {...line(t, job.journey)} labelAll />
  </section>;
}

function RequestText({ text, language }: NonNullable<WholeJob["requestText"]>) {
  const lang = language ?? undefined;
  return text.length > 400
    ? <details className="job-request"><summary><span lang={lang} dir="auto">{text}</span></summary></details>
    : <p className="job-request" lang={lang} dir="auto">{text}</p>;
}

const historyShown = 3;

function History({ job, t }: { job: WholeJob; t: T }) {
  const times = useTimes();
  const [open, setOpen] = useState(false);
  const { items } = job.history;
  const whole = open || items.length <= historyShown;
  return <div className="job-history space-y-2"><Section title={t("web.portal.work.history")}><RowList>
    {(whole ? items : items.slice(0, historyShown)).map((moment) => <Row key={`${moment.recordId}-${moment.at}`} lead={momentGlyph(moment.kind)} title={momentLabel(t, moment.kind)}
      detail={<Dotted>{moment.by}<TwoClock main={times.clock(moment.at, job.siteZone, { show: whole ? "full" : "short" }).main} /></Dotted>} />)}
  </RowList></Section>
    {!whole && <Button variant="text" className="-ms-3.5" onClick={() => setOpen(true)}>{t("web.portal.hub.fullHistory")}</Button>}
  </div>;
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
  const [serverAhead, setServerAhead] = useState(0);
  const [failed, setFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const leave = () => navigate("/portal/bookings", { replace: true });
  // A business may claim the request first; the refetch then shows the job with its provider.
  const withdraw = usePendingOperation(`withdraw-request:${id}`,
    (input: { operationId: string }) => jobs.withdrawRequest(id, { operationId: input.operationId, payload: {} }),
    leave, () => setGeneration((n) => n + 1), { onCommitted: leave });
  useEffect(() => {
    const handed = generation === 0 ? takeChecked(location.state, bootstrap?.sessionId, activeContext?.contextId ?? null) : null;
    const checked = handed?.opening;
    if (checked?.kind === "job" && checked.record.audience === "customer" && checked.record.job.view === "whole" && checked.record.job.jobId === id) { setJob(checked.record.job); setServerAhead(handed!.serverAhead); setFailed(false); return; }
    const controller = new AbortController(); setJob(null); setFailed(false);
    void jobs.getJob(id, { view: "whole" }, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok && result.data.audience === "customer" && result.data.job.view === "whole") {
        setJob(result.data.job); setServerAhead(result.meta.serverTime - Date.now());
      } else setFailed(true);
    });
    return () => controller.abort();
  }, [id, jobs, generation, location.state, bootstrap?.sessionId, activeContext?.contextId]);
  const waiting = job?.nextStep?.kind === "wait_for_provider";
  const withdrawing = withdraw.state === "sending" || withdraw.state === "checking";
  const action = job ? nextAction(job) : null;
  const rows = job ? records(job).filter((row) => row.kind !== "rating" || row.rating !== "open" || action?.id !== "rate") : [];
  const started = useArrivalExpired(job?.nextVisit ? job.nextVisit.window.startsAt - serverAhead : undefined);
  const manage = job ? manageActions(job, started) : null;
  const canWithdraw = waiting && job?.state === "open";
  const showManage = !!manage && !!(manage.cancel || manage.reportProblem || manage.requestAgain || canWithdraw);
  const now = Date.now();
  const lead = job && claimed(job) ? leadVisit(job, now) : null;
  const reported = !!job?.visit && (job.visit.status !== null && job.visit.status !== "confirmed" || !!job.visit.source);
  // A visit whose time is over and that nobody reported on has nothing to open, and would read as another one still to come.
  const visitPage = job && !lead && reported ? jobHomeVisitLinks(job).live : null;
  const calendar = job ? calendarVisit(job, now) : null;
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
  const kind = job?.nextStep?.kind;
  const decision = action && kind && isDecision(kind) ? kind : null;
  // The state card already gives the booked time and its two actions, so the side column does not repeat them.
  const bookedLead = !!job?.nextVisit && !lead && !decision && !job.journey.cancelled;
  const windows = job ? visitTimesPath(job) : null;
  const agreed = bookedLead ? null : job?.nextVisit;
  const crewRow = !!job && (!!job.nextVisit || !!job.foremanName);
  const place = job && [job.reference, job.place.alias, job.siteAddress === undefined ? null : job.siteAddress ?? t("shared.job.addressNotRecorded")].filter(Boolean).join(" · ");
  const side = job && <>
    {(windows && !bookedLead || crewRow || visitPage) && <Section title={t("web.portal.hub.details")}><RowList>
      {windows && !bookedLead && (agreed
        ? <Row lead="calendar" title={t("web.portal.work.visit")} detail={<PortalClock at={agreed.window.startsAt} end={agreed.window.endsAt} zone={job.siteZone} />} to={windows} />
        : <Row lead="calendar" title={t("web.portal.hub.visitDetails")} to={windows} />)}
      {visitPage && <Row lead="van" title={t("web.portal.hub.todayVisit")} to={visitPage}
        detail={job.visit?.status ? visitLabels(t)[job.visit.status] : t("web.portal.schedule.quiet")} />}
      {calendar && !bookedLead && <Row lead="calendar" title={t("web.portal.hub.addToCalendar")} onClick={addToCalendar} />}
      {crewRow && <Row lead="crew" title={t("web.portal.work.crew")} detail={job.foremanName ?? t("web.portal.work.noCrew")} />}
    </RowList></Section>}
    {manage && showManage && <Section title={t("web.portal.hub.manage")}><RowList>
      {manage.reportProblem && <Row to={manage.reportProblem} title={t("web.portal.closeout.problem")} />}
      {manage.cancel && <Row to={manage.cancel} title={t("web.portal.schedule.manage")} />}
      {manage.requestAgain && <Row title={t("web.portal.hub.requestAgain")} onClick={() => navigate("/portal/new/describe", { state: manage.requestAgain })} />}
      {canWithdraw && <Row title={t("web.portal.work.withdrawRequest")} disabled={withdrawing} pending={withdraw.state === "sending"} onClick={() => setConfirmWithdraw(true)} />}
    </RowList></Section>}
    {job.history.items.length > 0 && <History job={job} t={t} />}
  </>;
  return <Frame title={job ? jobTitle(t, job.title, job.reference) : t("web.portal.work.untitled")} back={{ to: "/portal/bookings", label: t("web.portal.work.bookings") }} context={place} aside={side}>
    {!job && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration((n) => n + 1)} />}
    {job && <>
      {decision && action && <Decision t={t} level={2} featured={!lead} kind={decision} to={action.to} subject={job.providerName ?? ""}
        amount={decisionAmount(locale, decision, decision === "review_quote" ? job.quote?.total ?? null : decision === "review_change" ? job.change?.delta ?? null : decision === "see_bill" ? job.bill?.total ?? null : null)}
        detail={decisionDeadline(t, times, decision, job.nextStep?.at ?? null, job.siteZone)}>
        {!lead && <JobLine {...line(t, job.journey)} labelAll surface="capsule" />}
      </Decision>}
      {lead && claimed(job) && <VisitSummaryCard onJobPage item={job} to={lead.to} t={t} times={times} bookedWindow={lead.window} />}
      {!!job.otherLiveVisits?.length && <RowList label={t("web.portal.work.live")}>{job.otherLiveVisits.map(({ visitId, window, status }) =>
        <Row key={visitId} lead="van" to={liveVisitPath(id, visitId)} title={status ? visitLabels(t)[status] : t("web.portal.work.visit")}
          detail={<PortalClock at={window.startsAt} end={window.endsAt} zone={job.siteZone} />} />)}</RowList>}
      {!decision && !lead && <JobState job={job} t={t}>
        {(action || bookedLead) && <div className="job-state-actions">
          {action && <ActionLink to={action.to}>{nextActionLabel(t, action.id)}</ActionLink>}
          {bookedLead && windows && <ActionLink variant="secondary" to={windows}>{t("web.portal.hub.visitDetails")}</ActionLink>}
          {bookedLead && calendar && <Button variant="secondary" onClick={addToCalendar}>{t("web.portal.hub.addToCalendar")}</Button>}
        </div>}
      </JobState>}
      {!decision && lead && action && <div><ActionLink to={action.to}>{nextActionLabel(t, action.id)}</ActionLink></div>}
      {withdraw.state === "failed" && <p role="alert">{t("web.portal.work.notRecorded")}</p>}
      {withdraw.state === "checking" && <StatusBanner title={t("web.portal.work.checking")} action={<Button variant="secondary" onClick={withdraw.check}>{t("web.portal.work.checkAgain")}</Button>} />}
      <PendingReceiptNotice state={withdraw.state} />
      <Dialog open={confirmWithdraw} onOpenChange={setConfirmWithdraw} title={t("web.portal.work.withdrawRequest")} description={t("web.portal.work.withdrawRequestEffect")} closeLabel={t("web.portal.work.close")}>
        <Button variant="destructive" disabled={withdrawing} onClick={() => { setConfirmWithdraw(false); withdraw.start({ operationId: crypto.randomUUID() }); }}>{t("web.portal.work.withdrawRequest")}</Button>
      </Dialog>
      {rows.length > 0 && <div className="amount-rows"><Section title={t("web.portal.hub.records")}><RowList>
        {rows.map((row) => <RecordLine key={row.kind === "case" ? row.item.caseId : row.kind} row={row} locale={locale} t={t} />)}
      </RowList></Section></div>}
      {(job.requestText || !!job.requestMedia?.length) && <Section title={t("web.portal.hub.request")}>
        {job.requestText && <RequestText {...job.requestText} />}
        <AttachmentThumb caller="request" parentScopeId={job.jobId} attachments={(job.requestMedia ?? []).map(({ attachmentId, kind }) => ({ attachmentId, available: true, photo: kind === "photo" }))} />
      </Section>}
    </>}
  </Frame>;
}
