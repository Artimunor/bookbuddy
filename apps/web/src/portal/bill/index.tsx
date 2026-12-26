import { getJobBillRoute, type BillProjection, type LinkOpening } from "@plannearby/api-contract";
import { billStanding } from "@plannearby/domain";
import { useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "react-router";
import { Button, Card, EmptyState, ErrorState, FactList, Glyph, LoadingState, Row, RowList, Section, Stamp, StatusBanner, type BadgeProps } from "../../ui";
import { jobTitle, Frame, money, PortalClock } from "../now/common";
import { takeCheckedOpening } from "../notifications/handoff";
import { useCloseout, useScopeKey } from "../completion/common";
import { LineLabel } from "../completion/line-label";
import { UntranslatedNote, translatedOnly, useUntranslated } from "../completion/untranslated";
import "./styles.css";

type CustomerBill = Extract<BillProjection, { audience: "customer" }>;
export function Bill() { const { id = "" } = useParams(); const scope = useScopeKey(); return <BillPage key={`${scope}:${id}`} id={id} />; }
function BillPage({ id }: { id: string }) {
  const { api, t, times, locale, bootstrap, activeContext } = useCloseout(); const location = useLocation(); const opening = useRef<{ key: string; state: unknown; value: LinkOpening | null } | null>(null); const [data, setData] = useState<CustomerBill | null>(null); const [error, setError] = useState(false); const [generation, setGeneration] = useState(0); const [copied, setCopied] = useState(false);
  useEffect(() => { const controller = new AbortController(); setData(null); setError(false); const key = `${bootstrap?.sessionId ?? ""}:${activeContext?.contextId ?? ""}:${id}:${locale}`; if (!opening.current || opening.current.key !== key || opening.current.state !== location.state) opening.current = { key, state: location.state, value: takeCheckedOpening(location.state, bootstrap?.sessionId, activeContext?.contextId ?? null) }; const checked = opening.current.value; if (generation === 0 && checked?.kind === "bill" && checked.bill.audience === "customer" && checked.bill.job.jobId === id) { setData(checked.bill); return () => controller.abort(); } void api.request(getJobBillRoute, { params: { j: id } }, { signal: controller.signal }).then(result => { if (controller.signal.aborted) return; if (result.ok && result.data.audience === "customer" && result.data.job.jobId === id) setData(result.data); else setError(true); }); return () => controller.abort(); }, [api, id, locale, generation, location.state, bootstrap?.sessionId, activeContext?.contextId]);
  async function fresh(action: "copy" | "open") { if (!data?.bill || !navigator.onLine) return; const result = await api.request(getJobBillRoute, { params: { j: id } }); if (!result.ok || result.data.audience !== "customer" || result.data.bill?.id !== data.bill.id) { setError(true); setData(null); return; } const bill = result.data.bill; setData(result.data); if (action === "copy" && bill.outcome.status === "due" && bill.paymentInstructions) { try { await navigator.clipboard.writeText(bill.paymentInstructions.reference); setCopied(true); } catch { setCopied(false); } } if (action === "open" && bill.documentUrl) window.open(bill.documentUrl, "_blank", "noopener,noreferrer"); }
  const untranslated = useUntranslated();
  const bill = data?.bill;
  const jobPath = `/portal/jobs/${encodeURIComponent(id)}`;
  const due = bill?.outcome.status === "due" && bill.state === "issued";
  const held = !!bill && billStanding(bill) === "held";
  const status: BadgeProps | undefined = !bill ? undefined
    : bill.outcome.status === "paid" ? { label: t("web.portal.closeout.paid"), tone: "success" }
    : bill.outcome.status === "checking" ? undefined
    : held ? { label: t("shared.notice.billCollectionDeferred"), tone: "info", glyph: "pause" }
    : due ? { label: t("web.portal.closeout.due"), tone: "attention" } : { label: t("web.portal.work.replaced"), glyph: "replace" };
  const lines = (bill?.lines ?? []).map(line => ({ line, label: { original: { text: line.originalLabel, language: line.originalLanguage }, reading: line.labelReading } }));
  const howToPay = due && bill.paymentInstructions ? [{ original: bill.paymentInstructions.instructions, reading: null }] : [];
  const labels = lines.map(({ label }) => label);
  // The line belongs with the first text it explains, and speaks for the items only when they need it too.
  const noteAtPayment = untranslated(howToPay).length > 0;
  const note = data && <UntranslatedNote provider={data.job.providerDisplayName} texts={noteAtPayment && !untranslated(labels).length ? howToPay : [...howToPay, ...labels]} />;
  const amount = bill && <p className="bill-amount tabular-nums"><bdi>{money(locale, bill.totalMinor, bill.currency)}</bdi></p>;
  return <Frame title={t("web.portal.closeout.bill")} back={{ to: jobPath, label: t("web.portal.closeout.back") }} status={status}
    context={data && [data.job.reference, jobTitle(t, data.job.title, data.job.reference), data.job.placeAlias].filter(Boolean).join(" · ")}
    actions={bill?.documentUrl ? { primary: { label: t("web.portal.closeout.openBill"), variant: bill.paymentInstructions ? "secondary" : "primary", onClick: () => void fresh("open") } } : undefined}
    aside={data && bill && <>
      <FactList items={[
        { label: t("web.portal.closeout.billNumber"), value: <bdi>{bill.number}</bdi> },
        { label: t("web.portal.closeout.billIssued"), value: <PortalClock at={bill.issuedAt} zone={data.job.siteZone} /> },
        ...(due ? [] : [{ label: t("web.portal.closeout.billDueDate"), value: <PortalClock at={bill.dueAt} zone={data.job.siteZone} /> }]),
      ]} />
      <RowList>
        {bill.openCases.map(item => <Row key={item.id} lead="alert" to={`${jobPath}/cases/${encodeURIComponent(item.id)}`} title={t("web.portal.hub.case", { reference: item.reference })} status={{ label: t("web.portal.hub.caseState", { state: item.state }), tone: "attention" }} />)}
        <Row lead="message" to={`${jobPath}/cases/new?category=bill&billId=${encodeURIComponent(bill.id)}`} title={t("web.portal.closeout.askBill")} />
      </RowList>
    </>}>
    {!data && (error ? <ErrorState title={t("web.portal.closeout.unavailable")} retryLabel={t("web.portal.closeout.retry")} onRetry={() => setGeneration(n => n + 1)} /> : <LoadingState label={t("web.portal.closeout.loading")} />)}
    {data && !bill && <EmptyState glyph="decision" title={t("web.portal.closeout.noBill", { provider: data.job.providerDisplayName })} />}
    {data && bill && <>
      {due ? <div className="bb-night bill-pay">
        <div>
          {amount}
          {!held && <p className="bill-due"><span>{t("web.portal.closeout.billDueDate")}</span> <PortalClock at={bill.dueAt} zone={data.job.siteZone} /></p>}
        </div>
        {bill.activeDeferral && <p className="bill-hold"><Glyph name="pause" /><span>{t("web.portal.closeout.billHold", { amount: money(locale, bill.activeDeferral.amountMinor, bill.currency), time: times.text(bill.activeDeferral.reviewAt, data.job.siteZone) })}</span></p>}
        {(bill.paymentInstructions || !bill.activeDeferral) && <section className="bill-how" aria-labelledby="bill-how">
          <h2 id="bill-how" className="text-section-title">{t("web.portal.closeout.payDirect", { provider: data.job.providerDisplayName })}</h2>
          {bill.paymentInstructions ? <>
            <p className="bb-passage" lang={bill.paymentInstructions.instructions.language} dir="auto">{bill.paymentInstructions.instructions.text}</p>
            {noteAtPayment && note}
            <div className="bill-reference">
              <p className="text-label">{t("web.portal.closeout.reference", { reference: bill.paymentInstructions.reference })}</p>
              <Button variant="live" onClick={() => void fresh("copy")}><Glyph name={copied ? "check" : "copy"} />{t("web.portal.closeout.copy")}</Button>
              <p className="bill-copied" role="status">{copied && t("web.portal.closeout.copied")}</p>
            </div>
          </> : <p>{t("web.portal.closeout.payUsingBill", { reference: bill.number })}</p>}
        </section>}
      </div> : <>
        {bill.outcome.status === "checking" && <StatusBanner tone="attention" title={t("web.portal.closeout.transfer")} />}
        <Card>
          <p className="text-label" dir="auto">{data.job.providerDisplayName}</p>
          {amount}
          {bill.outcome.status === "paid" && <p className="mt-2">{t("web.portal.closeout.providerStatement")}</p>}
        </Card>
      </>}
      <Section title={t("web.portal.closeout.lines")}>
        {!noteAtPayment && note}
        <ul className="bill-lines">
          {lines.map(({ line, label }) => <li key={line.lineNo}>
            <div><LineLabel {...translatedOnly(label)} /></div>
            <bdi className="tabular-nums">{money(locale, line.netMinor + line.taxMinor, bill.currency)}</bdi>
          </li>)}
          <li data-total><div>{t("web.portal.work.total")}{bill.matchesApprovedScope && <span className="bill-match"><Glyph name="check" />{t("web.portal.closeout.matches")}</span>}</div>
            <bdi className="tabular-nums">{money(locale, bill.totalMinor, bill.currency)}</bdi></li>
        </ul>
      </Section>
      {bill.history.length > 0 && <Section title={t("web.portal.closeout.paymentRecord")}><ol className="bb-rows bill-history">{bill.history.map(stamp => {
        const title = stamp.kind === "matched" ? t("web.portal.closeout.markedPaid") : stamp.kind === "no_funds_received" ? t("web.portal.closeout.noFunds") : stamp.kind === "refund_recorded" ? t("web.portal.closeout.refund") : t("web.portal.closeout.transfer");
        return <li key={stamp.id}>
          <Stamp kind="decision" glyph={stamp.kind === "matched" ? "check" : stamp.kind === "refund_recorded" ? "replace" : stamp.kind === "no_funds_received" ? "alert" : "clock"}
            title={stamp.kind === "matched" && stamp.corrected ? `${title} · ${t("web.portal.closeout.corrected")}` : title}
            actor={{ name: stamp.actorDisplayName, role: t("web.portal.closeout.providerAdmin") }}
            time={<PortalClock at={stamp.at} zone={data.job.siteZone} />} />
          {"reason" in stamp && stamp.reason && <p className="bill-reason" dir="auto">{stamp.reason}</p>}
        </li>;
      })}</ol></Section>}
      {data.priorBills.length > 0 && <ul className="text-supporting text-muted">{data.priorBills.map(prior => <li key={prior.id}>{t("web.portal.closeout.replaced", { number: prior.number })}</li>)}</ul>}
    </>}
  </Frame>;
}
