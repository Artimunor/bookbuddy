import { completionIdSchema, completionItemIdSchema, getJobCompletionRoute, getJobRoute, returnCompletionRoute, submitCompletionRoute, type CompletionProjection, type CompletionSubmissionInput } from "@plannearby/api-contract";
import { uuid } from "expo";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useApiClient, useCommand, useRemote } from "../../api";
import { useFormat, useT } from "../../i18n";
import { useAttach, useOpenMediaPreview, type MediaTransfer } from "../../media";
import { useSession } from "../../session";
import { Button, Card, Dock, Screen, SegmentedControl, TextField } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { readingLanguageLabel } from "../s-12/language";
import { AttachmentTiles, PhotoTile, useAttachNavigation } from "../c-02/attachments";
import { time } from "../c-06/Screen";
import { minorAmount, useLocalDraft } from "../f-04/draft";
import { useDraft } from "../../repository/hooks";
import { useOffline } from "../s-02/flow";
import { confirmAction } from "../s-17/confirmAction";
import { keptPhotos, prefillIfNoDraft, refKey, type Draft, type DraftItem } from "./prefill";
import { canTakeBack, takeBackRevision } from "./take-back";

type ForemanCompletion = Extract<CompletionProjection, { audience: "foreman" }>;
type Line = ForemanCompletion["approvedScope"]["lines"][number];
const empty: Draft = { items: {} };
const lineKey = (line: Line) => refKey(line.ref);
type PhotosByLine = Record<string, readonly MediaTransfer[]>;
type PublishedItem = NonNullable<ForemanCompletion["submission"]>["items"][number];
const emptyLine: DraftItem = { outcome: "", note: "", alternative: "" };
function patchItem(draft: Draft, key: string, patch: Partial<DraftItem>): Draft {
  return { ...draft, items: { ...draft.items, [key]: { ...emptyLine, ...draft.items[key], ...patch } } };
}

function invoiceDraft(draft: Draft, total: number) {
  const billReference = draft.billReference?.trim() ?? "";
  const amount = draft.billAmount?.trim() ?? "";
  if (!billReference && !amount) return {};
  const billAmountMinor = minorAmount(amount);
  return billReference && billReference.length <= 500 && billAmountMinor === total && total > 0
    ? { billReference, billAmountMinor } : null;
}
export default function WrapUpScreen() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>(); const { session } = useSession();
  return <WrapUpRoute key={`${session?.sessionId}:${session?.activeContext?.contextId}:${jobId}`} />;
}
function WrapUpRoute() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>(); const router = useRouter(); const t = useT(); const { bootstrap } = useSession(); const offline = useOffline();
  const format = useFormat();
  const remote = useRemote(getJobCompletionRoute, { params: { j: jobId ?? "" } }, { enabled: !!jobId }); const command = useCommand(submitCompletionRoute);
  const takeBack = useCommand(returnCompletionRoute); const client = useApiClient();
  const draftKey = `wrapup:${jobId ?? "missing"}` as const;
  const local = useLocalDraft<Draft>(draftKey, empty); const stored = useDraft<Draft>(draftKey);
  // A successful take-back outranks an earlier submit result held by this screen; the next submit replaces it again.
  const [taken, setTaken] = useState<ForemanCompletion | null>(null);
  const latest = taken ?? command.result ?? remote.data;
  const data = latest?.audience === "foreman" ? latest as ForemanCompletion : null;
  const transfer = useAttach(jobId ? "completion" : undefined, jobId);
  const navigation = useAttachNavigation(); const preview = useOpenMediaPreview();
  const [photoError, setPhotoError] = useState(false);
  // A returned completion, taken back or sent back by the customer, reopens the form with what was submitted,
  // once the saved draft has been read so that an existing draft is never overwritten.
  const returned = data?.submission?.state === "returned" && data.actions.submit ? data.submission : null;
  const prefilled = useRef<string | null>(null);
  useEffect(() => {
    if (!returned || !stored.loaded || prefilled.current === returned.id) return;
    prefilled.current = returned.id;
    const start = prefillIfNoDraft(stored.draft?.value, local.value, returned);
    if (start) local.change(start);
  }, [returned, stored.loaded, stored.draft, local]);
  const photos: PhotosByLine = {};
  for (const [key, item] of Object.entries(local.value.items)) {
    if (item.photoStage) photos[key] = transfer.items.filter(photo => photo.selected && photo.stageId === item.photoStage);
  }
  const waitingPhotos = !transfer.loaded || Object.entries(photos).some(([key, items]) => local.value.items[key]?.outcome === "done" && items.some(item => item.state !== "ready"));
  const keptCount = (line: Line) => { const item = local.value.items[lineKey(line)]; return item?.outcome === "done" ? keptPhotos(data?.submission ?? null, line.ref, item.kept).photos.length : 0; };
  const photoCount = Object.entries(photos).reduce((n, [key, items]) => n + (local.value.items[key]?.outcome === "done" ? items.length : 0), 0)
    + (data?.approvedScope.lines.reduce((n, line) => n + keptCount(line), 0) ?? 0);
  const busy = [command.state, takeBack.state].some(state => state === "sending" || state === "checking");
  function submit() {
    if (!jobId || !data || !data.actions.submit || offline || busy || waitingPhotos || photoCount > 8) return;
    const invoice = invoiceDraft(local.value, data.approvedScope.totalMinor);
    if (!invoice) return;
    const items: CompletionSubmissionInput["items"] = [];
    for (const line of data.approvedScope.lines) {
      const key = lineKey(line); const item = local.value.items[key];
      if (!item || !item.note.trim() || (item.outcome !== "done" && item.outcome !== "not_done")) return;
      const attachmentIds = item.outcome === "done" ? [...keptPhotos(data.submission, line.ref, item.kept).photos, ...photos[key] ?? []].map(photo => photo.attachmentId) : [];
      if (item.outcome === "done" && !attachmentIds.length && !line.evidenceAlternative) return;
      const common = { id: completionItemIdSchema.parse(uuid.v4()), scope: line.ref, originalLanguage: line.label.original.language, photos: attachmentIds.map(attachmentId => ({ attachmentId })) };
      items.push(item.outcome === "done" ? { ...common, outcome: "done", resultNote: item.note.trim(), ...(!attachmentIds.length && line.evidenceAlternative && { evidenceAlternative: line.evidenceAlternative }) } : { ...common, outcome: "not_done", reason: item.note.trim() });
    }
    if (!items.length) return;
    const payload: CompletionSubmissionInput = { id: completionIdSchema.parse(uuid.v4()), baseQuoteVersionId: data.approvedScope.quoteVersionId,
      expectedCompletionId: data.submission?.id ?? null, items, ...invoice };
    const label = t("mobile.wrapUp.submit");
    const review = [data.job.reference, t("mobile.wrapUp.version", { number: data.approvedScope.version }),
      ...data.approvedScope.lines.map(line => `${line.label.original.text} · ${local.value.items[lineKey(line)]?.outcome === "done"
        ? t("mobile.wrapUp.done") : t("mobile.wrapUp.notDone")}`)];
    const effects = [t("mobile.wrapUp.submitEffect"), t("mobile.photos.completionCount", { count: photoCount })];
    if (invoice.billReference && invoice.billAmountMinor !== undefined) {
      review.push(`${invoice.billReference} · ${format.money(invoice.billAmountMinor, data.approvedScope.currency)}`);
      effects.push(data.actions.canIssueBill ? t("mobile.wrapUp.billAfterSignOff") : t("mobile.wrapUp.billForProvider"));
    }
    confirmAction(router, { title: label, actionLabel: label, actionLabelKey: "mobile.wrapUp.submit", item: review.join("\n"),
      actor: bootstrap?.account.displayName ?? "", role: data.job.providerDisplayName, effects, onReview: () => { void remote.refresh(); },
      onConfirm: async () => {
        const result = await command.run({ params: { j: jobId }, body: { payload } });
        if (result.ok) { setTaken(null); void local.remove().catch(() => {}); return "confirmed"; }
        return "delivery" in result.error && result.error.delivery === "unknown" ? "uncertain" : "invalidated";
      } });
  }
  function takeBackSubmission() {
    const submission = data?.submission;
    if (!jobId || !data || !submission || !canTakeBack(data) || !client || offline || busy) return;
    const label = t("mobile.wrapUp.takeBack");
    confirmAction(router, { title: label, actionLabel: label, actionLabelKey: "mobile.wrapUp.takeBack",
      item: [data.job.reference, data.job.title].filter(Boolean).join(" · "), actor: bootstrap?.account.displayName ?? "", role: data.job.providerDisplayName,
      effects: [t("mobile.wrapUp.takeBackEffect")], onReview: () => { void remote.refresh(); },
      onConfirm: async () => {
        // The revision is read at confirmation, not when the screen opened, so only a change in between is rejected as stale.
        const read = await client.request(getJobRoute, { params: { j: jobId }, query: { view: "whole" } });
        const revision = read.ok ? takeBackRevision(read.data) : null;
        if (revision === null) return "invalidated";
        const result = await takeBack.run({ params: { id: submission.id }, body: { expectedRevision: revision, payload: {} } });
        if (result.ok) { setTaken(result.data); remote.seed(result.data, result.meta.serverTime); return "confirmed"; }
        return "delivery" in result.error && result.error.delivery === "unknown" ? "uncertain" : "invalidated";
      } });
  }
  return <WrapUpView data={data} status={remote.status} draft={local.value} change={local.change} saved={local.saved} saveFailed={local.failed} offline={offline} busy={busy} failed={photoError || command.state === "failed" || command.state === "conflict"} photos={photos} photoCount={photoCount} waitingPhotos={waitingPhotos}
    onAddPhoto={line => {
      if (!jobId || !data?.actions.submit || busy || photoCount >= 8) return;
      const key = lineKey(line); const existing = local.value.items[key]?.photoStage; const stage = existing ?? uuid.v4();
      if (!existing) local.change(patchItem(local.value, key, { photoStage: stage }));
      navigation.attach("completion", jobId, stage);
    }} onRemovePhoto={(line, photo) => {
      if (busy) return;
      const key = lineKey(line);
      void transfer.remove(photo.attachmentId).then(removed => {
        if (!removed) local.change(patchItem(local.value, key, { photoStage: uuid.v4() }));
      }).catch(() => setPhotoError(true));
    }} onRetryPhoto={id => { void transfer.retry(id).catch(() => setPhotoError(true)); }} onOpenDraft={navigation.preview}
    onOpenPhoto={(item, photo) => preview(photo.attachmentId, { caller: "completion", parentScopeId: item.id }, { titleContext: data?.job.reference, ...(photo.caption && { caption: { original: photo.caption.original.text, originalLanguage: photo.caption.original.language } }) })}
    onBack={() => router.back()} onRetry={() => { void remote.refresh(); }} onSubmit={submit} onTakeBack={canTakeBack(data) ? takeBackSubmission : undefined} onJob={() => router.replace(`/f/jobs/${jobId}` as Href)} />;
}
type Props = { data: ForemanCompletion | null; status: string; draft: Draft; change: (d: Draft) => void; saved: boolean; saveFailed: boolean; offline: boolean; busy: boolean; failed: boolean; photos?: PhotosByLine; photoCount?: number; waitingPhotos?: boolean; onAddPhoto?: (line: Line) => void; onRemovePhoto?: (line: Line, photo: MediaTransfer) => void; onRetryPhoto?: (id: string) => void; onOpenDraft?: (id: string) => void; onOpenPhoto?: (item: PublishedItem, photo: PublishedItem["photos"][number]) => void; onBack: () => void; onRetry: () => void; onSubmit: () => void; onTakeBack?: () => void; onJob: () => void };
export function WrapUpView(p: Props) {
  const t = useT(); const format = useFormat(); const { color, radius, space } = useBeaconTheme(); const d = p.data; const editable = !!d?.actions.submit;
  const invoice = d ? invoiceDraft(p.draft, d.approvedScope.totalMinor) : null;
  const valid = invoice !== null && !p.waitingPhotos && (p.photoCount ?? 0) <= 8 && !!d?.approvedScope.lines.length && d.approvedScope.lines.every(line => {
    const key = lineKey(line); const x = p.draft.items[key];
    return !!x && !!x.note.trim() && (x.outcome === "not_done" || (x.outcome === "done" && (!!p.photos?.[key]?.length || !!keptPhotos(d.submission, line.ref, x.kept).photos.length || !!line.evidenceAlternative)));
  });
  const set = (line: Line, patch: Partial<DraftItem>) => p.change(patchItem(p.draft, lineKey(line), patch));
  return <Screen title={t("mobile.wrapUp.title")} subtitle={d ? [d.job.reference, d.job.title].filter(Boolean).join(" · ") : undefined} navigation={{ kind: "back", label: t("mobile.wrapUp.back"), onPress: p.onBack }} dock={d ? <Dock context={editable ? p.waitingPhotos ? t("mobile.photos.wait") : t("mobile.wrapUp.submitEffect") : t("mobile.wrapUp.waiting", { name: d.namedApproverDisplayName })} primary={editable ? { label: t("mobile.wrapUp.submit"), onPress: p.onSubmit, disabled: !valid || p.offline || p.busy || p.status !== "ready", busy: p.busy, live: true } : { label: t("mobile.wrapUp.job"), onPress: p.onJob }} /> : undefined}>
    {(p.status === "loading" || p.status === "idle") && <Copy>{t("mobile.wrapUp.loading")}</Copy>}{(p.status === "error" || p.status === "offline") && <><Copy>{t("mobile.wrapUp.unavailable")}</Copy><Button label={t("mobile.wrapUp.retry")} onPress={p.onRetry} /></>}{p.offline && <Copy>{t("mobile.wrapUp.offline")}</Copy>}{p.saveFailed && <Copy>{t("mobile.wrapUp.saveFailed")}</Copy>}{p.busy && <Copy>{t("mobile.wrapUp.checking")}</Copy>}{p.failed && <Copy>{t("mobile.wrapUp.failed")}</Copy>}
    {d && <>
      {d.work && <View style={{ padding: space.grid[3], borderRadius: radius.card, backgroundColor: color.subtle }}>
        <Copy variant="supporting">{[
          t("mobile.wrapUp.finishedAt", { time: format.lines(d.work.finishedAt, d.job.siteZone)?.site ?? "" }),
          d.work.crewCheckedOutAt ? t("mobile.wrapUp.checkedOutAt", { time: format.lines(d.work.crewCheckedOutAt, d.job.siteZone)?.site ?? "" }) : null,
        ].filter(Boolean).join(" · ")}</Copy>
      </View>}
    {d.submission?.state === "returned" ? <Card><Copy variant="sectionTitle">{t("mobile.wrapUp.returned")}</Copy>{d.correction && <Copy>{d.correction.reason.original.text}</Copy>}</Card>
      : d.submission && <Card><Copy variant="sectionTitle">{t("mobile.wrapUp.submitted")}</Copy><Copy>{d.submission.state === "submitted" && `${t("mobile.wrapUp.waiting", { name: d.namedApproverDisplayName })} · `}{time(format, d.submission.submitted.at, d.job.siteZone)}</Copy>
        {d.submission.state === "submitted" && p.onTakeBack && <Button variant="neutral" label={t("mobile.wrapUp.takeBack")} onPress={p.onTakeBack} disabled={p.offline || p.busy || p.status !== "ready"} />}</Card>}
    <Card>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: space.grid[2] }}>
        <Copy variant="sectionTitle" accessibilityRole="header">{t("mobile.wrapUp.scope")}</Copy>
        <Copy variant="supporting" style={{ color: color.muted }}>{t("mobile.wrapUp.version", { number: d.approvedScope.version })} · {format.money(d.approvedScope.totalMinor, d.approvedScope.currency)}</Copy>
      </View>
      <Copy variant="caption" style={{ color: color.muted }}>{t("mobile.aftercare.original", { language: readingLanguageLabel(t, d.approvedScope.scope.original.language) })}</Copy>
      <Copy>{d.approvedScope.scope.original.text}</Copy>
      {p.saved && editable && <Copy variant="supporting" style={{ color: color.muted }}>{t("mobile.wrapUp.saved")}</Copy>}
    {d.approvedScope.lines.map(line => {
      const key = lineKey(line);
      const item = p.draft.items[key] ?? emptyLine;
      const photos = p.photos?.[key] ?? [];
      const kept = keptPhotos(d.submission, line.ref, item.kept);
      const submitted = d.submission?.items.find(x => JSON.stringify(x.scope) === JSON.stringify(line.ref));
      return <View key={key} style={{ gap: space.grid[3], borderTopWidth: 1, borderTopColor: color.separator, paddingTop: space.grid[3] }}>
        <View><Copy variant="label">{line.label.original.text}</Copy><Copy variant="supporting" style={{ color: color.muted }}>{line.evidenceRule}</Copy></View>
        {editable ? <>
          <SegmentedControl label={t("mobile.wrapUp.outcome")} options={[{ value: "done", label: t("mobile.wrapUp.done") }, { value: "not_done", label: t("mobile.wrapUp.notDone") }]} value={item.outcome} disabled={p.busy} onChange={outcome => set(line, { outcome })} />
          {item.outcome !== "" && <TextField label={item.outcome === "done" ? t("mobile.wrapUp.result") : t("mobile.wrapUp.reason")} multiline value={item.note} disabled={p.busy} onChangeText={note => set(line, { note })} />}
          {item.outcome === "done" && <>
            {kept.item && kept.photos.length > 0 && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.grid[3] }}>{kept.photos.map(photo => <View key={photo.attachmentId} style={{ gap: space.grid[1] }}>
              <PhotoTile label={photo.caption?.original.text ?? t("mobile.case.evidencePhoto")} onOpen={p.onOpenPhoto ? () => p.onOpenPhoto?.(kept.item!, photo) : undefined} />
              <Button variant="quiet" label={t("mobile.media.remove")} accessibilityLabel={t("mobile.photos.removeNamed", { name: photo.caption?.original.text ?? t("mobile.case.evidencePhoto") })} disabled={p.busy}
                onPress={() => set(line, { kept: (item.kept ?? []).filter(id => id !== photo.attachmentId) })} /></View>)}</View>}
            <AttachmentTiles items={photos} offline={p.offline} onOpen={p.onOpenDraft} onRetry={p.busy ? undefined : p.onRetryPhoto} onRemove={p.busy || !p.onRemovePhoto ? undefined : photo => p.onRemovePhoto?.(line, photo)} />
            {!photos.length && !kept.photos.length && <>{line.evidenceAlternative ? <><Copy>{t("mobile.wrapUp.alternative")}</Copy><Copy>{line.evidenceAlternative}</Copy></> : <Copy>{t("mobile.wrapUp.photoRequired")}</Copy>}
              </>}
            {!photos.length && p.onAddPhoto && <Button variant="neutral" label={t("mobile.photos.addPhoto")} onPress={() => p.onAddPhoto?.(line)} disabled={p.busy || (p.photoCount ?? 0) >= 8} />}
          </>}
        </> : submitted && <><Copy>{submitted.outcome === "done" ? t("mobile.wrapUp.done") : t("mobile.wrapUp.notDone")}</Copy><Copy>{submitted.outcome === "done" ? submitted.result.original.text : submitted.reason.original.text}</Copy>
          {submitted.photos.map(photo => photo.availability === "available" ? <PhotoTile key={photo.attachmentId} label={photo.caption?.original.text ?? t("mobile.case.evidencePhoto")} onOpen={p.onOpenPhoto ? () => p.onOpenPhoto?.(submitted, photo) : undefined} /> : <Copy key={photo.attachmentId}>{t("mobile.case.evidenceUnavailable")}</Copy>)}
        </>}
      </View>;
    })}
    {d.approvedScope.exclusions && <Copy variant="supporting" style={{ color: color.muted }}>{t("mobile.wrapUp.excluded")}: {d.approvedScope.exclusions.original.text}</Copy>}
    </Card>
    {editable && !!p.photoCount && <Copy variant="supporting">{t("mobile.photos.completionCount", { count: p.photoCount })}</Copy>}
    {editable ? <Card>
      <TextField label={t("mobile.wrapUp.billReference")} value={p.draft.billReference ?? ""} maxLength={500}
        onChangeText={billReference => p.change({ ...p.draft, billReference })} />
      <TextField label={t("mobile.wrapUp.billAmount")} inputMode="decimal" value={p.draft.billAmount ?? ""}
        onChangeText={billAmount => p.change({ ...p.draft, billAmount })} />
      <Copy>{t("mobile.wrapUp.billApproved", { amount: format.money(d.approvedScope.totalMinor, d.approvedScope.currency) })}</Copy>
      <Copy variant="supporting">{invoice === null ? t("mobile.wrapUp.billMismatch")
        : d.actions.canIssueBill ? t("mobile.wrapUp.billAfterSignOff") : t("mobile.wrapUp.billForProvider")}</Copy>
    </Card> : d.submission?.billReference && d.submission.billAmountMinor !== null && <Card>
      <Copy>{t("mobile.aftercare.reference", { reference: d.submission.billReference })}</Copy>
      <Copy>{format.money(d.submission.billAmountMinor, d.approvedScope.currency)}</Copy>
    </Card>}
    <Card><Copy>{t("mobile.wrapUp.customerSees")}</Copy><Copy>{t("mobile.wrapUp.directBill")}</Copy></Card></>}
  </Screen>;
}
