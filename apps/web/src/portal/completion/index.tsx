import { getJobCompletionRoute, signOffCompletionRoute, type CompletionProjection, type LinkOpening } from "@plannearby/api-contract";
import { useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "react-router";
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, FactList, Glyph, LoadingState, Row, RowList, Section, type BadgeProps, type DockProps } from "../../ui";
import { jobTitle, Frame, money, PortalClock } from "../now/common";
import { takeCheckedOpening } from "../notifications/handoff";
import { Authored, CommandState, useCloseout, useScopeKey } from "./common";
import { LineLabel } from "./line-label";
import { UntranslatedNote, translatedOnly } from "./untranslated";
import { AttachmentThumb } from "../media";
import { usePendingOperation } from "../session/pending-operation";
import "./styles.css";

type Completion = Extract<CompletionProjection, { audience: "customer" }>;
type Sign = { operationId: string; payload: { id: string; termsHash: string }; completionId: string };
export function Completion() { const { id = "" } = useParams(); const scope = useScopeKey(); return <CompletionPage key={`${scope}:${id}`} id={id} />; }
function CompletionPage({ id }: { id: string }) {
  const { api, locale, t, bootstrap, activeContext } = useCloseout();
  const location = useLocation();
  const opening = useRef<{ key: string; state: unknown; value: LinkOpening | null } | null>(null);
  const [data, setData] = useState<Completion | null>(null); const [error, setError] = useState(false); const [generation, setGeneration] = useState(0); const [open, setOpen] = useState(false);
  useEffect(() => { const controller = new AbortController(); setData(null); setError(false); const key = `${bootstrap?.sessionId ?? ""}:${activeContext?.contextId ?? ""}:${id}:${locale}`; if (!opening.current || opening.current.key !== key || opening.current.state !== location.state) opening.current = { key, state: location.state, value: takeCheckedOpening(location.state, bootstrap?.sessionId, activeContext?.contextId ?? null) }; const checked = opening.current.value; if (generation === 0 && checked?.kind === "completion" && checked.completion.audience === "customer" && checked.completion.job.jobId === id) { setData(checked.completion); return () => controller.abort(); } void api.request(getJobCompletionRoute, { params: { j: id } }, { signal: controller.signal }).then(result => { if (controller.signal.aborted) return; if (result.ok && result.data.audience === "customer" && result.data.job.jobId === id) setData(result.data); else setError(true); }); return () => controller.abort(); }, [api, id, locale, generation, location.state, bootstrap?.sessionId, activeContext?.contextId]);
  const command = usePendingOperation(`sign-off:${id}`, (op: Sign) => api.request(signOffCompletionRoute, { params: { id: op.completionId }, body: { operationId: op.operationId, payload: op.payload } }), value => { setData(value); setOpen(false); }, undefined, {
    onCommitted: () => { setData(null); setOpen(false); setGeneration(n => n + 1); },
  });
  useEffect(() => { if (command.state === "checking" || command.state === "failed") setOpen(false); }, [command.state]);
  const busy = command.state === "sending" || command.state === "checking";
  function sign() { if (!data?.submission || !data.actions.signOff || busy) return; command.start({ operationId: crypto.randomUUID(), completionId: data.submission.id, payload: { id: crypto.randomUUID(), termsHash: data.approvedScope.termsHash } }); }
  const jobPath = `/portal/jobs/${encodeURIComponent(id)}`;
  const submission = data?.submission;
  const awaiting = !data?.signOff && submission?.state === "submitted";
  const mine = awaiting && data?.actions.signOff;
  const approver = data && t("web.portal.closeout.approver", { name: data.namedApproverDisplayName, place: data.job.placeAlias });
  const status: BadgeProps | undefined = data?.signOff ? { label: t("web.portal.work.signedOff"), tone: "success" }
    : mine ? { label: t("web.portal.closeout.waiting"), tone: "attention", glyph: "decision" }
    : submission ? { label: t("web.portal.hub.completionState", { state: submission.state }), glyph: awaiting ? "clock" : "replace" } : undefined;
  const actions: DockProps | undefined = data?.signOff
    ? data.actions.seeBill ? { primary: { to: `${jobPath}/bill`, label: t("web.portal.closeout.seeBill") } } : undefined
    : mine ? { note: t("web.portal.closeout.signEffect"), primary: { label: t("web.portal.closeout.sign"), disabled: busy, onClick: () => setOpen(true) } } : undefined;
  const by = (stamp: { actorDisplayName: string; at: number }, zone: string) => <>
    <bdi>{stamp.actorDisplayName}</bdi><span className="block text-supporting text-muted"><PortalClock at={stamp.at} zone={zone} /></span>
  </>;
  const texts = data ? [data.approvedScope.scope, ...data.approvedScope.lines.map(line => line.label), ...(data.approvedScope.exclusions ? [data.approvedScope.exclusions] : []),
    ...(submission?.items ?? []).flatMap(item => item.outcome === "done" ? [item.result, ...(item.evidenceAlternative ? [item.evidenceAlternative] : [])] : [item.reason])] : [];
  const parts = data && submission && <Card><ul className="signoff-parts">{data.approvedScope.lines.map((line, index) => {
    const item = submission.items.find(entry => JSON.stringify(entry.scope) === JSON.stringify(line.ref));
    return <li key={index} className="signoff-part">
      <div className="signoff-part-head">
        <h3 className="text-section-title"><LineLabel {...translatedOnly(line.label)} /></h3>
        {item && <Badge tone={item.outcome === "done" ? "success" : "attention"} glyph={item.outcome === "done" ? "check" : "alert"}
          label={item.outcome === "done" ? t("web.portal.closeout.done") : t("web.portal.closeout.notDone")} />}
      </div>
      {item && <>
        <Authored originalShown value={translatedOnly(item.outcome === "done" ? item.result : item.reason)} />
        <div className="signoff-evidence">
          <h4 className="text-supporting text-muted">{t("web.portal.closeout.evidence")}</h4>
          {item.outcome === "done" && item.evidenceAlternative && <Authored originalShown value={translatedOnly(item.evidenceAlternative)} />}
          {item.photos.length ? <AttachmentThumb caller="completion" parentScopeId={item.id} attachments={item.photos.map(photo => ({ attachmentId: photo.attachmentId, available: photo.availability === "available", photo: true, caption: photo.caption?.original.text }))} />
            : <p className="signoff-no-photo"><Glyph name="photo" />{t("web.portal.closeout.noPhoto")}</p>}
        </div>
      </>}
    </li>;
  })}</ul></Card>;
  return <Frame title={data?.signOff ? t("web.portal.hub.completion") : t("web.portal.closeout.review")} back={{ to: jobPath, label: t("web.portal.closeout.back") }} status={status} actions={actions}
    context={data && [data.job.reference, jobTitle(t, data.job.title, data.job.reference), data.job.placeAlias].filter(Boolean).join(" · ")}
    aside={data && <>
      <FactList items={[
        { label: t("web.portal.work.total"), value: <bdi>{money(locale, data.approvedScope.totalMinor, data.approvedScope.currency)}</bdi>, strong: true },
        { label: t("web.portal.work.quote"), value: t("web.portal.work.version", { version: data.approvedScope.version }) },
        ...(submission ? [{ label: t("web.portal.closeout.submittedByLabel"), value: by(submission.submitted, data.job.siteZone) }] : []),
        ...(data.signOff ? [{ label: t("web.portal.closeout.signedByLabel"), value: by(data.signOff, data.job.siteZone) }] : []),
      ]} />
      {awaiting && !mine && <p className="text-supporting text-muted">{approver}</p>}
    </>}>
    {!data && (error ? <ErrorState title={t("web.portal.closeout.unavailable")} retryLabel={t("web.portal.closeout.retry")} onRetry={() => setGeneration(n => n + 1)} /> : <LoadingState label={t("web.portal.closeout.loading")} />)}
    <CommandState status={command.state} check={command.check} />
    {data && <>
      <UntranslatedNote provider={data.job.providerDisplayName} texts={texts} />
      {!submission ? <EmptyState glyph="clock" title={t("web.portal.closeout.notSubmitted")} detail={t("web.portal.closeout.notSubmittedDetail")} />
        : data.signOff ? parts : <Section title={t("web.portal.hub.completion")}>{parts}</Section>}
      <Section title={t("web.portal.closeout.approvedWork")}>
        <Authored originalShown value={translatedOnly(data.approvedScope.scope)} />
        {!submission && <RowList>{data.approvedScope.lines.map((line, index) => <Row key={index} title={<LineLabel {...translatedOnly(line.label)} />} />)}</RowList>}
      </Section>
      {data.approvedScope.exclusions && <Section title={t("web.portal.closeout.exclusions")}><Authored originalShown value={translatedOnly(data.approvedScope.exclusions)} /></Section>}
      {(data.openCases.length > 0 || data.actions.reportProblem) && <RowList>
        {data.openCases.map(item => <Row key={item.id} lead="alert" to={`${jobPath}/cases/${encodeURIComponent(item.id)}`} title={t("web.portal.hub.case", { reference: item.reference })} status={{ label: t("web.portal.hub.caseState", { state: item.state }), tone: "attention" }} />)}
        {data.actions.reportProblem && <Row lead={data.openCases.length ? "message" : "alert"} to={`${jobPath}/cases/new`} title={t("web.portal.closeout.problem")} />}
      </RowList>}
      <Dialog open={open} onOpenChange={setOpen} title={t("web.portal.closeout.sign")} closeLabel={t("web.portal.closeout.close")} footer={<Button disabled={busy} onClick={sign}>{t("web.portal.closeout.confirm")}</Button>}>
        <div className="space-y-3">
          <p className="text-label">{data.job.reference} · {jobTitle(t, data.job.title, data.job.reference)}</p>
          <p>{approver}</p>
          <p>{t("web.portal.closeout.signEffect")}</p>
        </div>
      </Dialog>
    </>}
  </Frame>;
}
