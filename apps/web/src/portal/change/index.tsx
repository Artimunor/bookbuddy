import type { ChangeVersion } from "@plannearby/api-contract";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { ActionLink, Button, Dialog, ErrorState, FactList, LoadingState, QuoteTable, Section, StatusBanner, type BadgeProps } from "../../ui";
import { jobTitle, Frame, money, PortalClock, usePortal, useTimes, type T } from "../now/common";
import { AgreedText, MachineNote, onlyMachineLanguage } from "../quote/agreed-text";
import { anyTranslationPending, fieldReading, lineReading, machineChannel, reviewedChannel } from "../quote/reading";
import { readingLabels, useOneRereadWhilePending } from "../quote/reading-view";
import "../quote/styles.css";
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
  const lines = (change?.items ?? []).map(item => ({
    item,
    view: lineReading(item.lineNo, reading?.status === "ready" ? { lang: reading.locale, items: reading.items } : null, machine?.status === "ready" ? { lang: machine.language, items: machine.items } : null),
  }));
  const machineLine = lines.find(({ view }) => view.kind === "machine")?.view;
  const machineLanguage = onlyMachineLanguage([textView, timingView, affectedView, baseScopeView, baseExclusionsView, ...lines.map(({ view }) => view)]);
  const noted = machineLanguage !== null;
  const open = !!change && (change.actions.approve || change.actions.decline);
  const signed = (minor: number, currency: string) => new Intl.NumberFormat(locale, { style: "currency", currency, signDisplay: "always" }).format(minor / 100);
  const notices = <>
    {command.state === "checking" && <StatusBanner tone="attention" title={t("web.portal.work.checking")} action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>} />}
    {command.state === "failed" && <StatusBanner tone="critical" announce="assertive" title={t("web.portal.work.notRecorded")} />}
    <PendingReceiptNotice state={command.state} />
  </>;
  return <Frame title={t("web.portal.schedule.change")} back={{ to: `/portal/jobs/${encodeURIComponent(id)}`, label: t("web.portal.closeout.back") }}
    context={change && [jobTitle(t,change.job.jobTitle,change.job.reference),change.job.reference,change.job.placeAlias].filter(Boolean).join(" · ")}
    status={change ? changeStatus(t, change) : undefined}
    asideFirst
    aside={change && base && <div className="decision-side">
      {notices}
      <section className={`${open ? "bb-night" : "bb-card"} decision-panel`} aria-label={t("web.portal.work.total")}>
        <div>
          <p className="text-label">{t("web.portal.schedule.difference")}</p>
          <p className="decision-amount decision-delta"><bdi>{signed(change.deltaMinor, change.currency)}</bdi></p>
        </div>
        <FactList items={[
          { label: t("web.portal.work.approvedQuote"), value: money(locale, base.totalMinor, base.currency) },
          { label: t("web.portal.work.newTotal"), value: amount, strong: true },
        ]} />
        {change.decision && <p>{t("web.portal.work.decision",{decision:change.decision.decision === "approve" ? t("web.portal.work.approved") : t("web.portal.work.declined"),name:change.decision.actorDisplayName,date:times.text(change.decision.at,change.job.siteZone)})}</p>}
        {(!change.decision || !change.viewerIsNamedApprover) && <div className="decision-facts"><FactList items={[
          ...(change.decision ? [] : [{ label: t("web.portal.work.validUntil"), value: <PortalClock at={change.expiresAt} zone={change.job.siteZone} /> }]),
          ...(change.viewerIsNamedApprover ? [] : [{ label: t("web.portal.ps.namedApprover"), value: change.job.namedApproverDisplayName }]),
        ]} /></div>}
        <p className="decision-line"><bdi>{change.job.providerDisplayName}</bdi> · {t("web.portal.work.sent",{name:change.publisherDisplayName,date:times.text(change.issuedAt,change.job.siteZone)})}</p>
      </section>
      {change.replacedBy && <ActionLink variant={open ? "secondary" : "primary"} to={`/portal/jobs/${encodeURIComponent(id)}/change/${encodeURIComponent(change.replacedBy.id)}`}>{t("web.portal.work.viewCurrentChange")}</ActionLink>}
    </div>}
    actions={change && open ? {
      primary: { label: t("web.portal.work.approveAmount",{amount}), disabled: busy || !change.actions.approve, onClick: () => setDialog("approve") },
      secondary: { label: t("web.portal.work.rejectChange"), disabled: busy || !change.actions.decline, onClick: () => setDialog("decline") },
    } : undefined}>
    {!change && notices}
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={()=>setGeneration(n=>n+1)} />}
    {!change && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {change && base && <div className="decision-sections">
      {noted && <MachineNote t={t} locale={locale} language={machineLanguage} />}
      <Section title={t("web.portal.schedule.whatChanges")}><AgreedText original={{text:change.originalText,lang:change.originalLocale}} view={textView} labels={labels} noted={noted} /></Section>
      <div className="bb-section decision-lines">
        {!noted && machineLine?.kind === "machine" && <MachineNote t={t} locale={locale} language={machineLine.passage.lang} />}
        <QuoteTable caption={t("web.portal.work.items")} labels={{ item: t("web.portal.work.item"), quantity: t("web.portal.work.quantity"), amount: t("web.portal.work.amount"), missing: "—" }} lines={lines.map(({ item, view }) => ({
          id: String(item.lineNo),
          label: view.kind === "original" ? item.originalLabel : view.passage.text,
          labelLang: view.kind === "original" ? change.originalLocale : view.passage.lang,
          ...(view.kind === "original" ? {} : { description: { text: item.originalLabel, lang: change.originalLocale } }),
          current: { quantity: String(item.quantity), amount: signed(item.netMinor + item.taxMinor, change.currency) },
        }))} />
      </div>
      <Section title={t("web.portal.schedule.timing")}><AgreedText original={{text:change.timing,lang:change.originalLocale}} view={timingView} labels={labels} noted={noted} /></Section>
      <Section title={t("web.portal.schedule.affected")}>
        <AgreedText original={{text:change.affectedItems,lang:change.originalLocale}} view={affectedView} labels={labels} noted={noted} />
        <p>{t("web.portal.schedule.approvedContinues")}</p>
      </Section>
      <Section title={t("web.portal.schedule.before")} action={<p className="decision-line">{t("web.portal.work.version",{version:base.no})} · <bdi>{money(locale,base.totalMinor,base.currency)}</bdi></p>}>
        <AgreedText original={{text:base.scope,lang:base.originalLocale}} view={baseScopeView} labels={labels} noted={noted} />
        {base.exclusions && <><h3 className="text-label mt-2">{t("web.portal.work.exclusions")}</h3><AgreedText original={{text:base.exclusions,lang:base.originalLocale}} view={baseExclusionsView} labels={labels} noted={noted} /></>}
      </Section>
    </div>}
    {change && <Dialog open={dialog!==null} onOpenChange={open=>{if(!open)setDialog(null);}} title={dialog==="decline"?t("web.portal.work.rejectChange"):t("web.portal.work.approveChangeTitle")} closeLabel={t("web.portal.work.close")} footer={dialog && <Button variant={dialog === "decline" ? "destructive" : "primary"} disabled={busy || !change.actions[dialog]} onClick={()=>decide(dialog)}>{dialog==="approve"?t("web.portal.work.approveAmount",{amount}):t("web.portal.work.rejectChange")}</Button>}>
      <div className="space-y-4">
        <FactList items={[
          { label: t("web.portal.schedule.difference"), value: signed(change.deltaMinor, change.currency) },
          { label: t("web.portal.work.newTotal"), value: amount, strong: true },
        ]} />
        <p>{t("web.portal.schedule.approvedContinues")}</p>
        <AgreedText original={{text:change.terms.consentText,lang:change.terms.contractLocale}} view={consentView} labels={labels} noted={false} />
        <p className="decision-line">{jobTitle(t,change.job.jobTitle,change.job.reference)} · {change.job.reference} · {t("web.portal.work.approver",{name:change.job.namedApproverDisplayName})}</p>
      </div>
    </Dialog>}
  </Frame>;
}
function changeStatus(t: T, change: ChangeData): BadgeProps | undefined {
  if (change.actions.approve || change.actions.decline) return undefined;
  switch (change.state) {
    case "approved": return { label: t("web.portal.work.approved"), tone: "success" };
    case "rejected": return { label: t("web.portal.work.declined"), glyph: "cancel" };
    case "expired": return { label: t("web.portal.work.expired"), glyph: "clock" };
    case "superseded": return { label: t("web.portal.work.replaced"), glyph: "replace" };
    case "withdrawn": return { label: t("web.portal.work.withdrawn"), glyph: "cancel" };
    case "issued": return { label: t("web.portal.status.approval"), glyph: "clock" };
  }
}
