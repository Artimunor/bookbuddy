import type { ChangeVersion } from "@plannearby/api-contract";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { Button, Card, Dialog, Dock, ErrorState, LoadingState, StatusBanner, TwinCard } from "../../ui";
import { jobTitle, Frame, money, usePortal, useTimes } from "../now/common";
import { anyTranslationPending, fieldReading, machineChannel, reviewedChannel, twinReading } from "../quote/reading";
import { Authored, readingLabels, useOneRereadWhilePending } from "../quote/reading-view";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";

type ChangeData = Extract<ChangeVersion,{audience:"customer"}>;
type Decision = { action:"approve"|"decline"; operationId:string; termsHash:string; readingArtifactRef?:string };
export function Change() {
  const { id = "", version = "" } = useParams();
  return <ChangeView key={`${id}:${version}`} id={id} version={version} />;
}
function ChangeView({ id, version }: { id: string; version: string }) {
  const { t, locale, commercial, bootstrap, activeContext }=usePortal(); const times=useTimes(); const [change,setChange]=useState<ChangeData|null>(null); const [failed,setFailed]=useState(false); const [generation,setGeneration]=useState(0); const [dialog,setDialog]=useState<Decision["action"]|null>(null);
  useEffect(()=>{const controller=new AbortController();setChange(null);setFailed(false);void commercial.getChangeVersion(id,version,{signal:controller.signal}).then(r=>{if(controller.signal.aborted)return;if(r.ok && r.data.audience==="customer") setChange(r.data);else setFailed(true);});return()=>controller.abort();},[commercial,id,version,generation,bootstrap?.sessionId,activeContext?.contextId]);
  const command=usePendingOperation<Decision, ChangeData>(`change:${id}:${version}`, p=>{const body={operationId:p.operationId,payload:{termsHash:p.termsHash,...(p.readingArtifactRef ? {readingArtifactRef:p.readingArtifactRef}:{})}};return p.action==="approve" ? commercial.approveChangeVersion(version,body):commercial.declineChangeVersion(version,body);}, value=>{setChange(value);setDialog(null);}, code=>{if(code==="CONFLICT" || code==="STALE_REVISION")setGeneration(n=>n+1);}, {
    onCommitted: () => { setChange(null); setDialog(null); setGeneration(n => n + 1); },
  });
  useEffect(() => { if (command.state === "checking" || command.state === "failed") setDialog(null); }, [command.state]);
  const busy=command.state==="checking" || command.state==="sending"; const amount=change ? money(locale,change.totalMinor,change.currency):""; const base=change?.approvedBase; const baseReading=base?.readingAid; const reading=change?.readingAid;
  const machine = change?.translation; const baseMachine = base?.translation; const termsMachine = change?.termsTranslation; const labels = readingLabels(t, locale);
  // Machine text is never an approval reference; only the reviewed aid can be one.
  const baseScopeView = fieldReading(reviewedChannel(baseReading, aid => aid.scope), machineChannel(baseMachine, text => text.scope));
  const baseExclusionsView = fieldReading(reviewedChannel(baseReading, aid => aid.exclusions), machineChannel(baseMachine, text => text.exclusions));
  const textView = fieldReading(reviewedChannel(reading, aid => aid.text), machineChannel(machine, text => text.text));
  const timingView = fieldReading(reviewedChannel(reading, aid => aid.timing), machineChannel(machine, text => text.timing));
  const affectedView = fieldReading(reviewedChannel(reading, aid => aid.affectedItems), machineChannel(machine, text => text.affectedItems));
  const consentView = fieldReading(null, machineChannel(termsMachine, text => text.consent));
  useOneRereadWhilePending(anyTranslationPending(machine, baseMachine, termsMachine), signal => {
    void commercial.getChangeVersion(id, version, { signal }).then(r => { if (!signal.aborted && r.ok && r.data.audience === "customer") setChange(r.data); });
  });
  function decide(action:Decision["action"]) {if(!change || !change.actions[action] || busy)return;command.start({action,operationId:crypto.randomUUID(),termsHash:change.terms.hash,...(change.readingAid.status==="ready"?{readingArtifactRef:change.readingAid.ref}:{})});}
  return <Frame width="form" title={t("web.portal.schedule.change")} back={{ to: `/portal/jobs/${encodeURIComponent(id)}`, label: t("web.portal.closeout.back") }}
    context={change && [jobTitle(t,change.job.jobTitle,change.job.reference),change.job.reference,change.job.placeAlias].filter(Boolean).join(" · ")}>
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={()=>setGeneration(n=>n+1)} />} {!change && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {command.state === "checking" && <StatusBanner title={t("web.portal.work.checking")} action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>}/>} {command.state === "failed" && <p role="alert">{t("web.portal.work.notRecorded")}</p>}
    <PendingReceiptNotice state={command.state} />
    {change && base && <><p className="text-supporting text-muted">{t("web.portal.work.sent",{name:change.publisherDisplayName,date:times.text(change.issuedAt,change.job.siteZone)})}</p>
    {change.decision && <StatusBanner title={t("web.portal.work.decision",{decision:change.decision.decision === "approve" ? t("web.portal.work.approved") : t("web.portal.work.declined"),name:change.decision.actorDisplayName,date:times.text(change.decision.at,change.job.siteZone)})}/>} {change.state === "expired" && <p>{t("web.portal.work.expired")}</p>}{change.state === "superseded" && <p>{t("web.portal.work.replaced")}</p>}{change.replacedBy && <Link to={`/portal/jobs/${encodeURIComponent(id)}/change/${encodeURIComponent(change.replacedBy.id)}`}>{t("web.portal.work.viewCurrent")}</Link>}
    <Card title={t("web.portal.schedule.before")}><div className="space-y-3"><p>{t("web.portal.work.version",{version:base.no})} · {money(locale,base.totalMinor,base.currency)}</p><TwinCard embedded originalShown title={t("web.portal.work.scope")} original={{text:base.scope,lang:base.originalLocale}} reading={twinReading(baseScopeView,labels,base.originalLocale)}/>{base.exclusions && <Authored originalShown title={t("web.portal.work.exclusions")} original={{text:base.exclusions,lang:base.originalLocale}} view={baseExclusionsView} labels={labels}/>}</div></Card>
    <Card title={t("web.portal.schedule.addition")}><div className="space-y-3"><p className="bb-detail-row"><span>{t("web.portal.schedule.difference")}</span><bdi className="text-label tabular-nums">{new Intl.NumberFormat(locale,{style:"currency",currency:change.currency,signDisplay:"always"}).format(change.deltaMinor/100)}</bdi></p><TwinCard embedded originalShown title={t("web.portal.work.scope")} original={{text:change.originalText,lang:change.originalLocale}} reading={twinReading(textView,labels,change.originalLocale)}/></div></Card>
    <Card title={t("web.portal.work.total")}><p><bdi>{amount}</bdi></p><Authored originalShown original={{text:change.timing,lang:change.originalLocale}} view={timingView} labels={labels}/></Card><Card title={t("web.portal.schedule.affected")}><p>{t("web.portal.schedule.approvedContinues")}</p><Authored originalShown original={{text:change.affectedItems,lang:change.originalLocale}} view={affectedView} labels={labels}/><p>{t("web.portal.work.expiry",{date:times.text(change.expiresAt,change.job.siteZone)})}</p></Card>
    {!change.viewerIsNamedApprover && <p>{t("web.portal.work.approver",{name:change.job.namedApproverDisplayName})}</p>}
    {(change.actions.approve || change.actions.decline) && <Dock
      primary={{ label:t("web.portal.work.approveAmount",{amount}), disabled:busy || !change.actions.approve, onClick:()=>setDialog("approve") }}
      secondary={{ label:t("web.portal.work.rejectChange"), disabled:busy || !change.actions.decline, onClick:()=>setDialog("decline") }} />}
    <Dialog open={dialog!==null} onOpenChange={open=>{if(!open)setDialog(null);}} title={dialog==="decline"?t("web.portal.work.rejectChange"):t("web.portal.work.approveChangeTitle")} closeLabel={t("web.portal.work.close")} footer={dialog && <Button disabled={busy || !change.actions[dialog]} onClick={()=>decide(dialog)}>{dialog==="approve"?t("web.portal.work.approveAmount",{amount}):t("web.portal.work.rejectChange")}</Button>}><p>{jobTitle(t,change.job.jobTitle,change.job.reference)} · {change.job.reference}</p><p>{t("web.portal.work.approver",{name:change.job.namedApproverDisplayName})}{dialog==="decline" && <> · {amount}</>}</p><p>{t("web.portal.schedule.approvedContinues")}</p><Authored originalShown original={{text:change.terms.consentText,lang:change.terms.contractLocale}} view={consentView} labels={labels}/></Dialog></>}
  </Frame>;
}
