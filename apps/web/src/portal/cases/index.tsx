import { appendCaseEventRoute, getJobCompletionRoute, getProblemCaseRoute, listJobCasesRoute, submitProblemCaseRoute, type CompletionProjection, type LinkOpening, type ProblemCaseProjection, type RouteRequest } from "@plannearby/api-contract";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { Button, Card, ChoiceGroup, ErrorState, FactList, Glyph, LoadingState, Picker, Section, SwitchRow, type FactListProps, type GlyphName } from "../../ui";
import { jobTitle, Frame, PortalClock, type T } from "../now/common";
import { takeCheckedOpening } from "../notifications/handoff";
import { Authored, CommandState, useCloseout, useScopeKey } from "../completion/common";
import { LineLabel } from "../completion/line-label";
import { AttachmentThumb, MediaPicker, type SelectedMedia } from "../media";
import { usePendingOperation } from "../session/pending-operation";
import "./styles.css";

type Category = "quality" | "damage" | "bill" | "timing" | "other";
type NewBody = RouteRequest<typeof submitProblemCaseRoute.input>["body"];
type UpdateBody = RouteRequest<typeof appendCaseEventRoute.input>["body"];
type Participant = Extract<ProblemCaseProjection, { audience: "reporter" | "case_owner" }>;
type Scope = Extract<CompletionProjection, { audience: "customer" }>;
const categories = ["quality", "damage", "bill", "timing", "other"] as const satisfies readonly Category[];
function categoryLabel(t: T, category: Category) {
  switch (category) {
    case "quality": return t("web.portal.closeout.quality");
    case "damage": return t("web.portal.closeout.damage");
    case "bill": return t("web.portal.closeout.bill");
    case "timing": return t("web.portal.closeout.timing");
    case "other": return t("web.portal.closeout.other");
  }
}
function eventTitle(t: T, kind: Participant["history"][number]["kind"]): { glyph: GlyphName; label: string } {
  switch (kind) {
    case "acknowledged": return { glyph: "check", label: t("web.portal.closeout.caseAcknowledged") };
    case "reporter_update": return { glyph: "message", label: t("web.portal.closeout.caseAdded") };
    case "substantive_update": return { glyph: "info", label: t("web.portal.closeout.casePosted") };
    case "correction_requested": return { glyph: "replace", label: t("web.portal.closeout.caseCorrection") };
    case "resolved": return { glyph: "check", label: t("web.portal.closeout.caseResolved") };
    case "closed": return { glyph: "decision", label: t("web.portal.closeout.caseEnded") };
  }
}
export function Cases() { const { id = "", caseId = "" } = useParams(); const scope = useScopeKey(); return caseId === "new" ? <NewCase key={`${scope}:${id}`} id={id} /> : <CasePage key={`${scope}:${id}:${caseId}`} id={id} caseId={caseId} />; }
function NewCase({ id }: { id: string }) {
  const { api, t, locale } = useCloseout(); const navigate = useNavigate(); const [search] = useSearchParams(); const [category, setCategory] = useState<Category | "">(search.get("category") === "bill" ? "bill" : ""); const [description, setDescription] = useState(""); const [preview, setPreview] = useState<{ businessId: string; providerName: string } | null>(null); const [previewReady, setPreviewReady] = useState(false); const [error, setError] = useState(false); const [share, setShare] = useState(false); const [scope, setScope] = useState<Scope | null>(null); const [affected, setAffected] = useState(""); const [attempt, setAttempt] = useState(0);
  const [media, setMedia] = useState<SelectedMedia[]>([]); const [stageId] = useState(() => crypto.randomUUID()); const [mediaBusy, setMediaBusy] = useState(false);
  useEffect(() => { const controller = new AbortController(); void api.request(getJobCompletionRoute, { params: { j: id } }, { signal: controller.signal }).then(result => { if (!controller.signal.aborted && result.ok && result.data.audience === "customer") setScope(result.data); }); return () => controller.abort(); }, [api, id]);
  useEffect(() => { const controller = new AbortController(); setPreview(null); setPreviewReady(false); setShare(false); setError(false); if (category) void api.request(listJobCasesRoute, { params: { j: id }, query: { category } }, { signal: controller.signal }).then(result => { if (controller.signal.aborted) return; if (result.ok) { setPreview(result.data.newCaseAudience); setShare(!!result.data.newCaseAudience); setPreviewReady(true); } else setError(true); }); return () => controller.abort(); }, [api, id, category, attempt]);
  const open = (caseId: string) => navigate(`/portal/jobs/${encodeURIComponent(id)}/cases/${encodeURIComponent(caseId)}`, { replace: true });
  const command = usePendingOperation(`report-case:${id}`, (body: NewBody) => api.request(submitProblemCaseRoute, { params: { j: id }, body }), value => open(value.receipt.id), undefined, {
    includeResource: true,
    onCommitted: status => { if (status.resource?.kind === "case") open(status.resource.id); },
  });
  const busy = command.state === "sending" || command.state === "checking" || command.state === "committed";
  function send() { if (!category || !description.trim() || !previewReady || busy || mediaBusy) return; const selected = affected ? scope?.approvedScope.lines[Number(affected) - 1]?.ref : undefined; const billId = category === "bill" ? search.get("billId") : null; const audience = share && preview ? category === "bill" ? "provider_billing" : category === "quality" || category === "damage" ? "provider_rectification" : null : null; command.start({ operationId: crypto.randomUUID(), payload: { id: crypto.randomUUID(), reportEventId: crypto.randomUUID(), category, description: { language: locale, text: description }, evidence: media.map(item => item.id), expectedProviderAudience: audience, ...(selected ? { affectedItem: selected } : {}), ...(billId ? { billId } : {}) } }); }
  return <Frame width="form" title={t("web.portal.closeout.problem")} back={{ to: `/portal/jobs/${encodeURIComponent(id)}`, label: t("web.portal.closeout.back") }}
    context={scope && [scope.job.reference, jobTitle(t, scope.job.title, scope.job.reference), scope.job.placeAlias].filter(Boolean).join(" · ")}
    actions={{ note: t("web.portal.closeout.reportAudience"), primary: { label: t("web.portal.closeout.sendReport"), disabled: !category || !description.trim() || !previewReady || busy || mediaBusy, onClick: send } }}>
    <Card><fieldset className="case-form" disabled={busy}>
      <ChoiceGroup layout="grid" label={t("web.portal.closeout.category")} value={category || null} onValueChange={setCategory}
        options={categories.map(value => ({ value, label: categoryLabel(t, value) }))} />
      {error && <ErrorState title={t("web.portal.closeout.unavailable")} retryLabel={t("web.portal.closeout.retry")} onRetry={() => setAttempt(n => n + 1)} />}
      <label className="bb-field"><span className="text-label">{t("web.portal.closeout.description")}</span><textarea className="bb-input" rows={5} dir="auto" maxLength={4000} value={description} onChange={event => setDescription(event.target.value)} /></label>
      <MediaPicker caller="case" parentScopeId={id} stageId={stageId} value={media} onChange={setMedia} onBusyChange={setMediaBusy} disabled={busy} />
      {scope && <Picker label={t("web.portal.closeout.affected")} value={affected} onSelect={setAffected}
        options={[{ value: "", name: t("web.portal.closeout.none") },
          ...scope.approvedScope.lines.map((line, index) => ({ value: String(index + 1), name: line.label.reading?.status === "ready" ? line.label.reading.text : line.label.original.text }))]} />}
      {previewReady && preview && <SwitchRow label={t("web.portal.closeout.shareProvider", { name: preview.providerName })} checked={share} onCheckedChange={setShare} />}
      {previewReady && !preview && <p className="text-supporting text-muted">{t("web.portal.closeout.noProvider")}</p>}
    </fieldset></Card>
    <CommandState status={command.state} check={command.check} />
  </Frame>;
}
function CasePage({ id, caseId }: { id: string; caseId: string }) {
  const { api, t, times, locale, bootstrap, activeContext } = useCloseout(); const location = useLocation(); const opening = useRef<{ key: string; state: unknown; value: LinkOpening | null } | null>(null); const [data, setData] = useState<Participant | null>(null); const [error, setError] = useState(false); const [generation, setGeneration] = useState(0); const [description, setDescription] = useState(""); const [loading, setLoading] = useState(false);
  const [media, setMedia] = useState<SelectedMedia[]>([]); const [stageId, setStageId] = useState(() => crypto.randomUUID()); const [mediaBusy, setMediaBusy] = useState(false);
  useEffect(() => { const controller = new AbortController(); setData(null); setError(false); const key = `${bootstrap?.sessionId ?? ""}:${activeContext?.contextId ?? ""}:${id}:${caseId}:${locale}`; if (!opening.current || opening.current.key !== key || opening.current.state !== location.state) opening.current = { key, state: location.state, value: takeCheckedOpening(location.state, bootstrap?.sessionId, activeContext?.contextId ?? null) }; const checked = opening.current.value; if (generation === 0 && checked?.kind === "problem_case" && (checked.case.audience === "reporter" || checked.case.audience === "case_owner") && checked.case.job.jobId === id && checked.case.receipt.id === caseId) { setData(checked.case); return () => controller.abort(); } void api.request(getProblemCaseRoute, { params: { id: caseId } }, { signal: controller.signal }).then(result => { if (controller.signal.aborted) return; if (result.ok && (result.data.audience === "reporter" || result.data.audience === "case_owner") && result.data.job.jobId === id && result.data.receipt.id === caseId) setData(result.data); else setError(true); }); return () => controller.abort(); }, [api, caseId, id, locale, generation, location.state, bootstrap?.sessionId, activeContext?.contextId]);
  const command = usePendingOperation(`case-update:${caseId}`, async (body: UpdateBody) => {
    const result = await api.request(appendCaseEventRoute, { params: { id: caseId }, body });
    if (!result.ok) return result;
    const data = result.data;
    if ((data.audience === "reporter" || data.audience === "case_owner") && data.job.jobId === id) return { ok: true as const, data };
    return { ok: false as const, error: { code: "INVALID_RESPONSE", delivery: "unknown" } };
  }, value => { setData(value); setDescription(""); setMedia([]); setStageId(crypto.randomUUID()); }, undefined, {
    onCommitted: () => { setData(null); setDescription(""); setMedia([]); setStageId(crypto.randomUUID()); setGeneration(n => n + 1); },
  });
  const busy = command.state === "sending" || command.state === "checking";
  function send() { if (!data?.actions.appendReport || !description.trim() || busy || mediaBusy) return; command.start({ operationId: crypto.randomUUID(), payload: { id: crypto.randomUUID(), kind: "reporter_update", content: { language: locale, text: description }, evidence: media.map(item => item.id) } }); }
  async function more() { if (!data?.page.cursor || loading) return; setError(false); setLoading(true); const result = await api.request(getProblemCaseRoute, { params: { id: caseId }, query: { cursor: data.page.cursor } }); if (result.ok && (result.data.audience === "reporter" || result.data.audience === "case_owner") && result.data.job.jobId === id) setData(previous => previous ? { ...result.data as Participant, history: [...previous.history, ...(result.data as Participant).history] } : previous); else setError(true); setLoading(false); }
  const jobPath = `/portal/jobs/${encodeURIComponent(id)}`;
  const receipt = data?.receipt;
  const finished = receipt?.state === "resolved" || receipt?.state === "closed";
  function facts({ receipt, history, job, affectedItem, bill, signOff }: Participant): FactListProps["items"] {
    const clock = (at: number) => <PortalClock at={at} zone={job.siteZone} />;
    const { state, nextUpdateAt } = receipt;
    const promised = state === "open" ? [
      ...(history.some(event => event.kind === "acknowledged") ? [] : [{ label: t("web.portal.closeout.caseReceiptBy"), value: clock(receipt.acknowledgeBy) }]),
      { label: t("web.portal.closeout.caseFirstUpdate"), value: clock(receipt.firstUpdateBy) },
    ] : [];
    return [
      ...promised,
      ...(nextUpdateAt && (state !== "open" || nextUpdateAt > receipt.firstUpdateBy) ? [{ label: t("web.portal.closeout.caseNextUpdate"), value: clock(nextUpdateAt) }] : []),
      { label: t("web.portal.closeout.caseAbout"), value: categoryLabel(t, receipt.category) },
      ...(affectedItem ? [{ label: t("web.portal.closeout.casePart"), value: <LineLabel {...affectedItem.label} /> }] : []),
      ...(bill ? [{ label: t("web.portal.closeout.billNumber"), value: <bdi>{bill.number}</bdi> }] : []),
      { label: t("web.portal.closeout.caseOwner"), value: <bdi>{receipt.caseOwnerDisplayName}</bdi> },
      ...(signOff ? [{ label: t("web.portal.closeout.signedByLabel"), value: <><bdi>{signOff.actorDisplayName}</bdi><span className="block text-supporting text-muted">{clock(signOff.at)}</span></> }] : []),
    ];
  }
  const evidence = (event: { id: string; evidence: Participant["report"]["evidence"] }) => <AttachmentThumb caller="case" parentScopeId={event.id}
    attachments={event.evidence.map(item => ({ attachmentId: item.attachmentId, available: item.availability === "available", photo: item.kind === "photo" }))} />;
  return <Frame title={receipt ? t("web.portal.hub.case", { reference: receipt.reference }) : t("shared.notice.caseOpened")} back={{ to: jobPath, label: t("web.portal.closeout.back") }}
    status={receipt && { label: t("web.portal.hub.caseState", { state: receipt.state }), tone: finished ? "success" : "attention" }}
    context={data && [data.job.reference, jobTitle(t, data.job.title, data.job.reference), data.job.placeAlias].filter(Boolean).join(" · ")}
    asideFirst aside={data && <FactList items={facts(data)} />}
    actions={data?.actions.reviewCompletion ? { primary: { to: `${jobPath}/completion`, label: t("web.portal.closeout.review") } } : undefined}>
    <CommandState status={command.state} check={command.check} />
    {!data && (error ? <ErrorState title={t("web.portal.closeout.unavailable")} retryLabel={t("web.portal.closeout.retry")} onRetry={() => setGeneration(n => n + 1)} /> : <LoadingState label={t("web.portal.closeout.loading")} />)}
    {data && error && <ErrorState title={t("web.portal.closeout.unavailable")} retryLabel={t("web.portal.closeout.retry")} onRetry={() => void more()} />}
    {data && <>
      <Section title={t("web.portal.closeout.caseReported")}>
        <Card><div className="case-entry">
          <p className="text-supporting text-muted"><bdi>{data.report.actorDisplayName}</bdi> · <bdi>{times.text(data.report.at, data.job.siteZone)}</bdi></p>
          <Authored value={data.report.content} />
          {evidence(data.report)}
        </div></Card>
      </Section>
      {data.history.length > 0 && <Section title={t("web.portal.closeout.caseUpdates")}>
        <ol className="case-timeline">{data.history.map(event => {
          const { glyph, label } = eventTitle(t, event.kind);
          return <li key={event.id}>
            <span className="bb-stamp-icon"><Glyph name={glyph} /></span>
            <div className="case-entry">
              <div>
                <h3 className="text-label">{label}</h3>
                <p className="text-supporting text-muted"><bdi>{event.actorDisplayName}</bdi> · <bdi>{times.text(event.at, data.job.siteZone)}</bdi></p>
              </div>
              {event.content && <Authored value={event.content} />}
              {evidence(event)}
            </div>
          </li>;
        })}</ol>
        {data.page.cursor && <div><Button variant="secondary" disabled={loading} onClick={() => void more()}>{t("web.portal.closeout.more")}</Button></div>}
      </Section>}
      {data.actions.appendReport && <Card footer={<Button disabled={!description.trim() || busy || mediaBusy} onClick={send}>{t("web.portal.closeout.addCase")}</Button>}>
        <div className="case-form">
          <label className="bb-field"><span className="text-label">{t("web.portal.closeout.addition")}</span><textarea className="bb-input" rows={4} dir="auto" maxLength={4000} value={description} disabled={busy} onChange={event => setDescription(event.target.value)} /></label>
          <MediaPicker key={stageId} caller="case" parentScopeId={caseId} stageId={stageId} value={media} onChange={setMedia} onBusyChange={setMediaBusy} disabled={busy} />
        </div>
      </Card>}
    </>}
  </Frame>;
}
