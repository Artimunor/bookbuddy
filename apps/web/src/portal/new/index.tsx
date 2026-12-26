import { createPlacesClient } from "@plannearby/api-client";
import { attachmentIdSchema, operationIdSchema, type PlaceDetails, type PlaceList, type RequestReceipt, type SubmitRequest } from "@plannearby/api-contract";
import { looksLikeAccessCode, MAX_UNCLAIMED_REQUESTS_PER_REQUESTER } from "@plannearby/domain";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, Outlet, useLocation, useNavigate, useOutletContext } from "react-router";
import { LocaleDropdown } from "../../public/LocaleDropdown";
import { ActionLink, Button, Card, Dialog, Dock, ErrorState, LoadingState, SegmentedControl, Select, TextField } from "../../ui";
import { Frame, usePortal, viewerTime } from "../now/common";
import { takeCheckedOpening } from "../notifications/handoff";
import { languageFlag } from "../reading-languages";
import { clearRequestDraft, draftHasContent, readRequestDraft, requestDraftKey, saveRequestDraft, type RequestDraft } from "../session/draft-storage";
import { usePendingOperation, type PendingOperation } from "../session/pending-operation";
import { languageNotChosen, languageUnsure, sourceLanguage, sourceLanguageOptions } from "./language";
import { requestAgainFrom, type RequestAgain } from "./request-again";
import { PlacePinStep } from "../places/pin";
import { MediaPicker, type SelectedMedia } from "../media";

// `restore` is a saved place waiting for its one fetch; `failed` keeps the text and asks for a place.
type Draft = { text: string; language: string; place: PlaceDetails | null; arrangement: "nobody" | "requester" | "someone_else"; contact: string; note: string; media: SelectedMedia[]; mediaStage: string; restore: { placeId: string; failed: boolean } | null };
type Receipt = RequestReceipt | { jobId: string | null };
type Limit = { retryAt?: number } | null;
type Flow = { draft: Draft; setDraft: React.Dispatch<React.SetStateAction<Draft>>; command: PendingOperation<SubmitRequest>; receipt: Receipt | null; limit: Limit };
const requestLocked = (command: Flow["command"]) => command.state === "sending" || command.state === "checking" || command.replacement !== null;
const emptyDraft = (): Draft => ({ text:"",language:languageNotChosen,place:null,arrangement:"requester",contact:"",note:"",media:[],mediaStage:crypto.randomUUID(),restore:null });
const savedPlaceId = (draft: Draft) => draft.place?.id ?? (draft.restore && !draft.restore.failed ? draft.restore.placeId : null);
const storable = (draft: Draft): RequestDraft => ({ text:draft.text,language:draft.language,placeId:savedPlaceId(draft),arrangement:draft.arrangement,contact:draft.contact,note:draft.note,media:draft.media,mediaStage:draft.mediaStage });
/** Fetches a restored place once, on the first step that needs it; it is never retried. */
function useRestoredPlace(enabled: boolean) {
  const { draft,setDraft } = useOutletContext<Flow>(); const { api } = usePortal();
  const places = useMemo(() => createPlacesClient(api), [api]);
  const restore = draft.restore;
  useEffect(() => { if (draft.place && restore) setDraft(old => old.place && old.restore ? { ...old, restore: null } : old); }, [draft.place, restore, setDraft]);
  const placeId = !draft.place && restore && !restore.failed ? restore.placeId : null;
  useEffect(() => {
    if (!enabled || !placeId) return;
    const controller = new AbortController();
    void places.getPlace(placeId, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      setDraft(old => old.place || old.restore?.placeId !== placeId ? old
        : result.ok && result.data.id === placeId ? { ...old, place: result.data, restore: null }
        : { ...old, restore: { placeId, failed: true }, media: [], mediaStage: crypto.randomUUID() });
    });
    return () => controller.abort();
  }, [enabled, placeId, places, setDraft]);
  return placeId !== null;
}
export function RequestLayout() {
  const { bootstrap, activeContext } = usePortal();
  return <RequestScope key={`${bootstrap?.sessionId}:${activeContext?.contextId}`} />;
}
function RequestScope() {
  const { jobs,bootstrap,activeContext } = usePortal();
  const [storage] = useState(() => requestDraftKey(bootstrap ? `${bootstrap.sessionId}:${activeContext?.contextId ?? ""}` : null));
  const [draft,setDraft] = useState<Draft>(() => {
    const saved = storage && readRequestDraft(storage, Date.now());
    if (!saved) return emptyDraft();
    const { placeId, ...rest } = saved;
    return { ...rest, place: null, restore: placeId ? { placeId, failed: false } : null };
  });
  const [receipt,setReceipt] = useState<Receipt | null>(null);
  const [limit,setLimit] = useState<Limit>(null);
  useEffect(() => { if (storage) saveRequestDraft(storage, storable(draft), Date.now()); }, [storage, draft]);
  const received = useCallback((value: Receipt) => { setReceipt(value); setDraft(emptyDraft()); if (storage) clearRequestDraft(storage); }, [storage]);
  const command = usePendingOperation("submit-request", (body: SubmitRequest) => jobs.submitRequest(body), received, (code, error) => setLimit(code === "RATE_LIMITED" ? { retryAt: error.retryAt } : null), {
    includeResource: true, replay: true, placeId: input => input.payload.placeId,
    onCommitted: status => received({ jobId: status.resource?.kind === "job" ? status.resource.id : null }),
  });
  return <Outlet context={{draft,setDraft,command,receipt,limit} satisfies Flow}/>;
}
export function Describe() {
  const { draft,setDraft,command } = useOutletContext<Flow>(); const { t,locale,preferences } = usePortal(); const navigate = useNavigate(); const location = useLocation();
  const again = useMemo(() => requestAgainFrom(location.state), [location.state]);
  const [replacing,setReplacing] = useState<RequestAgain | null>(null);
  const locked = requestLocked(command);
  const language = sourceLanguage(draft.language, preferences?.readingLocale, locale);
  function start(next: RequestAgain) { setDraft({ ...emptyDraft(), text: next.text, language: next.language ?? languageNotChosen, restore: next.placeId ? { placeId: next.placeId, failed: false } : null }); }
  useEffect(() => {
    if (!again || locked) return;
    if (draftHasContent({ ...draft, placeId: savedPlaceId(draft) })) setReplacing(again); else start(again);
    // History state outlives a reload, so it is consumed here to avoid asking again.
    navigate(location.pathname, { replace: true, state: null });
  }, [again]);
  if (locked) return <Navigate replace to="/portal/new/review" />;
  return <Frame title={t("web.portal.ps.describe")}>
    <header className="space-y-1"><p className="text-supporting text-muted">{t("web.portal.ps.requestProgress", { step: 1 })}</p><h1 className="text-page-title">{t("web.portal.ps.describe")}</h1></header>
    <Card><div className="space-y-3">
      <label className="bb-field"><span className="text-label">{t("web.portal.ps.description")}</span><textarea className="bb-input" dir="auto" rows={7} maxLength={16000} value={draft.text} onChange={e=>setDraft({...draft,text:e.target.value})}/></label>
      <LocaleDropdown field label={t("web.portal.ps.sourceLanguage")} value={language ?? languageUnsure}
        options={[{ value: languageUnsure, name: t("web.portal.ps.languageUnsure") },
          ...sourceLanguageOptions(locale,language).map(({ tag, label }) => ({ value: tag, name: label, flag: languageFlag(tag) }))]}
        // Picking the language already shown leaves the draft following its default.
        onSelect={next=>{ if (next !== (language ?? languageUnsure)) setDraft({...draft,language:next}); }} />
      <p className="text-supporting text-muted">{t("web.portal.ps.anyLanguage")}</p>
      <p className="text-supporting text-muted">{t("web.portal.ps.translationNotice")}</p>
    </div></Card>
    <Dock context={t("web.portal.ps.draftKept")} primary={{ label: t("web.portal.auth.continue"), disabled: !draft.text.trim(), onClick: () => navigate("/portal/new/place") }} />
    <Dialog open={replacing !== null} onOpenChange={open=>{ if(!open) setReplacing(null); }} title={t("web.portal.ps.replaceDraftTitle")} description={t("web.portal.ps.replaceDraftDetail")} closeLabel={t("web.portal.work.close")}>
      <Button onClick={()=>{ if(replacing) start(replacing); setReplacing(null); }}>{t("web.portal.ps.replaceDraftConfirm")}</Button>
      <Button variant="secondary" onClick={()=>setReplacing(null)}>{t("web.portal.ps.replaceDraftKeep")}</Button>
    </Dialog>
  </Frame>;
}
export function RequestPlace() {
  const { draft,setDraft,command } = useOutletContext<Flow>(); const { t,api: portalApi,bootstrap,activeContext } = usePortal(); const navigate = useNavigate(); const location = useLocation();
  const api = useMemo(() => createPlacesClient(portalApi), [portalApi]);
  const [list,setList] = useState<PlaceList | null>(null); const [failed,setFailed] = useState(false); const [actionFailed,setActionFailed] = useState(false); const [generation,setGeneration] = useState(0); const [loading,setLoading] = useState(false); const [loadingMore,setLoadingMore] = useState(false); const [mediaBusy,setMediaBusy] = useState(false); const [locating,setLocating] = useState(false);
  const hasPending = requestLocked(command);
  const restoring = useRestoredPlace(!hasPending);
  useEffect(()=>{ if (hasPending) return; const c = new AbortController(); setFailed(false); void api.listPlaces(undefined,{signal:c.signal}).then(r=>{if(!c.signal.aborted) r.ok ? setList(r.data) : setFailed(true);}); return ()=>c.abort(); },[api, hasPending, generation]);
  // A place saved from this step comes back here without a location, so its pin step opens at once.
  useEffect(()=>{ const opening = takeCheckedOpening(location.state,bootstrap?.sessionId,activeContext?.contextId ?? null); if(opening?.kind === "place") { setDraft(old=>({...old,place:opening.place,note:"",...(old.place?.id !== opening.place.id ? {media:[], mediaStage:crypto.randomUUID()} : {})})); setLocating(opening.place.state === "pending_location"); } },[location.state,setDraft,bootstrap?.sessionId,activeContext?.contextId]);
  async function select(id: string) { setLocating(false); setActionFailed(false); if(!id) { setDraft(old => ({...old,place:null,media:[],mediaStage:crypto.randomUUID()})); return; } setLoading(true); const r = await api.getPlace(id); setLoading(false); if(r.ok) setDraft(old => ({...old,place:r.data,note:"",...(old.place?.id !== r.data.id ? {media:[],mediaStage:crypto.randomUUID()} : {})})); else setActionFailed(true); }
  function located(place: PlaceDetails) {
    setLocating(false);
    setDraft(old => old.place?.id === place.id ? {...old,place} : old);
    setList(old => old && {...old,places:old.places.map(p => p.id === place.id ? {...p,state:place.state} : p)});
  }
  async function more() { if (!list?.cursor || loadingMore) return; setLoadingMore(true); setActionFailed(false); try { const r = await api.listPlaces({cursor:list.cursor}); if (r.ok) setList(previous => previous ? {...r.data,places:[...previous.places,...r.data.places]} : r.data); else setActionFailed(true); } finally { setLoadingMore(false); } }
  const blocked = looksLikeAccessCode(draft.note);
  const blockReason = !draft.text.trim() ? t("web.portal.ps.blockDescription")
    : restoring ? t("web.portal.ps.blockBusy")
    : !draft.place ? t("web.portal.ps.blockNoPlace")
    : draft.place.state === "pending_location" ? t("web.portal.ps.blockPlaceLocation")
    : draft.place.state !== "active" ? t("web.portal.ps.blockPlaceState")
    : blocked ? t("web.portal.ps.noCodesError")
    : draft.arrangement === "nobody" && !draft.note.trim() ? t("web.portal.ps.blockNobodyNote")
    : draft.arrangement === "someone_else" && !draft.contact.trim() ? t("web.portal.ps.blockContact")
    : loading || mediaBusy ? t("web.portal.ps.blockBusy")
    : undefined;
  if (hasPending) return <Navigate replace to="/portal/new/review" />;
  return <Frame title={t("web.portal.ps.placeAccess")}>
    <header className="space-y-1"><p className="text-supporting text-muted">{t("web.portal.ps.requestProgress", { step: 2 })}</p><h1 className="text-page-title">{t("web.portal.ps.placeAccess")}</h1></header>
    {failed && !list && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration((n) => n + 1)} />}{(actionFailed || draft.restore?.failed) && <p role="alert">{t("web.portal.work.failed")}</p>}{((!list && !failed) || restoring) && <LoadingState label={t("web.portal.work.loading")} />}
    <Card><div className="space-y-3">
      {list && <><Select label={t("web.portal.ps.choosePlace")} hint={t("web.portal.ps.choosePlaceHint")} disabled={loading || mediaBusy || restoring} value={draft.place?.id ?? ""} onChange={e=>void select(e.target.value)}>
        <option value="">{t("web.portal.ps.noPlaceSelected")}</option>{list.places.map(p=><option key={p.id} value={p.id}>{p.state === "pending_location" ? t("web.portal.ps.placeNeedsLocation", { alias: p.alias }) : p.alias}</option>)}
      </Select>{list.hasMore && <Button variant="secondary" disabled={loadingMore} onClick={()=>void more()}>{t("web.portal.work.more")}</Button>}</>}
      {draft.place?.address && <p className="text-supporting text-muted" dir="auto">{draft.place.address}</p>}
      {draft.place?.state === "pending_location" && !locating && (draft.place.actions.setPin
        ? <Button variant="secondary" disabled={loading} onClick={()=>setLocating(true)}>{t("web.portal.map.setPin")}</Button>
        : <p className="text-supporting text-muted">{t("web.portal.ps.ownerSetsLocation")}</p>)}
      <ActionLink variant="text" to="/portal/new/place/new">{t("web.portal.ps.addPlace")}</ActionLink>
    </div></Card>
    {draft.place?.state === "pending_location" && draft.place.actions.setPin && locating && <PlacePinStep key={draft.place.id} place={draft.place} onPlace={located} />}
    <Card><div className="space-y-4">
      <TextField label={t("web.portal.ps.safeNote")} hint={t("web.portal.ps.noCodes")} value={draft.note} maxLength={500} onChange={e=>setDraft({...draft,note:e.target.value})} error={blocked ? t("web.portal.ps.noCodesError") : undefined}/>
      <SegmentedControl label={t("web.portal.ps.onSite")} value={draft.arrangement} options={[
        {value:"nobody",label:t("web.portal.ps.nobody")}, {value:"requester",label:t("web.portal.ps.me")}, {value:"someone_else",label:t("web.portal.ps.someoneElse")},
      ]} onValueChange={arrangement=>setDraft({...draft,arrangement})} />
      {draft.arrangement === "someone_else" && <TextField label={t("web.portal.ps.contactName")} value={draft.contact} maxLength={100} onChange={e=>setDraft({...draft,contact:e.target.value})}/>}
    </div></Card>
    {draft.place?.state === "active" && <MediaPicker key={draft.mediaStage} caller="request" parentScopeId={draft.place.id} stageId={draft.mediaStage} value={draft.media} onChange={media=>setDraft(old=>({...old,media}))} onBusyChange={setMediaBusy}/>}
    <Dock context={blockReason} primary={{ label:t("web.portal.ps.review"), disabled:!!blockReason, onClick:()=>navigate("/portal/new/review") }} />
  </Frame>;
}
export function ReviewRequest() {
  const { draft,setDraft,command,receipt,limit } = useOutletContext<Flow>(); const { t,locale,preferences,api } = usePortal();
  const navigate = useNavigate();
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useRef<AbortController | null>(null);
  useEffect(() => () => refresh.current?.abort(), []);
  const restoring = useRestoredPlace(true);
  const busy = command.state === "sending" || refreshing || restoring;
  const checking = command.pending !== null && !command.canResend;
  const reviewPlace = command.pending?.reviewPlace ? command.pending : null;
  const needsPlaceRefresh = !!reviewPlace && (draft.place?.id !== reviewPlace.placeId || draft.place?.revision === reviewPlace.expectedRevision);
  const locked = requestLocked(command);
  const arrangement = draft.arrangement;
  const ready = !needsPlaceRefresh && draft.place?.state === "active" && !!draft.text.trim() && !looksLikeAccessCode(draft.note) &&
    (draft.arrangement !== "nobody" || !!draft.note.trim()) && (draft.arrangement !== "someone_else" || !!draft.contact.trim());
  async function refreshPlace() {
    if (!reviewPlace?.placeId || refresh.current) return;
    const controller = new AbortController();
    refresh.current = controller;
    setRefreshing(true);
    setRefreshFailed(false);
    const result = await createPlacesClient(api).getPlace(reviewPlace.placeId, { signal: controller.signal });
    if (controller.signal.aborted) return;
    refresh.current = null;
    setRefreshing(false);
    if (!result.ok || result.data.id !== reviewPlace.placeId || result.data.revision === reviewPlace.expectedRevision) {
      setRefreshFailed(true);
      return;
    }
    setDraft(old => ({
      ...old, place: result.data,
      ...(old.place && old.place.id !== result.data.id ? { note: "", media: [], mediaStage: crypto.randomUUID() } : {}),
    }));
  }
  const language = sourceLanguage(draft.language, preferences?.readingLocale, locale);
  function send() {
    if (!ready || !draft.place || locked || refresh.current) return;
    const input: SubmitRequest = { operationId:operationIdSchema.parse(command.pending?.operationId ?? crypto.randomUUID()), expectedRevision:draft.place.revision, payload:{placeId:draft.place.id,originalText:draft.text,...(language ? {originalLanguage:language} : {}),arrivalArrangement:draft.arrangement,...(draft.media.length ? {attachmentIds:draft.media.map(item=>attachmentIdSchema.parse(item.id))} : {}),...(draft.arrangement === "someone_else" ? {arrivalContactName:draft.contact.trim()} : {}),...(draft.note.trim() ? {safeNote:draft.note.trim()} : {})} };
    if (command.canResend) command.resend(input);
    else command.start(input);
  }
  function startNew() {
    if (locked || refresh.current || !command.discardStale()) return;
    setDraft(old => ({ ...old, place: null, restore: null, arrangement: "requester", contact: "", note: "", media: [], mediaStage: crypto.randomUUID() }));
    navigate(draft.text.trim() ? "/portal/new/place" : "/portal/new/describe", { replace: true });
  }
  const viewerZone = preferences?.twoClock ? preferences.displayZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
  const detail = receipt && "submittedAt" in receipt ? receipt : null;
  // A saved place that no longer loads leaves the text intact and asks for a place again.
  if (!receipt && !locked && !draft.place && draft.restore?.failed) return <Navigate replace to="/portal/new/place" />;
  return <Frame title={receipt ? t("web.portal.ps.requestSent") : t("web.portal.ps.review")}>{receipt ? <>
    <h1 className="text-page-title">{t("web.portal.ps.requestSent")}</h1>
    <Card><p>{t("web.portal.ps.notBooking")}</p>{detail && <p className="text-supporting text-muted">{[detail.reference, viewerTime(t, locale, detail.submittedAt, viewerZone)].join(" · ")}</p>}</Card>
    {receipt.jobId && <Dock primary={{ to:`/portal/jobs/${encodeURIComponent(receipt.jobId)}`, label: t("web.portal.ps.openJob") }} />}
  </> : <>
    <header className="space-y-1"><p className="text-supporting text-muted">{t("web.portal.ps.requestProgress", { step: 3 })}</p><h1 className="text-page-title">{t("web.portal.ps.review")}</h1><p className="text-supporting text-muted">{t("web.portal.ps.notBooking")}</p></header>
    {reviewPlace && !busy ? <p role="status">{t("web.portal.ps.requestPlaceChanged")}</p>
      : command.canResend && !busy && <p role="status">{t("web.portal.ps.requestPending")}</p>}
    {(!checking || draft.text) && <Card title={t("web.portal.ps.description")} footer={!locked && <ActionLink variant="text" to="/portal/new/describe">{t("web.portal.ps.edit")}</ActionLink>}><p dir="auto">{draft.text}</p></Card>}
    {(!checking || draft.place) && <Card title={t("web.portal.ps.placeAccess")} footer={!locked && <ActionLink variant="text" to="/portal/new/place">{t("web.portal.ps.edit")}</ActionLink>}>
      {draft.place && <p className="text-label" dir="auto">{[draft.place.alias,draft.place.address].filter(Boolean).join(" · ")}</p>}
      {draft.note && <p dir="auto">{draft.note}</p>}
      <p className="text-supporting text-muted">{arrangement === "nobody" ? t("web.portal.ps.nobody") : arrangement === "requester" ? t("web.portal.ps.me") : [t("web.portal.ps.someoneElse"),draft.contact].filter(Boolean).join(" · ")}</p>
    </Card>}
    {command.state === "failed" && limit ? <p role="alert">{limit.retryAt === undefined
      ? t("web.portal.ps.requestLimit", { count: MAX_UNCLAIMED_REQUESTS_PER_REQUESTER })
      : t("web.portal.ps.requestDailyLimit", { time: viewerTime(t, locale, limit.retryAt, viewerZone) })}</p>
      : (command.state === "failed" || draft.restore?.failed || (needsPlaceRefresh && refreshFailed)) && <p role="alert">{t("web.portal.work.failed")}</p>}
    {checking && <p role="status">{t("web.portal.ps.requestChecking")}</p>}
    <Dock context={t("web.portal.ps.noPayment")} primary={{
      label: checking ? t("web.portal.work.checkAgain") : needsPlaceRefresh ? t("web.portal.ps.requestReviewPlace") : command.canResend ? t("web.portal.ps.requestSendAgain") : t("web.portal.ps.sendRequest"),
      pending:busy, disabled:busy || (!checking && !needsPlaceRefresh && !ready),
      onClick:checking ? command.check : needsPlaceRefresh ? () => void refreshPlace() : send,
    }} secondary={busy ? undefined : reviewPlace ? { label:t("web.portal.ps.requestStartNew"), onClick:startNew }
      : command.canResend ? { label:t("web.portal.work.checkAgain"), onClick:command.check } : undefined} />
    <Dialog open={command.replacement !== null} onOpenChange={open=>{if(!open) command.replacement?.dismiss();}} title={t("web.portal.ps.requestSendChanged")} description={t("web.portal.ps.requestSendChangedDetail")} closeLabel={t("web.portal.work.close")}>
      <Button onClick={command.replacement?.confirm}>{t("web.portal.ps.confirm")}</Button>
    </Dialog>
  </>}</Frame>;
}
