import { createPlacesClient } from "@plannearby/api-client";
import { attachmentIdSchema, operationIdSchema, type PlaceDetails, type PlaceList, type RequestReceipt, type SubmitRequest } from "@plannearby/api-contract";
import { looksLikeAccessCode, MAX_UNCLAIMED_REQUESTS_PER_REQUESTER } from "@plannearby/domain";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate, useOutletContext } from "react-router";
import { ActionLink, Button, Card, ChoiceGroup, Dialog, EmptyState, ErrorState, Glyph, LoadingState, Picker, SegmentedControl, StatusBanner, TextField } from "../../ui";
import { Frame, usePortal, useTimes } from "../now/common";
import { takeCheckedOpening } from "../notifications/handoff";
import { languageFlag } from "../reading-languages";
import { clearRequestDraft, draftHasContent, readRequestDraft, requestDraftKey, saveRequestDraft, type RequestDraft } from "../session/draft-storage";
import { usePendingOperation, type PendingOperation } from "../session/pending-operation";
import { languageNotChosen, languageUnsure, sourceLanguage, sourceLanguageOptions } from "./language";
import { requestAgainFrom, type RequestAgain } from "./request-again";
import { RequestSteps } from "./steps";
import { PlacePinStep } from "../places/pin";
import { MediaPicker, type SelectedMedia } from "../media";
import "./styles.css";

// Up to this many places are offered on the page itself instead of behind a picker.
const placesInView = 5;

// `restore` is a saved place waiting for its one fetch; `failed` keeps the text and asks for a place.
type Draft = { text: string; language: string; place: PlaceDetails | null; arrangement: "nobody" | "requester" | "someone_else"; contact: string; note: string; media: SelectedMedia[]; mediaStage: string; restore: { placeId: string; failed: boolean } | null };
type Receipt = RequestReceipt | { jobId: string | null };
type Limit = { retryAt?: number } | null;
type Flow = { draft: Draft; setDraft: React.Dispatch<React.SetStateAction<Draft>>; command: PendingOperation<SubmitRequest>; receipt: Receipt | null; limit: Limit };
const requestLocked = (command: Flow["command"]) => command.state === "sending" || command.state === "checking" || command.replacement !== null;
const emptyDraft = (): Draft => ({ text:"",language:languageNotChosen,place:null,arrangement:"requester",contact:"",note:"",media:[],mediaStage:crypto.randomUUID(),restore:null });
const savedPlaceId = (draft: Draft) => draft.place?.id ?? (draft.restore && !draft.restore.failed ? draft.restore.placeId : null);
const storable = (draft: Draft): RequestDraft => ({ text:draft.text,language:draft.language,placeId:savedPlaceId(draft),arrangement:draft.arrangement,contact:draft.contact,note:draft.note,media:draft.media,mediaStage:draft.mediaStage });
function arrivalLabel(t: ReturnType<typeof usePortal>["t"], { arrangement, contact }: Pick<Draft, "arrangement" | "contact">, me: string | null | undefined) {
  switch (arrangement) {
    case "nobody": return t("web.portal.ps.nobody");
    case "requester": return [t("web.portal.ps.me"), me].filter(Boolean).join(" · ");
    case "someone_else": return contact.trim() || t("web.portal.ps.someoneElse");
  }
}
function Missing({ children }: { children: ReactNode }) {
  return <p role="alert" className="text-supporting text-critical-ink">{children}</p>;
}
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
  const [asked,setAsked] = useState(false);
  const textId = useId();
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
  const missing = asked && !draft.text.trim();
  function next() {
    if (draft.text.trim()) { navigate("/portal/new/place"); return; }
    setAsked(true);
    document.getElementById(textId)?.focus();
  }
  return <Frame title={t("web.portal.ps.description")} context={t("web.portal.ps.requestProgress", { step: 1 })} back={{ to: "/portal/now", label: t("web.portal.work.now") }}
    asideFirst aside={<RequestSteps current="describe" />}
    actions={{ note: t("web.portal.ps.draftKept"), primary: { label: t("web.portal.auth.continue"), onClick: next } }}>
    <Card><div className="space-y-6">
      <div className="bb-field">
        <textarea id={textId} className="bb-input" dir="auto" rows={8} maxLength={16000} aria-label={t("web.portal.ps.description")} aria-invalid={missing || undefined}
          aria-describedby={`${textId}-notice`} value={draft.text} onChange={e=>setDraft({...draft,text:e.target.value})}/>
        {missing && <Missing>{t("web.portal.ps.blockDescription")}</Missing>}
        <p id={`${textId}-notice`} className="text-supporting text-muted">{t("web.portal.ps.translationNotice")}</p>
      </div>
      <Picker grid label={t("web.portal.ps.sourceLanguage")} hint={t("web.portal.ps.anyLanguage")} value={language ?? languageUnsure}
        options={[{ value: languageUnsure, name: t("web.portal.ps.languageUnsure") },
          ...sourceLanguageOptions(locale,language).map(({ tag, label }) => ({ value: tag, name: label, flag: languageFlag(tag) }))]}
        onSelect={next=>setDraft({...draft,language:next})} />
    </div></Card>
    <Dialog open={replacing !== null} onOpenChange={open=>{ if(!open) setReplacing(null); }} title={t("web.portal.ps.replaceDraftTitle")} description={t("web.portal.ps.replaceDraftDetail")} closeLabel={t("web.portal.work.close")}>
      <Button onClick={()=>{ if(replacing) start(replacing); setReplacing(null); }}>{t("web.portal.ps.replaceDraftConfirm")}</Button>
      <Button variant="secondary" onClick={()=>setReplacing(null)}>{t("web.portal.ps.replaceDraftKeep")}</Button>
    </Dialog>
  </Frame>;
}
export function RequestPlace() {
  const { draft,setDraft,command } = useOutletContext<Flow>(); const { t,api: portalApi,bootstrap,activeContext } = usePortal(); const navigate = useNavigate(); const page = useRef<HTMLDivElement>(null); const location = useLocation();
  const api = useMemo(() => createPlacesClient(portalApi), [portalApi]);
  const [list,setList] = useState<PlaceList | null>(null); const [failed,setFailed] = useState(false); const [actionFailed,setActionFailed] = useState(false); const [generation,setGeneration] = useState(0); const [loading,setLoading] = useState<string | null>(null); const [asked,setAsked] = useState(false); const [loadingMore,setLoadingMore] = useState(false); const [mediaBusy,setMediaBusy] = useState(false); const [locating,setLocating] = useState(false);
  const hasPending = requestLocked(command);
  const restoring = useRestoredPlace(!hasPending);
  useEffect(()=>{ if (hasPending) return; const c = new AbortController(); setFailed(false); void api.listPlaces(undefined,{signal:c.signal}).then(r=>{if(!c.signal.aborted) r.ok ? setList(r.data) : setFailed(true);}); return ()=>c.abort(); },[api, hasPending, generation]);
  // A place saved from this step comes back here without a location, so its pin step opens at once.
  useEffect(()=>{ const opening = takeCheckedOpening(location.state,bootstrap?.sessionId,activeContext?.contextId ?? null); if(opening?.kind === "place") { setDraft(old=>({...old,place:opening.place,note:"",...(old.place?.id !== opening.place.id ? {media:[], mediaStage:crypto.randomUUID()} : {})})); setLocating(opening.place.state === "pending_location"); } },[location.state,setDraft,bootstrap?.sessionId,activeContext?.contextId]);
  async function select(id: string) { if (loading || mediaBusy || restoring) return; setLocating(false); setActionFailed(false); setLoading(id); const r = await api.getPlace(id); setLoading(null); if(r.ok) setDraft(old => ({...old,place:r.data,note:"",...(old.place?.id !== r.data.id ? {media:[],mediaStage:crypto.randomUUID()} : {})})); else setActionFailed(true); }
  function located(place: PlaceDetails) {
    setLocating(false);
    setDraft(old => old.place?.id === place.id ? {...old,place} : old);
    setList(old => old && {...old,places:old.places.map(p => p.id === place.id ? {...p,state:place.state} : p)});
  }
  async function more() { if (!list?.cursor || loadingMore) return; setLoadingMore(true); setActionFailed(false); try { const r = await api.listPlaces({cursor:list.cursor}); if (r.ok) setList(previous => previous ? {...r.data,places:[...previous.places,...r.data.places]} : r.data); else setActionFailed(true); } finally { setLoadingMore(false); } }
  const blocked = looksLikeAccessCode(draft.note);
  // The chosen place may sit on a page of the list that is not loaded.
  const chosen = draft.place;
  const places = !list ? [] : chosen && !list.places.some(p => p.id === chosen.id) ? [chosen, ...list.places] : list.places;
  const active = chosen?.state === "active";
  // The first thing still missing, and the question it belongs to.
  const block = !chosen ? { at: "place", reason: t("web.portal.ps.blockNoPlace") }
    : chosen.state === "pending_location" ? { at: "place", reason: chosen.actions.setPin ? t("web.portal.ps.blockPlaceLocation") : t("web.portal.ps.ownerSetsLocation") }
    : !active ? { at: "place", reason: t("web.portal.ps.blockPlaceState") }
    : draft.arrangement === "someone_else" && !draft.contact.trim() ? { at: "contact", reason: t("web.portal.ps.blockContact") }
    : blocked ? { at: "note", reason: t("web.portal.ps.noCodesError") }
    : draft.arrangement === "nobody" && !draft.note.trim() ? { at: "note", reason: t("web.portal.ps.blockNobodyNote") }
    : mediaBusy ? { at: "media", reason: t("web.portal.ps.blockBusy") }
    : null;
  const reasonAt = (at: string) => asked && !loading && block?.at === at ? block.reason : undefined;
  function next() {
    if (!block) { navigate("/portal/new/review"); return; }
    setAsked(true);
    page.current?.querySelector<HTMLElement>(`[data-ask="${block.at}"] :is(input:not([hidden]), button, a)`)?.focus();
  }
  if (hasPending) return <Navigate replace to="/portal/new/review" />;
  if (!draft.text.trim()) return <Navigate replace to="/portal/new/describe" />;
  const choices = { label: t("web.portal.ps.choosePlace"), disabled: mediaBusy, value: loading ?? chosen?.id ?? "" };
  return <Frame title={t("web.portal.ps.placeAccess")} context={t("web.portal.ps.requestProgress", { step: 2 })} back={{ to: "/portal/new/describe", label: t("web.portal.ps.describe") }}
    asideFirst aside={<RequestSteps current="place" answers={{ describe: draft.text }} />}
    actions={{ primary: list && !places.length ? { label: t("web.portal.ps.addPlace"), to: "/portal/new/place/new" }
      : { label: t("web.portal.ps.review"), pending: !!loading || restoring, onClick: next } }}>
    <div ref={page} className="request-questions">
      {failed && !list && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration((n) => n + 1)} />}
      {(actionFailed || draft.restore?.failed) && <StatusBanner tone="critical" announce="assertive" title={t("web.portal.work.failed")} />}
      {((!list && !failed) || restoring) && <LoadingState shape="list" label={t("web.portal.work.loading")} />}
      {list && !restoring && <div data-ask="place" className="request-place">
        {!places.length ? <EmptyState glyph="home" title={t("web.portal.ps.noPlaces")} detail={t("web.portal.ps.noPlacesDetail")} /> : <>
          {places.length <= placesInView && !list.hasMore
            ? <ChoiceGroup {...choices} value={choices.value || null} onValueChange={id => void select(id)}
              options={places.map(p => ({ value: p.id, label: p.alias, detail: p.state === "pending_location" ? t("web.portal.ps.needsLocation") : p.id === chosen?.id ? chosen.address : undefined }))} />
            : <Picker {...choices} placeholder={t("web.portal.ps.choosePlace")} hint={chosen?.address ?? t("web.portal.ps.choosePlaceHint")} onSelect={id => void select(id)}
              options={places.map(p => ({ value: p.id, name: p.state === "pending_location" ? t("web.portal.ps.placeNeedsLocation", { alias: p.alias }) : p.alias }))} />}
          {reasonAt("place") ? <Missing>{reasonAt("place")}</Missing>
            : chosen && !active && (chosen.state !== "pending_location" || !chosen.actions.setPin) && <p className="text-supporting text-muted">{block?.reason}</p>}
          <div className="request-place-more">
            {list.hasMore && <Button variant="secondary" pending={loadingMore} onClick={()=>void more()}>{t("web.portal.work.more")}</Button>}
            {chosen?.state === "pending_location" && chosen.actions.setPin && !locating && <Button variant="secondary" disabled={!!loading} onClick={()=>setLocating(true)}>{t("web.portal.map.setPin")}</Button>}
            <ActionLink variant="text" to="/portal/new/place/new">{t("web.portal.ps.addPlace")}</ActionLink>
          </div>
        </>}
      </div>}
      {chosen?.state === "pending_location" && chosen.actions.setPin && locating && <PlacePinStep key={chosen.id} place={chosen} onPlace={located} />}
      {active && <Card><div className="space-y-6">
        <SegmentedControl label={t("web.portal.ps.onSite")} value={draft.arrangement} options={[
          {value:"requester",label:t("web.portal.ps.me")}, {value:"someone_else",label:t("web.portal.ps.someoneElse")}, {value:"nobody",label:t("web.portal.ps.nobody")},
        ]} onValueChange={arrangement=>setDraft({...draft,arrangement})} />
        {draft.arrangement === "someone_else" && <div data-ask="contact"><TextField label={t("web.portal.ps.contactName")} value={draft.contact} maxLength={100} onChange={e=>setDraft({...draft,contact:e.target.value})} error={reasonAt("contact")}/></div>}
        <div data-ask="note"><TextField label={t("web.portal.ps.safeNote")} hint={t("web.portal.ps.noCodes")} value={draft.note} maxLength={500} onChange={e=>setDraft({...draft,note:e.target.value})} error={blocked ? t("web.portal.ps.noCodesError") : reasonAt("note")}/></div>
        <div data-ask="media">
          <MediaPicker key={draft.mediaStage} caller="request" parentScopeId={chosen.id} stageId={draft.mediaStage} value={draft.media} onChange={media=>setDraft(old=>({...old,media}))} onBusyChange={setMediaBusy}/>
          {reasonAt("media") && <Missing>{reasonAt("media")}</Missing>}
        </div>
      </div></Card>}
    </div>
  </Frame>;
}
function ReviewPart({ title, to, children }: { title: string; to: string | false; children: ReactNode }) {
  const { t } = usePortal(); const id = useId();
  return <section aria-labelledby={id} className="request-part">
    <h2 id={id} className="text-supporting text-muted">{title}</h2>
    {to && <Link to={to} aria-describedby={id} className="request-part-edit">{t("web.portal.ps.edit")}</Link>}
    <div className="request-part-answer">{children}</div>
  </section>;
}
function RequestSent({ receipt }: { receipt: Receipt }) {
  const { t } = usePortal(); const times = useTimes();
  const heading = useRef<HTMLHeadingElement>(null);
  // The address stays the same, so nothing else tells a screen reader, or a phone scrolled to the button, that the page changed.
  useEffect(() => { window.scrollTo(0, 0); heading.current?.focus({ preventScroll: true }); }, []);
  const detail = "submittedAt" in receipt ? receipt : null;
  const next = [
    { title: t("web.portal.work.waitingForProvider"), text: t("web.portal.work.waitingForProviderDetail") },
    { title: t("web.portal.help.guide.customer.quoteTitle"), text: t("web.portal.help.guide.customer.quote") },
    { title: t("web.portal.help.guide.customer.timeTitle"), text: t("web.portal.help.guide.customer.time") },
  ];
  return <Frame title={t("web.portal.ps.requestSent")} header={<header className="request-sent">
      <span className="request-sent-mark"><Glyph name="check" /></span>
      <div>
        <h1 ref={heading} tabIndex={-1}>{t("web.portal.ps.requestSent")}</h1>
        <p>{t("web.portal.ps.notBooking")}</p>
      </div>
      {receipt.jobId && <ActionLink to={`/portal/jobs/${encodeURIComponent(receipt.jobId)}`}>{t("web.portal.ps.openJob")}</ActionLink>}
    </header>}>
    <section aria-labelledby="request-next" className="request-next">
      <h2 id="request-next" className="text-page-title">{t("web.portal.ps.nextTitle")}</h2>
      <ol className="request-steps" data-explained>
        {next.map((step, index) => <li key={step.title} data-state={index ? "next" : "current"}>
          <span className="request-step-mark" aria-hidden="true">{index + 1}</span>
          <div className="request-step-copy"><h3 className="text-label">{step.title}</h3><p>{step.text}</p></div>
        </li>)}
      </ol>
    </section>
    {detail && <p className="request-reference">{times.text(detail.submittedAt, null)}<br /><bdi>{t("web.portal.closeout.reference", { reference: detail.reference })}</bdi></p>}
  </Frame>;
}
export function ReviewRequest() {
  const { draft,setDraft,command,receipt,limit } = useOutletContext<Flow>(); const { t,locale,preferences,api,account } = usePortal();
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
  const times = useTimes();
  if (receipt) return <RequestSent receipt={receipt} />;
  // Nothing to review yet: the page was opened directly, or a saved place no longer loads. The answers so far stay.
  if (!locked && !command.pending && !draft.text.trim()) return <Navigate replace to="/portal/new/describe" />;
  if (!locked && !draft.place && (draft.restore?.failed || (!command.pending && !draft.restore))
    || !locked && !command.pending && draft.place && !ready) return <Navigate replace to="/portal/new/place" />;
  const editPlace = !locked && "/portal/new/place";
  let photos = 0;
  const media = draft.media.map(item => item.kind === "photo" ? `${t("web.portal.media.photo")} ${++photos}` : t("web.portal.media.voice"));
  return <Frame title={t("web.portal.ps.review")} context={t("web.portal.ps.requestProgress", { step: 3 })}
    back={locked ? undefined : { to: "/portal/new/place", label: t("web.portal.ps.placeAccess") }}
    asideFirst aside={<RequestSteps current="review" locked={locked} />}
    actions={{ note: `${t("web.portal.ps.notBooking")} ${t("web.portal.ps.noPayment")}`, primary: {
      label: checking ? t("web.portal.work.checkAgain") : needsPlaceRefresh ? t("web.portal.ps.requestReviewPlace") : command.canResend ? t("web.portal.ps.requestSendAgain") : t("web.portal.ps.sendRequest"),
      pending: busy, disabled: busy || (!checking && !needsPlaceRefresh && !ready),
      onClick: checking ? command.check : needsPlaceRefresh ? () => void refreshPlace() : send,
    }, secondary: busy ? undefined : reviewPlace ? { label: t("web.portal.ps.requestStartNew"), onClick: startNew }
      : command.canResend ? { label: t("web.portal.work.checkAgain"), onClick: command.check } : undefined }}>
    {reviewPlace && !busy ? <StatusBanner tone="attention" announce="polite" title={t("web.portal.ps.requestPlaceChanged")} />
      : command.canResend && !busy && <StatusBanner tone="attention" announce="polite" title={t("web.portal.ps.requestPending")} />}
    {checking && <StatusBanner announce="polite" title={t("web.portal.ps.requestChecking")} />}
    {restoring && <LoadingState label={t("web.portal.work.loading")} />}
    {(!checking || draft.text) && !restoring && <Card>
      <ReviewPart title={t("web.portal.ps.description")} to={!locked && "/portal/new/describe"}>
        <p className="request-words" dir="auto" lang={language ?? undefined}>{draft.text}</p>
      </ReviewPart>
      {draft.place && <ReviewPart title={t("web.portal.ps.placeDetails")} to={editPlace}>
        <p className="text-label" dir="auto">{draft.place.alias}</p>
        {draft.place.address && <p dir="auto">{draft.place.address}</p>}
      </ReviewPart>}
      <ReviewPart title={t("web.portal.ps.onSite")} to={editPlace}><p dir="auto">{arrivalLabel(t, draft, account?.displayName)}</p></ReviewPart>
      {draft.note.trim() && <ReviewPart title={t("web.portal.ps.safeNote")} to={editPlace}><p dir="auto">{draft.note}</p></ReviewPart>}
      {media.length > 0 && <ReviewPart title={t("web.portal.media.title")} to={editPlace}><p>{media.join(" · ")}</p></ReviewPart>}
    </Card>}
    {command.state === "failed" && limit ? <StatusBanner tone="critical" announce="assertive" title={limit.retryAt === undefined
      ? t("web.portal.ps.requestLimit", { count: MAX_UNCLAIMED_REQUESTS_PER_REQUESTER })
      : t("web.portal.ps.requestDailyLimit", { time: times.text(limit.retryAt, null) })} />
      : command.state === "failed" ? <StatusBanner tone="critical" announce="assertive" title={t("web.portal.closeout.failed")} />
      : (draft.restore?.failed || (needsPlaceRefresh && refreshFailed)) && <StatusBanner tone="critical" announce="assertive" title={t("web.portal.work.failed")} />}
    <Dialog open={command.replacement !== null} onOpenChange={open=>{if(!open) command.replacement?.dismiss();}} title={t("web.portal.ps.requestSendChanged")} description={t("web.portal.ps.requestSendChangedDetail")} closeLabel={t("web.portal.work.close")}>
      <Button onClick={command.replacement?.confirm}>{t("web.portal.ps.confirm")}</Button>
    </Dialog>
  </Frame>;
}
