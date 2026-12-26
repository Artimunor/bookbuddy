import type { ContractNotice, ContractNoticeReceipt, QuoteVersion } from "@plannearby/api-contract";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { Button, Card, Dialog, ErrorState, FactList, LoadingState, StatusBanner } from "../../ui";
import { jobTitle, Frame, money, PortalClock, usePortal } from "../now/common";
import "../quote/styles.css";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { useWindows } from "../windows/common";

export function Withdrawal() {
  const { id = "" } = useParams(); const { t, locale, account, commercial, bootstrap, activeContext } = usePortal(); const { data, failed, refresh } = useWindows(id);
  const [quote,setQuote] = useState<Extract<QuoteVersion,{audience:"customer"}> | null>(null); const [quoteFailed,setQuoteFailed] = useState(false); const [quoteGeneration,setQuoteGeneration] = useState(0); const [dialog,setDialog] = useState(false);
  const [receipt,setReceipt] = useState<ContractNoticeReceipt | null>(null);
  const [sentNotice,setSentNotice] = useState<{ text: string; locale: string } | null>(null);
  const [notices,setNotices] = useState<ContractNotice[] | null>(null); const [noticesFailed,setNoticesFailed] = useState(false); const [noticeGeneration,setNoticeGeneration] = useState(0);
  useEffect(()=>{const controller=new AbortController();setNotices(null);setNoticesFailed(false);void commercial.listContractNotices(id,{signal:controller.signal}).then(r=>{if(controller.signal.aborted)return;if(r.ok)setNotices(r.data.notices);else setNoticesFailed(true);});return()=>controller.abort();},[commercial,id,noticeGeneration,bootstrap?.sessionId,activeContext?.contextId]);
  useEffect(()=>{setReceipt(null);setSentNotice(null);},[id, bootstrap?.sessionId, activeContext?.contextId]);
  useEffect(()=>{ if (!data?.withdrawalQuoteVersionId) { setQuote(null); return; } const controller=new AbortController(); setQuote(null); setQuoteFailed(false); void commercial.getQuoteVersion(id,data.withdrawalQuoteVersionId,{signal:controller.signal}).then(r=>{if(controller.signal.aborted)return; if(r.ok && r.data.audience === "customer") setQuote(r.data); else setQuoteFailed(true);}); return ()=>controller.abort(); },[id,data?.withdrawalQuoteVersionId,commercial,quoteGeneration]);
  const command=usePendingOperation(`withdrawal:${id}`, (p:{operationId:string;quoteVersionId:string;termsHash:string;noticeText:string;noticeLocale:string})=>commercial.withdrawContract(id,{operationId:p.operationId,payload:{quoteVersionId:p.quoteVersionId,termsHash:p.termsHash,noticeText:p.noticeText,noticeLocale:p.noticeLocale}}), (value, input)=>{setReceipt(value);setSentNotice({text:input.noticeText,locale:input.noticeLocale});setDialog(false);setNoticeGeneration(n=>n+1);}, undefined, {
    onCommitted: () => { setNotices(null); setDialog(false); setNoticeGeneration(n => n + 1); },
  });
  useEffect(() => { if (command.state === "checking" || command.state === "failed") setDialog(false); }, [command.state]);
  const busy=command.state === "checking" || command.state === "sending";
  const noticeText=t("web.portal.schedule.noticeStatement");
  const withdrawalNotices=notices?.filter(n=>n.kind==="withdrawal") ?? [];
  const receipts: ContractNoticeReceipt[] = receipt && !withdrawalNotices.some(n=>n.id===receipt.id) ? [receipt,...withdrawalNotices] : withdrawalNotices;
  const received=receipts.length > 0;
  const ready=data && !received && quote && notices ? quote : null;
  // The legal identity usually starts with the trading name, and then it says everything the short name does.
  const legal=ready?.terms.providerLegalSnapshot; const named=legal?.includes(ready!.job.providerDisplayName);
  return <Frame title={t("web.portal.schedule.withdrawal")} back={{ to: `/portal/jobs/${encodeURIComponent(id)}/cancel`, label: t("web.portal.schedule.manage") }}
    context={data && `${jobTitle(t,data.job.title,data.job.reference)} · ${data.job.reference}`}
    aside={ready && <section className="bb-card decision-panel" aria-label={t("web.portal.hub.details")}>
      <FactList stacked items={[
        { label: t("web.portal.work.provider"), value: <>{!named && <span className="block">{ready.job.providerDisplayName}</span>}<span className="bb-passage block" lang={ready.terms.contractLocale} dir="auto">{legal}</span></> },
        { label: t("web.portal.ps.namedApprover"), value: ready.job.namedApproverDisplayName },
        { label: t("web.portal.work.quote"), value: <>{ready.job.reference} · {t("web.portal.work.version",{version:ready.no})} · <bdi>{money(locale,ready.totalMinor,ready.currency)}</bdi></> },
      ]} />
    </section>}
    actions={ready ? { primary: { label: t("web.portal.schedule.submitNotice"), variant: "destructive", disabled: busy, onClick: () => setDialog(true) } } : undefined}>
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={()=>void refresh()} />}
    {!data && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {command.state === "checking" && <StatusBanner tone="attention" title={t("web.portal.work.checking")} action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>} />}
    {command.state === "failed" && <StatusBanner tone="critical" announce="assertive" title={t("web.portal.work.notRecorded")} />}
    <PendingReceiptNotice state={command.state} />
    {!received && <p className="decision-lead">{t("web.portal.schedule.withdrawalExplain")}</p>}
    {data && <>{received ? receipts.map(item=>{
      const storedNotice=withdrawalNotices.find(n=>n.id===item.id); const notice=storedNotice?.noticeText ? {text:storedNotice.noticeText,locale:storedNotice.noticeLocale} : item.id===receipt?.id ? sentNotice : null;
      // The names the emailed copy uses too. The approved quote stays on the job after a withdrawal, the withdrawable one does not.
      const contract=[data.job.reference, data.approvedQuote?.id===item.quoteVersionId && t("web.portal.work.version",{version:data.approvedQuote.number})].filter(Boolean).join(" · ");
      return <Card key={item.id} title={t("web.portal.schedule.received")}><div className="decision-receipt">
        <div className="space-y-5">
          {notice && <div><h3 className="decision-line">{t("web.portal.schedule.noticeLabel")}</h3><p className="decision-statement" lang={notice.locale ?? undefined} dir="auto">{notice.text}</p></div>}
          {storedNotice?.termsText && <div><h3 className="decision-line">{t("web.portal.work.terms")}</h3><p className="bb-passage" lang={storedNotice.termsLocale} dir="auto">{storedNotice.termsText}</p></div>}
        </div>
        <div className="space-y-4">
          <div>
            <p className="font-semibold"><bdi>{item.actorDisplayName}</bdi></p>
            <p><PortalClock at={item.at} zone={data.siteZone} /></p>
          </div>
          <p>{storedNotice?.deliveryState==="delivered" ? t("web.portal.schedule.emailDelivered") : !storedNotice && receipt || storedNotice?.deliveryState==="pending" || storedNotice?.deliveryState==="claimed" ? t("web.portal.schedule.emailCopy") : t("web.portal.schedule.emailUnknown")}</p>
          <div className="decision-line">
            <p>{t("web.portal.schedule.receipt",{contract,notice:item.id})}</p>
            <p>{t("web.portal.schedule.termsHash",{hash:item.termsHash})}</p>
          </div>
        </div>
      </div></Card>;
    }) : <>
      {noticesFailed && <StatusBanner title={t("web.portal.schedule.receiptsUnavailable")} action={<Button variant="secondary" onClick={()=>setNoticeGeneration(n=>n+1)}>{t("web.portal.work.retry")}</Button>}/>}
      {quoteFailed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={()=>setQuoteGeneration(n=>n+1)} />}
      {!data.withdrawalQuoteVersionId && <StatusBanner tone="neutral" title={t("web.portal.schedule.unavailableNotice")} />}
      {data.withdrawalQuoteVersionId && !ready && !noticesFailed && !quoteFailed && <LoadingState label={t("web.portal.work.loading")} />}
      {ready && <>
        <Card><h2 className="decision-line">{t("web.portal.schedule.noticeLabel")}</h2><p className="decision-statement" lang={locale}>{noticeText}</p></Card>
        <Dialog open={dialog} onOpenChange={setDialog} title={t("web.portal.schedule.withdrawal")} closeLabel={t("web.portal.work.close")} footer={<Button variant="destructive" disabled={busy} onClick={()=>command.start({operationId:crypto.randomUUID(),quoteVersionId:ready.id,termsHash:ready.terms.hash,noticeText,noticeLocale:locale})}>{t("web.portal.schedule.submitNotice")}</Button>}>
          <div className="space-y-4">
            <div><p className="decision-line">{t("web.portal.schedule.noticeLabel")}</p><p className="decision-statement" lang={locale}>{noticeText}</p></div>
            <p>{t("web.portal.schedule.withdrawalExplain")}</p>
            <p className="decision-line">{data.job.reference} · {ready.job.providerDisplayName} · {account?.displayName}</p>
          </div>
        </Dialog>
      </>}
    </>}
    {received && <p className="decision-lead">{t("web.portal.schedule.withdrawalExplain")}</p>}</>}
  </Frame>;
}
