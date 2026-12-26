import type { QuoteVersion, QuoteVersionList } from "@plannearby/api-contract";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { ActionLink, Button, Dialog, ErrorState, FactList, LoadingState, QuoteTable, Row, RowList, Section, StatusBanner, type BadgeProps } from "../../ui";
import { jobTitle, Frame, money, PortalClock, usePortal, useTimes, type T } from "../now/common";
import { AgreedText, MachineNote, onlyMachineLanguage } from "./agreed-text";
import { anyTranslationPending, fieldReading, lineReading, machineChannel, reviewedChannel } from "./reading";
import { readingLabels, useOneRereadWhilePending } from "./reading-view";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import "./styles.css";

type QuoteData = Extract<QuoteVersion, { audience: "customer" }>;
type List = Extract<QuoteVersionList, { audience: "customer" }>;
type Pending = { operationId: string; action: "approve" | "decline"; termsHash: string; readingArtifactRef?: string };
export function Quote() {
  const { id = "", version = "" } = useParams();
  return <QuoteView key={`${id}:${version}`} id={id} version={version} />;
}
function QuoteView({ id, version }: { id: string; version: string }) {
  const { commercial, locale, bootstrap, activeContext, t } = usePortal();
  const times = useTimes();
  const [quote, setQuote] = useState<QuoteData | null>(null);
  const [versions, setVersions] = useState<List | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [dialog, setDialog] = useState<"approve" | "decline" | null>(null);
  const [changed, setChanged] = useState(false);
  const command = usePendingOperation<Pending, QuoteData>(
    `quote:${id}:${version}`,
    input => {
      const { operationId, termsHash, readingArtifactRef } = input;
      const body = { operationId, payload: { termsHash, ...(readingArtifactRef ? { readingArtifactRef } : {}) } };
      return input.action === "approve" ? commercial.approveQuoteVersion(version, body) : commercial.declineQuoteVersion(version, body);
    },
    value => { setQuote(value); setDialog(null); },
    code => setChanged(code === "CONFLICT" || code === "STALE_REVISION"),
    { onCommitted: () => {
      setQuote(null); setDialog(null);
      void commercial.getQuoteVersion(id, version).then(result => {
        if (result.ok && result.data.audience === "customer") setQuote(result.data); else setLoadFailed(true);
      });
    } },
  );
  const outcome = changed ? "changed" : command.state === "sending" ? "processing" : command.state;
  useEffect(() => { if (outcome === "checking" || outcome === "failed" || outcome === "changed") setDialog(null); }, [outcome]);
  useEffect(() => {
    const controller = new AbortController();
    setQuote(null); setVersions(null); setLoadFailed(false); setDialog(null);
    setChanged(false);
    void Promise.all([commercial.listQuoteVersions(id, {}, { signal: controller.signal }), commercial.getQuoteVersion(id, version, { signal: controller.signal })]).then(([list, detail]) => {
      if (controller.signal.aborted) return;
      if (list.ok && list.data.audience === "customer" && detail.ok && detail.data.audience === "customer") {
        setVersions(list.data); setQuote(detail.data);
      } else setLoadFailed(true);
    });
    return () => controller.abort();
  }, [id, version, bootstrap?.sessionId, activeContext?.contextId, commercial, generation]);
  function decide(action: Pending["action"]) {
    if (!quote?.actions[action]) return;
    command.start({ operationId: crypto.randomUUID(), action, termsHash: quote.terms.hash,
      ...(quote.readingAid.status === "ready" ? { readingArtifactRef: quote.readingAid.ref } : {}) });
  }
  const amount = quote ? money(locale, quote.totalMinor, quote.currency) : "";
  const reading = quote?.readingAid;
  const machine = quote?.translation;
  const termsMachine = quote?.termsTranslation;
  const labels = readingLabels(t, locale);
  // Machine text is never an approval reference; only the reviewed aid above can be one.
  const scopeView = fieldReading(reviewedChannel(reading, (aid) => aid.scope), machineChannel(machine, (text) => text.scope));
  const exclusionsView = fieldReading(reviewedChannel(reading, (aid) => aid.exclusions), machineChannel(machine, (text) => text.exclusions));
  const termsView = fieldReading(reviewedChannel(reading, (aid) => aid.termsText), machineChannel(termsMachine, (text) => text.text));
  const consentView = fieldReading(null, machineChannel(termsMachine, (text) => text.consent));
  const lines = (quote?.items ?? []).map((item) => ({
    item,
    view: lineReading(item.lineNo, reading?.status === "ready" ? { lang: reading.locale, items: reading.items } : null, machine?.status === "ready" ? { lang: machine.language, items: machine.items } : null),
  }));
  const machineLine = lines.find(({ view }) => view.kind === "machine")?.view;
  useOneRereadWhilePending(anyTranslationPending(machine, termsMachine), (signal) => {
    void commercial.getQuoteVersion(id, version, { signal }).then((result) => {
      if (!signal.aborted && result.ok && result.data.audience === "customer") setQuote(result.data);
    });
  });
  const blocked = outcome === "processing" || outcome === "checking" || outcome === "changed";
  const machineLanguage = onlyMachineLanguage([scopeView, exclusionsView, termsView, ...lines.map(({ view }) => view)]);
  const noted = machineLanguage !== null;
  const waiting = !!quote && (quote.actions.approve || (!quote.viewerIsNamedApprover && quote.state === "issued"));
  const notices = <>
    {outcome === "processing" && <StatusBanner title={t("web.portal.work.processing")} announce="polite" />}
    {outcome === "checking" && <StatusBanner title={t("web.portal.work.checking")} tone="attention" announce="polite" action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>} />}
    {outcome === "changed" && <StatusBanner title={t("web.portal.work.changed")} tone="attention" announce="polite" />}
    {outcome === "failed" && <StatusBanner title={t("web.portal.work.notRecorded")} tone="critical" announce="assertive" />}
    <PendingReceiptNotice state={command.state} />
  </>;
  return <Frame title={t("web.portal.work.quote")} back={{ to: `/portal/jobs/${encodeURIComponent(id)}`, label: t("web.portal.closeout.back") }}
    context={quote && [jobTitle(t,quote.job.jobTitle,quote.job.reference),quote.job.reference,quote.job.placeAlias].filter(Boolean).join(" · ")}
    status={quote ? quoteStatus(t, quote) : undefined}
    asideFirst
    aside={quote && <div className="decision-side">
      {notices}
      <section className={`${quote.actions.approve ? "bb-night" : "bb-card"} decision-panel`} aria-label={t("web.portal.work.total")}>
        <div>
          <p className="text-label"><bdi>{quote.job.providerDisplayName}</bdi></p>
          <p className="decision-amount"><bdi>{amount}</bdi></p>
        </div>
        {quote.decision && <p>{t("web.portal.work.decision", { decision: quote.decision.decision === "approve" ? t("web.portal.work.approved") : t("web.portal.work.declined"), name: quote.decision.actorDisplayName, date: times.text(quote.decision.at, quote.job.siteZone) })}</p>}
        <div className="decision-facts"><FactList items={[
          ...(quote.decision ? [] : [{ label: t("web.portal.work.validUntil"), value: <PortalClock at={quote.expiresAt} zone={quote.job.siteZone} /> }]),
          ...(quote.viewerIsNamedApprover ? [] : [{ label: t("web.portal.ps.namedApprover"), value: quote.job.namedApproverDisplayName }]),
          { label: t("web.portal.work.version", { version: quote.no }), value: <span className="font-normal">{t("web.portal.work.sent", { name: quote.publisherDisplayName, date: times.text(quote.issuedAt, quote.job.siteZone) })}</span> },
        ]} /></div>
      </section>
      {quote.replacedBy && <ActionLink variant={quote.actions.approve ? "secondary" : "primary"} to={`/portal/jobs/${encodeURIComponent(id)}/quote/${encodeURIComponent(quote.replacedBy.id)}`}>{t("web.portal.work.viewCurrent")}</ActionLink>}
      {quote.state === "approved" && quote.hasProposedWindows && <RowList><Row lead="calendar" to={`/portal/jobs/${encodeURIComponent(id)}/windows`} title={t("web.portal.schedule.windows")} /></RowList>}
    </div>}
    actions={quote && waiting ? {
      ...(quote.viewerIsNamedApprover ? {} : { note: t("web.portal.work.notApprover") }),
      primary: { label: t("web.portal.work.reviewApprove"), onClick: () => setDialog("approve"), disabled: blocked || !quote.actions.approve },
      ...(quote.actions.decline && !blocked ? { secondary: { label: t("web.portal.work.decline"), onClick: () => setDialog("decline") } } : {}),
    } : quote?.actions.decline && !blocked ? { primary: { label: t("web.portal.work.decline"), variant: "secondary", onClick: () => setDialog("decline") } } : undefined}>
    {!quote && notices}
    {!quote && !loadFailed && <LoadingState label={t("web.portal.work.loading")} />}
    {loadFailed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration((n) => n + 1)} />}
    {quote && <div className="decision-sections">
      {noted && <MachineNote t={t} locale={locale} language={machineLanguage} />}
      <Section title={t("web.portal.work.scope")}><AgreedText original={{ text: quote.scope, lang: quote.originalLocale }} view={scopeView} labels={labels} noted={noted} /></Section>
      {quote.exclusions && <Section title={t("web.portal.work.exclusions")}><AgreedText original={{ text: quote.exclusions, lang: quote.originalLocale }} view={exclusionsView} labels={labels} noted={noted} /></Section>}
      <div className="bb-section decision-lines">
        {!noted && machineLine?.kind === "machine" && <MachineNote t={t} locale={locale} language={machineLine.passage.lang} />}
        <QuoteTable caption={t("web.portal.work.items")} labels={{ item: t("web.portal.work.item"), quantity: t("web.portal.work.quantity"), amount: t("web.portal.work.amount"), missing: "—" }} lines={lines.map(({ item, view }) => ({
          id: String(item.lineNo),
          label: view.kind === "original" ? item.originalLabel : view.passage.text,
          labelLang: view.kind === "original" ? quote.originalLocale : view.passage.lang,
          ...(view.kind === "original" ? {} : { description: { text: item.originalLabel, lang: quote.originalLocale } }),
          current: { quantity: String(item.quantity), amount: money(locale, item.netMinor + item.taxMinor, quote.currency) },
        }))} totals={[{ id: "total", label: t("web.portal.work.total"), current: amount, emphasis: true }]} />
      </div>
      <Section title={t("web.portal.work.terms")}><AgreedText original={{ text: quote.terms.originalText, lang: quote.terms.contractLocale }} view={termsView} labels={labels} noted={noted} /></Section>
      {versions && versions.versions.length > 1 && <Section title={t("web.portal.work.versions")}><RowList>{versions.versions.map((item) => {
        const facts = { title: t("web.portal.work.version", { version: item.no }), detail: t("web.portal.work.sent", { name: item.publisherDisplayName, date: times.text(item.issuedAt, quote.job.siteZone) }), end: money(locale, item.totalMinor, item.currency) };
        return item.id === quote.id ? <Row key={item.id} {...facts} /> : <Row key={item.id} {...facts} to={`/portal/jobs/${encodeURIComponent(id)}/quote/${encodeURIComponent(item.id)}`} />;
      })}</RowList></Section>}
    </div>}
    {quote && <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) setDialog(null); }} title={dialog === "decline" ? t("web.portal.work.declineTitle") : t("web.portal.work.approveTitle")} closeLabel={t("web.portal.work.close")} footer={dialog && <Button variant={dialog === "decline" ? "destructive" : "primary"} disabled={blocked || !quote.actions[dialog] || (typeof navigator !== "undefined" && !navigator.onLine)} pending={outcome === "processing"} onClick={() => void decide(dialog)}>{dialog === "approve" ? t("web.portal.work.approveAmount", { amount }) : t("web.portal.work.decline")}</Button>}>
      <div className="space-y-4">
        <div>
          <p className="decision-amount"><bdi>{amount}</bdi></p>
          <p className="mt-1">{quote.job.providerDisplayName} · {t("web.portal.work.version", { version: quote.no })}</p>
          <p className="decision-line">{quote.job.reference} · {jobTitle(t,quote.job.jobTitle,quote.job.reference)} · {quote.job.placeAlias}</p>
        </div>
        <p>{dialog === "decline" ? t("web.portal.work.declineEffect") : t("web.portal.work.effect")}</p>
        {dialog === "approve" && <AgreedText original={{ text: quote.terms.consentText, lang: quote.terms.contractLocale }} view={consentView} labels={labels} noted={false} />}
        <p className="decision-line">{t("web.portal.work.approver", { name: quote.job.namedApproverDisplayName })}</p>
      </div>
    </Dialog>}
  </Frame>;
}
// The panel and its button already ask for the decision, so only a quote that is not waiting for this reader needs a badge.
function quoteStatus(t: T, quote: QuoteData): BadgeProps | undefined {
  if (quote.actions.approve) return undefined;
  switch (quote.state) {
    case "approved": return { label: t("web.portal.work.approved"), tone: "success" };
    case "declined": return { label: t("web.portal.work.declined"), glyph: "cancel" };
    case "expired": return { label: t("web.portal.work.expired"), glyph: "clock" };
    case "superseded": return { label: t("web.portal.work.replaced"), glyph: "replace" };
    case "withdrawn": return { label: t("web.portal.work.withdrawn"), glyph: "cancel" };
    case "issued": return quote.viewerIsNamedApprover ? { label: t("web.portal.work.current") } : { label: t("web.portal.status.approval"), glyph: "clock" };
  }
}
