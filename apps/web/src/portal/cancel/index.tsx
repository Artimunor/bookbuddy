import { useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { Button, ChoiceGroup, Dialog, EmptyState, ErrorState, Glyph, LoadingState, Row, RowList, StatusBanner } from "../../ui";
import { jobTitle, Frame, PortalClock, usePortal, useTimes } from "../now/common";
import "../quote/styles.css";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { currentVisit, useWindows } from "../windows/common";
import { chosenOption, manageOptions, refusal, type ManageOption } from "./options";

type Operation = { kind: "cancel" | "request"; visitId: string; operationId: string; expectedRevision: number; bookedWindowId: string | null; requestId: string };
export function Cancel() {
  const { id = "" } = useParams(); const [search] = useSearchParams(); const { t } = usePortal(); const times = useTimes(); const { data, setData, serverAhead, schedule, failed, refresh } = useWindows(id);
  // Without this, cancelling the only booked visit would switch the page to an older one and hide the result.
  const opened = useRef<{ job: string; visit: string } | null>(null);
  const visit = currentVisit(data, search.get("visit") ?? (opened.current?.job === id ? opened.current.visit : null));
  if (visit && data?.job.id === id && opened.current?.job !== id) opened.current = { job: id, visit: visit.id };
  const [choice, setChoice] = useState<ManageOption | null>(null); const [dialog,setDialog] = useState(false);
  const command = usePendingOperation(`manage:${id}`, (p: Operation) => p.kind === "cancel" && p.bookedWindowId ? schedule.cancelVisit(p.visitId, {operationId:p.operationId, expectedRevision:p.expectedRevision, payload:{bookedWindowId:p.bookedWindowId}}) : schedule.requestVisitReschedule(p.visitId, {operationId:p.operationId, expectedRevision:p.expectedRevision, payload:{id:p.requestId,bookedWindowId:p.bookedWindowId}}), value => {setData(old => old ? {...old,visits:old.visits.map(v=>v.id===value.visit.id ? value.visit : v)} : old);setDialog(false);}, () => {void refresh();}, {
    onCommitted: () => { setData(null); setDialog(false); void refresh(); },
  });
  useEffect(() => { if (command.state === "checking" || command.state === "failed") setDialog(false); }, [command.state]);
  const busy = command.state === "sending" || command.state === "checking"; const requested = visit?.rescheduleRequest?.state === "requested"; const cancelled = visit?.state === "cancelled";
  function send(kind: Operation["kind"]) { if (!visit || busy || (kind === "cancel" && !visit.bookedWindow)) return; command.start({kind,visitId:visit.id,operationId:crypto.randomUUID(),expectedRevision:visit.revision,bookedWindowId:visit.bookedWindow?.id ?? null,requestId:crypto.randomUUID()}); }
  const booked = cancelled ? null : visit?.bookedWindow;
  const options = manageOptions(visit); const chosen = chosenOption(options, choice);
  const refused = visit && refusal(visit, Date.now() + serverAhead);
  return <Frame title={t("web.portal.schedule.manage")} back={{ to: `/portal/jobs/${encodeURIComponent(id)}`, label: t("web.portal.closeout.back") }}
    context={data && `${jobTitle(t,data.job.title,data.job.reference)} · ${data.job.reference}`}
    asideFirst
    aside={data && (booked || (visit?.actions.canCancelFeeFree && !cancelled)) && <section className="bb-card decision-panel" aria-label={t("web.portal.schedule.current")}>
      {booked && <div>
        <p className="decision-line">{t("web.portal.schedule.current")}</p>
        <p className="decision-when"><PortalClock at={booked.startsAt} end={booked.endsAt} zone={data.siteZone} /></p>
      </div>}
      {visit?.actions.canCancelFeeFree && <p className="decision-check"><Glyph name="check" />{t("web.portal.schedule.noFee")}</p>}
    </section>}
    actions={data && visit && chosen ? { primary: chosen === "choose"
        ? {to:`/portal/jobs/${encodeURIComponent(id)}/windows?visit=${encodeURIComponent(visit.id)}`,label:t("web.portal.schedule.choose")}
        : chosen === "request" ? {label:t("web.portal.schedule.request"),disabled:busy,onClick:()=>send("request")}
        : {label:t("web.portal.schedule.cancel"),variant:"destructive",disabled:busy,onClick:()=>setDialog(true)} } : undefined}>
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={()=>void refresh()} />}
    {!data && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {command.state === "checking" && <StatusBanner tone="attention" title={t("web.portal.work.checking")} action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>} />}
    {command.state === "failed" && <StatusBanner tone="critical" announce="assertive" title={t("web.portal.work.notRecorded")} />}
    <PendingReceiptNotice state={command.state} />
    {data && <>
      {requested && <StatusBanner announce="polite" title={t("web.portal.schedule.requested")} {...(visit?.rescheduleRequest ? { detail: t("web.portal.schedule.replyBy", { time: times.text(visit.rescheduleRequest.replyBy, data.siteZone) }) } : {})} />}
      {cancelled && <StatusBanner announce="polite" tone="success" title={t("web.portal.schedule.cancelledDone")} {...(visit?.cancellation ? { detail: times.text(visit.cancellation.at, data.siteZone) } : {})} />}
      {refused && <StatusBanner tone="neutral" title={refused === "started" ? t("web.portal.schedule.manageStarted") : refused === "unbooked" ? t("web.portal.schedule.manageUnbooked") : t("web.portal.schedule.manageRights")} />}
      {!visit && <EmptyState glyph="calendar" title={t("web.portal.schedule.none")} />}
      <div className="decision-options">
        {options.length > 0 && <ChoiceGroup label={t("web.portal.schedule.options")} value={chosen} onValueChange={setChoice} options={options.map(value => {
          if (value === "cancel") return {value,label:t("web.portal.schedule.cancel"),detail:t("web.portal.schedule.cancelEffect")};
          const label = value === "choose" ? t("web.portal.schedule.choose") : booked && !options.includes("choose") ? t("web.portal.schedule.reschedule") : t("web.portal.schedule.request");
          return {value,label,...(booked ? {detail:t("web.portal.schedule.keep")} : {})};
        })} />}
        {data.withdrawalQuoteVersionId && <RowList><Row lead="decision" to={`/portal/jobs/${encodeURIComponent(id)}/withdrawal`} title={t("web.portal.schedule.withdrawal")} detail={t("web.portal.schedule.withdrawalExplain")} /></RowList>}
      </div>
      <Dialog open={dialog} onOpenChange={setDialog} title={t("web.portal.schedule.cancel")} closeLabel={t("web.portal.work.close")} footer={<Button variant="destructive" disabled={busy} onClick={()=>send("cancel")}>{t("web.portal.schedule.cancel")}</Button>}>
        <div className="space-y-4">
          {booked && <p className="decision-when"><PortalClock at={booked.startsAt} end={booked.endsAt} zone={data.siteZone} /></p>}
          <p>{t("web.portal.schedule.cancelEffect")}</p>
          <p className="decision-line">{jobTitle(t,data.job.title,data.job.reference)} · {data.job.reference}</p>
        </div>
      </Dialog>
    </>}
  </Frame>;
}
