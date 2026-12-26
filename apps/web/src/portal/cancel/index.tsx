import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { Button, Card, ChoiceGroup, Dialog, Dock, ErrorState, LoadingState, Row, RowList, StatusBanner } from "../../ui";
import { jobTitle, Frame, PortalClock, usePortal } from "../now/common";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { currentVisit, useWindows } from "../windows/common";

type Operation = { kind: "cancel" | "request"; visitId: string; operationId: string; expectedRevision: number; bookedWindowId: string | null; requestId: string };
export function Cancel() {
  const { id = "" } = useParams(); const [search] = useSearchParams(); const { t } = usePortal(); const { data, setData, schedule, failed, refresh } = useWindows(id);
  const visit = currentVisit(data, search.get("visit")); const [choice, setChoice] = useState<"reschedule" | "cancel">("reschedule"); const [dialog,setDialog] = useState(false);
  const command = usePendingOperation(`manage:${id}`, (p: Operation) => p.kind === "cancel" && p.bookedWindowId ? schedule.cancelVisit(p.visitId, {operationId:p.operationId, expectedRevision:p.expectedRevision, payload:{bookedWindowId:p.bookedWindowId}}) : schedule.requestVisitReschedule(p.visitId, {operationId:p.operationId, expectedRevision:p.expectedRevision, payload:{id:p.requestId,bookedWindowId:p.bookedWindowId}}), value => {setData(old => old ? {...old,visits:old.visits.map(v=>v.id===value.visit.id ? value.visit : v)} : old);setDialog(false);}, () => {void refresh();}, {
    onCommitted: () => { setData(null); setDialog(false); void refresh(); },
  });
  useEffect(() => { if (command.state === "checking" || command.state === "failed") setDialog(false); }, [command.state]);
  const busy = command.state === "sending" || command.state === "checking"; const alternatives = !!visit?.offeredWindows.some(w=>w.confirmationMode); const requested = visit?.rescheduleRequest?.state === "requested"; const cancelled = visit?.state === "cancelled";
  function send(kind: Operation["kind"]) { if (!visit || busy || (kind === "cancel" && !visit.bookedWindow)) return; command.start({kind,visitId:visit.id,operationId:crypto.randomUUID(),expectedRevision:visit.revision,bookedWindowId:visit.bookedWindow?.id ?? null,requestId:crypto.randomUUID()}); }
  return <Frame width="form" title={t("web.portal.schedule.manage")} back={{ to: `/portal/jobs/${encodeURIComponent(id)}`, label: t("web.portal.closeout.back") }}
    context={data && `${jobTitle(t,data.job.title,data.job.reference)} · ${data.job.reference}`}>
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={()=>void refresh()} />} {!data && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {command.state === "checking" && <StatusBanner title={t("web.portal.work.checking")} action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>}/>} {command.state === "failed" && <p role="alert">{t("web.portal.work.notRecorded")}</p>}
    <PendingReceiptNotice state={command.state} />
    {data && <>{visit?.bookedWindow && <Card title={t("web.portal.schedule.current")}><PortalClock at={visit.bookedWindow.startsAt} end={visit.bookedWindow.endsAt} zone={data.siteZone} /></Card>}{visit?.actions.canCancelFeeFree && <p>{t("web.portal.schedule.noFee")}</p>}
    {requested && <p role="status">{t("web.portal.schedule.requested")}</p>}{cancelled && <p role="status">{t("web.portal.work.cancelled")}</p>}
    {!requested && !cancelled && visit && <>
      <ChoiceGroup label={t("web.portal.schedule.choose")} value={choice} onValueChange={setChoice} options={[
        {value:"reschedule",label:t("web.portal.schedule.reschedule"),detail:t("web.portal.schedule.keep")},
        {value:"cancel",label:t("web.portal.schedule.cancel"),detail:t("web.portal.schedule.cancelEffect")},
      ]} />
    </>}
    {data.withdrawalQuoteVersionId && <RowList><Row to={`/portal/jobs/${encodeURIComponent(id)}/withdrawal`} title={t("web.portal.schedule.withdrawal")} /></RowList>}
    {!requested && !cancelled && visit && <Dock primary={choice === "reschedule" ? alternatives
        ? {to:`/portal/jobs/${encodeURIComponent(id)}/windows?visit=${encodeURIComponent(visit.id)}`,label:t("web.portal.schedule.choose")}
        : {label:t("web.portal.schedule.request"),disabled:!visit.actions.canRequestReschedule || busy,onClick:()=>send("request")}
        : {label:t("web.portal.schedule.cancel"),variant:"destructive",disabled:!visit.actions.canCancelFeeFree || !visit.bookedWindow || busy,onClick:()=>setDialog(true)}} />}
    <Dialog open={dialog} onOpenChange={setDialog} title={t("web.portal.schedule.cancel")} closeLabel={t("web.portal.work.close")} footer={<Button disabled={busy} onClick={()=>send("cancel")}>{t("web.portal.schedule.cancel")}</Button>}><p>{jobTitle(t,data.job.title,data.job.reference)} · {data.job.reference}</p><p>{t("web.portal.schedule.cancelEffect")}</p></Dialog></>}
  </Frame>;
}
