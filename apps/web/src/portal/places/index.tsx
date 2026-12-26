import { createAccessClient, createPlacesClient, type ApiResult } from "@plannearby/api-client";
import type { PlaceDetails, PlaceList, PlacePersonPatch, PlaceSummary } from "@plannearby/api-contract";
import { looksLikeAccessCode } from "@plannearby/domain";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { ActionLink, Button, Card, Dialog, EmptyState, ErrorState, FactList, LoadingState, Picker, Row, RowList, Section, StatusBanner, TextField, type BadgeProps } from "../../ui";
import { Frame, jobStatus, jobTitle, stageLabel, usePortal, useTimes, type T } from "../now/common";
import { storeCheckedOpening, takeCheckedOpening } from "../notifications/handoff";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { PlacePersonDialog } from "./people";
import { PlacePinStep } from "./pin";
import { placeSearch } from "./search";
import "./styles.css";

// A list this short is read at a glance, so a search box would only push it down.
const glanceable = 5;
const personTones = ["a", "b", "c", "d"] as const;

function relationshipLabel(t: T, place: PlaceSummary) {
  return place.relationship === "manager" && place.ownerDisplayName ? t("web.portal.ps.managedFor", { name: place.ownerDisplayName })
    : place.relationship === "owner" ? t("web.portal.ps.owner") : t("web.portal.ps.viewer");
}
function locationStatus(t: T, place: PlaceSummary): BadgeProps | undefined {
  return place.state === "pending_location" ? { label: t("web.portal.ps.needsLocation"), tone: "attention", glyph: "pin" } : undefined;
}
function personDetail(t: T, { isOwner, isNamedApprover, capabilities }: PlaceDetails["people"][number]) {
  const more = [capabilities.includes("message") && t("web.portal.ps.personMessage"),
    capabilities.includes("approve") && !isNamedApprover && t("web.portal.ps.personApprove")].filter(Boolean);
  // Whoever can do more can also view, so viewing is named only when it is all there is.
  const only = !isOwner && !isNamedApprover && !more.length && capabilities.includes("view") && t("web.portal.ps.personView");
  return [isOwner && t("web.portal.ps.owner"), isNamedApprover && t("web.portal.ps.namedApprover"), ...more, only].filter(Boolean).join(" · ");
}
function bookingStatus(t: T, { state, journeyStep, journey, nextStep = null, live = false }: PlaceDetails["bookings"][number]): BadgeProps {
  if (journey) return jobStatus(t, { journey, nextStep, live });
  if (state === "cancelled") return { label: t("web.portal.work.cancelled"), glyph: "cancel" };
  return journeyStep === "signed_off" || journeyStep === "paid" ? { label: stageLabel(t, journeyStep), tone: "success" }
    : { label: stageLabel(t, journeyStep), glyph: journeyStep === "booked" || journeyStep === "visit" ? "calendar" : "clock" };
}
const approverId = (place: PlaceDetails) => place.people.find(person => person.isNamedApprover)?.accountId;
/** The answer to a change leaves out where each booking stands, so that is kept from the page read. A new approver moves the next step, so then it is not. */
function afterChange(before: PlaceDetails | null, place: PlaceDetails): PlaceDetails {
  if (!before || approverId(before) !== approverId(place)) return place;
  return { ...place, bookings: place.bookings.map(booking => {
    const known = booking.journey ? undefined : before.bookings.find(item => item.jobId === booking.jobId);
    return known ? { ...booking, journey: known.journey, nextStep: known.nextStep, live: known.live } : booking;
  }) };
}
const initials = (name: string) => name.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase();

function usePlaces() {
  const { api } = usePortal();
  return useMemo(() => createPlacesClient(api), [api]);
}
export function Places() {
  const { t } = usePortal(); const api = usePlaces();
  const [query, setQuery] = useState(() => placeSearch.query);
  const [searchable, setSearchable] = useState(!!placeSearch.query);
  const location = useLocation(); const navigate = useNavigate();
  useEffect(() => {
    // Replace an old bookmark/current history entry without carrying its filter forward.
    if (new URLSearchParams(location.search).has("q")) navigate(location.pathname, { replace: true });
  }, [location.pathname, location.search, navigate]);
  const [page, setPage] = useState<PlaceList | null>(null); const [failed, setFailed] = useState(false); const [loadingMore, setLoadingMore] = useState(false); const [listGeneration, setListGeneration] = useState(0);
  useEffect(() => { const controller = new AbortController(); setPage(null); setFailed(false);
    const timer = window.setTimeout(() => { void api.listPlaces(query.trim() ? { q: query.trim() } : undefined, { signal: controller.signal }).then(r => { if (!controller.signal.aborted) { if (r.ok) { setPage(r.data); if (r.data.total > glanceable) setSearchable(true); } else setFailed(true); } }); }, query ? 300 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); }; }, [api,query,listGeneration]);
  const shown = page?.places.slice().sort((a,b) => b.liveBookingCount - a.liveBookingCount || b.openBookingCount - a.openBookingCount || a.alias.localeCompare(b.alias));
  async function more() {
    if (!page?.cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = await api.listPlaces({ cursor: page.cursor, ...(query.trim() ? { q: query.trim() } : {}) });
      if (r.ok) setPage(previous => previous ? { ...r.data, places: [...previous.places, ...r.data.places] } : r.data);
      else setFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }
  const none = page?.total === 0 && !query;
  const title = t("web.portal.work.places");
  // Not the page's `actions`: on a phone those replace the tab bar, and a list is a place to pass through.
  return <Frame current="places" title={title} header={<header className="places-header">
      <h1 className="text-page-title">{title}</h1>
      {!none && <ActionLink to="/portal/places/new">{t("web.portal.ps.addPlace")}</ActionLink>}
    </header>}>
    {searchable && <TextField type="search" label={t("web.portal.ps.search")} value={query} onChange={e => { placeSearch.query = e.target.value; setQuery(placeSearch.query); }}/>}
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setListGeneration(n => n + 1)} />}
    {!page && !failed && <LoadingState shape="list" label={t("web.portal.work.loading")} />}
    {page && <>
      {searchable && page.total > 0 && <p className="text-supporting text-muted" role="status">{t("web.portal.ps.placeCount", { count: page.total })}</p>}
      {shown?.length ? <div className="places-list"><RowList label={title}>{shown.map(p => <Row key={p.id} lead="home" to={`/portal/places/${encodeURIComponent(p.id)}`}
        title={p.alias} detail={[relationshipLabel(t, p), p.viewerIsNamedApprover && t("web.portal.ps.namedApprover")].filter(Boolean).join(" · ")}
        status={locationStatus(t, p)} end={p.openBookingCount > 0 && t("web.portal.ps.bookingsCount", { count: p.openBookingCount })} />)}</RowList></div>
        : none ? <EmptyState glyph="home" title={t("web.portal.ps.noPlaces")} detail={t("web.portal.ps.noPlacesDetail")} action={<ActionLink to="/portal/places/new">{t("web.portal.ps.addPlace")}</ActionLink>} />
          : <EmptyState glyph="pin" title={t("web.portal.ps.noMatch")} />}
      {page.hasMore && <Button variant="secondary" pending={loadingMore} onClick={() => void more()}>{t("web.portal.work.more")}</Button>}
    </>}
  </Frame>;
}
type PlaceEdit = { alias: string; address: string; safeArrivalNote: string | null };
type PlaceOperation = { operationId: string } & (
  | { kind: "create"; payload: PlaceEdit }
  | { kind: "edit"; expectedRevision: number; payload: PlaceEdit }
  | { kind: "person"; expectedRevision: number; person: string; payload: PlacePersonPatch }
  | { kind: "invite"; expectedRevision: number; payload: { email: string } }
  | { kind: "approver"; expectedRevision: number; payload: { successorAccountId: string } }
  | { kind: "reissue" | "withdraw"; invitation: string }
);
type PlaceInvite = NonNullable<PlaceDetails["pendingInvitations"]>[number];

export function PlaceDetail() {
  const { id = "" } = useParams();
  const { bootstrap, activeContext } = usePortal();
  return <PlaceDetailPage key={`${bootstrap?.sessionId}:${activeContext?.contextId}:${id}`} id={id} />;
}
function PlaceDetailPage({ id }: { id: string }) {
  const { t, locale, api: portalApi, bootstrap, activeContext } = usePortal(); const api = usePlaces(); const navigate = useNavigate(); const location = useLocation();
  const [place, setPlace] = useState<PlaceDetails | null>(null); const [failed, setFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [personId, setPersonId] = useState<string | null>(null);
  const [invitationAction, setInvitationAction] = useState<{ id: string; email: string; action: "reissue" | "withdraw" } | null>(null);
  const access = useMemo(() => createAccessClient(portalApi), [portalApi]);
  const [email, setEmail] = useState(""); const [successor, setSuccessor] = useState(""); const [confirm, setConfirm] = useState(false); const [editing, setEditing] = useState(id === "new"); const [alias,setAlias] = useState(""); const [address,setAddress] = useState(""); const [note,setNote] = useState(""); const [locating, setLocating] = useState(false); const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (id === "new") return;
    const checked = takeCheckedOpening(location.state, bootstrap?.sessionId, activeContext?.contextId ?? null);
    function show(data: PlaceDetails) { setPlace(data); setAlias(data.alias); setAddress(data.address ?? ""); setNote(data.safeArrivalNote ?? ""); }
    if (checked?.kind === "place" && checked.place.id === id) { show(checked.place); return; }
    const controller = new AbortController(); setPlace(null); setFailed(false);
    void api.getPlace(id, { signal: controller.signal }).then(r => { if (!controller.signal.aborted) r.ok ? show(r.data) : setFailed(true); });
    return () => controller.abort();
  }, [api, id, location.state, bootstrap?.sessionId, activeContext?.contextId, generation]);
  const blocked = looksLikeAccessCode(note);
  const [refusal, setRefusal] = useState<{ kind: "address" } | { kind: "invites"; retryAt: number } | null>(null);
  // Only these two refusals have a way forward the customer can act on; any other failure keeps the generic alert.
  function refused<T>(result: ApiResult<T>, kind: "edit" | "invite"): ApiResult<T> {
    if (result.ok) return result;
    const { error } = result;
    if (kind === "edit" && "current" in error && error.current?.kind === "place_in_use") setRefusal({ kind: "address" });
    else if (kind === "invite" && error.code === "RATE_LIMITED" && "retryAt" in error && error.retryAt !== undefined) setRefusal({ kind: "invites", retryAt: error.retryAt });
    return result;
  }
  async function send(input: PlaceOperation): Promise<ApiResult<PlaceDetails | PlaceInvite | null>> {
    const { operationId, kind } = input;
    setRefusal(null);
    switch (kind) {
      case "create": return api.createPlace({ operationId, payload: input.payload });
      case "edit": return refused(await api.patchPlace(id, { operationId, payload: input.payload, expectedRevision: input.expectedRevision }), kind);
      case "person": return api.patchPlacePerson(id, input.person, { operationId, payload: input.payload, expectedRevision: input.expectedRevision });
      case "invite": return refused(await api.invitePlacePerson(id, { operationId, payload: input.payload, expectedRevision: input.expectedRevision }), kind);
      case "approver": return api.changePlaceApprover(id, { operationId, payload: input.payload, expectedRevision: input.expectedRevision });
      case "reissue": {
        const result = await access.reissueInvitation(input.invitation, { operationId, payload: {} });
        if (!result.ok) return result;
        if (result.data.kind === "place_view" || result.data.kind === "place_transfer") return { ...result, data: result.data };
        return { ok: false, error: { code: "INTERNAL_ERROR" }, meta: result.meta };
      }
      case "withdraw": {
        const result = await access.withdrawInvitation(input.invitation, { operationId, payload: {} });
        return result.ok ? { ...result, data: null } : result;
      }
    }
  }
  const command = usePendingOperation(`place:${id}`, send, (value, input) => {
    if (value && "people" in value) {
      setPlace(current => afterChange(current, value));
      if (input.kind === "person") setPersonId(null);
      if (input.kind === "approver") setSuccessor("");
      if (input.kind === "edit" || input.kind === "create") {
        setAlias(value.alias); setAddress(value.address ?? ""); setNote(value.safeArrivalNote ?? ""); setEditing(false);
      }
      if (input.kind === "create") {
        const checkedNonce = bootstrap ? storeCheckedOpening({ kind: "place", place: value }, bootstrap.sessionId, activeContext?.contextId ?? null, 0) : null;
        const destination = location.pathname.startsWith("/portal/new/") ? "/portal/new/place" : `/portal/places/${encodeURIComponent(value.id)}`;
        navigate(destination, { replace: true, state: { checkedNonce } });
      }
    } else if (value && input.kind === "invite") {
      setPlace(current => current ? { ...current, pendingInvitations: [...(current.pendingInvitations ?? []).filter(item => item.id !== value.id), value] } : current);
      setEmail("");
    } else if (input.kind === "withdraw" || input.kind === "reissue") {
      setPlace(current => {
        if (!current?.pendingInvitations) return current;
        const replacement = value ? [value] : [];
        return { ...current, pendingInvitations: current.pendingInvitations.flatMap(item => item.id === input.invitation ? replacement : [item]) };
      });
    }
  }, undefined, {
    ...(id === "new" ? { includeResource: true as const } : {}),
    onCommitted: status => {
      const resource = status.resource;
      if (id === "new" && resource?.kind === "place") {
        navigate(location.pathname.startsWith("/portal/new/") ? "/portal/new/place" : `/portal/places/${encodeURIComponent(resource.id)}`, { replace: true });
      } else if (id !== "new") {
        setPlace(null); setEditing(false); setPersonId(null); setEmail(""); setSuccessor("");
        setGeneration(n => n + 1);
      } else setEditing(false);
    },
  });
  const busy = command.state === "sending";
  const checking = command.state === "checking";
  const person = place?.people.find(item => item.accountId === personId);
  const canEditPeople = place?.actions.edit && place.actions.invite && place.relationship === "owner";
  function save() {
    if (busy || checking) return;
    setAsked(true);
    const missing = !alias.trim() ? "place-name" : !address.trim() ? "place-address" : blocked ? "place-note" : null;
    if (missing) { document.getElementById(missing)?.focus(); return; }
    const body = { operationId: crypto.randomUUID(), payload: { alias: alias.trim(), address: address.trim(), safeArrivalNote: note.trim() || null } };
    if (id === "new") command.start({ kind: "create", ...body });
    else if (place?.actions.edit) command.start({ kind: "edit", ...body, expectedRevision: place.revision });
  }
  function invite() {
    if (!place?.actions.invite || busy || checking || !email.trim()) return;
    command.start({ kind: "invite", operationId: crypto.randomUUID(), expectedRevision: place.revision, payload: { email: email.trim() } });
  }
  function changeApprover() {
    if (!place?.actions.changeApprover || !successor || busy || checking) return;
    setConfirm(false);
    command.start({ kind: "approver", operationId: crypto.randomUUID(), expectedRevision: place.revision, payload: { successorAccountId: successor } });
  }
  function manageInvitation() {
    if (!invitationAction || busy || checking) return;
    command.start({ kind: invitationAction.action, operationId: crypto.randomUUID(), invitation: invitationAction.id });
    setInvitationAction(null);
  }
  function editPerson(payload: PlacePersonPatch) {
    if (!place || !person || !canEditPeople || busy || checking) return;
    command.start({ kind: "person", operationId: crypto.randomUUID(), person: person.accountId, expectedRevision: place.revision, payload });
    setPersonId(null);
  }
  const inRequest = location.pathname.startsWith("/portal/new/");
  const times = useTimes();
  const pinning = !!place?.actions.setPin && (place.state === "pending_location" || locating);
  const candidates = place?.actions.changeApprover ? place.people.filter(p => !p.isNamedApprover) : [];
  const facts = place && [
    ...(place.address ? [{ label: t("web.portal.ps.address"), value: <span dir="auto">{place.address}</span> }] : []),
    ...(place.safeArrivalNote ? [{ label: t("web.portal.ps.safeNote"), value: <span dir="auto">{place.safeArrivalNote}</span> }] : []),
  ];
  const canEdit = place?.actions.edit;
  const canMove = place?.actions.setPin && !pinning;
  return <Frame current="places" width={editing ? "form" : "wide"} title={place?.alias ?? (id === "new" ? t("web.portal.ps.addPlace") : t("web.portal.ps.placeDetails"))}
    back={inRequest ? { to: "/portal/new/place", label: t("web.portal.ps.placeAccess") } : { to: "/portal/places", label: t("web.portal.work.places") }}
    status={place && !editing ? locationStatus(t, place) : undefined}
    context={place && !editing ? [relationshipLabel(t, place), place.viewerIsNamedApprover && t("web.portal.ps.namedApprover")].filter(Boolean).join(" · ") : undefined}
    asideFirst={!pinning}
    aside={place && !editing && facts && (facts.length > 0 || canEdit || canMove) && <Card title={t("web.portal.ps.placeDetails")} footer={(canEdit || canMove) && <>
      {canEdit && <Button variant="secondary" disabled={busy || checking} onClick={() => { setAsked(false); setEditing(true); }}>{t("web.portal.ps.edit")}</Button>}
      {canMove && <Button variant="text" disabled={busy || checking} onClick={() => setLocating(true)}>{t("web.portal.map.changePin")}</Button>}
    </>}>{facts.length > 0 && <FactList stacked items={facts} />}</Card>}
    actions={editing ? { primary: { label: t("web.portal.ps.save"), type: "submit", form: "place-form", pending: busy, disabled: checking },
      ...(place && !busy && !checking ? { secondary: { label: t("web.portal.work.close"), onClick: () => setEditing(false) } } : {}) } : undefined}>
    {command.state === "failed" && <StatusBanner tone="critical" announce="assertive" title={!refusal ? t("web.portal.auth.notSaved")
      : refusal.kind === "address" ? t("web.portal.ps.addressInUse") : t("web.portal.ps.inviteDailyLimit", { time: times.text(refusal.retryAt, null) })} />}
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration(n => n + 1)} />}
    <PendingReceiptNotice state={command.state} />
    {checking && <StatusBanner tone="attention" announce="polite" title={t("web.portal.auth.uncertain")} action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>} />}
    {id !== "new" && !place && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {editing ? <Card><form id="place-form" className="space-y-5" noValidate onSubmit={e => { e.preventDefault(); save(); }}>
      <TextField id="place-name" label={t("web.portal.ps.placeName")} value={alias} maxLength={100} readOnly={busy || checking} onChange={e=>setAlias(e.target.value)}
        error={asked && !alias.trim() ? t("web.portal.ps.nameRequired") : undefined} />
      <TextField id="place-address" autoComplete="street-address" label={t("web.portal.ps.address")} value={address} maxLength={500} readOnly={busy || checking} onChange={e=>setAddress(e.target.value)}
        error={asked && !address.trim() ? t("web.portal.ps.addressRequired") : undefined} />
      <TextField id="place-note" label={t("web.portal.ps.safeNote")} hint={t("web.portal.ps.noCodes")} value={note} maxLength={500} readOnly={busy || checking} onChange={e=>setNote(e.target.value)} error={blocked ? t("web.portal.ps.noCodesError") : undefined}/>
    </form></Card> : place && <>
      {pinning && <PlacePinStep place={place} onPlace={value => { setPlace(current => afterChange(current, value)); setLocating(false); }} onClose={place.state === "pending_location" ? undefined : () => setLocating(false)} />}
      {(place.bookings.length > 0 || place.state === "active") && <Section title={t("web.portal.ps.bookingsHere")}>
        {place.bookings.length ? <RowList>{place.bookings.map(b => <Row key={b.jobId} lead="decision" to={`/portal/jobs/${encodeURIComponent(b.jobId)}`}
          title={jobTitle(t, b.title, b.reference)} detail={b.reference} status={bookingStatus(t, b)} />)}</RowList>
          : <EmptyState title={t("web.portal.ps.noBookingsHere")} glyph="calendar" action={<ActionLink to="/portal/new/describe">{t("web.portal.ps.describe")}</ActionLink>} />}
      </Section>}
      <Section title={t("web.portal.ps.people")}>
        <RowList>
          {place.people.map((entry, index) => {
            const row = { title: entry.displayName, detail: personDetail(t, entry), lead: { initials: initials(entry.displayName), tone: personTones[index % personTones.length] } };
            return canEditPeople ? <Row key={entry.accountId} {...row} end={<span className="sr-only">{t("web.portal.ps.editPerson")}</span>} disabled={busy || checking} onClick={() => setPersonId(entry.accountId)} />
              : <Row key={entry.accountId} {...row} />;
          })}
          {place.pendingInvitations?.map(invite => <Row key={invite.id} lead="clock" title={invite.email}
            detail={[t("web.portal.ps.invitePending"), times.text(invite.issuedAt, invite.siteZone), invite.reissue.status === "wait" && t("web.portal.ps.reissueAt", { date: times.text(invite.reissue.retryAt, invite.siteZone) })].filter(Boolean).join(" · ")}
            end={(invite.reissue.status === "available" || invite.canWithdraw) && <span className="place-invite-actions">
              {invite.reissue.status === "available" && <Button variant="text" disabled={busy || checking} onClick={()=>setInvitationAction({id:invite.id,email:invite.email,action:"reissue"})}>{t("web.portal.ps.reissueInvite")}</Button>}
              {invite.canWithdraw && <Button variant="text" disabled={busy || checking} onClick={()=>setInvitationAction({id:invite.id,email:invite.email,action:"withdraw"})}>{t("web.portal.ps.withdrawInvite")}</Button>}
            </span>} />)}
        </RowList>
        {(place.actions.invite || candidates.length > 0) && <div className="place-access">
          {place.actions.invite && <form onSubmit={e=>{e.preventDefault(); invite();}}>
            <TextField type="email" required label={t("web.portal.ps.inviteEmail")} hint={t("web.portal.ps.inviteView")} value={email} readOnly={busy || checking} onChange={e=>setEmail(e.target.value)}/>
            <Button type="submit" variant="secondary" disabled={busy || checking}>{t("web.portal.ps.invite")}</Button>
          </form>}
          {candidates.length > 0 && <div>
            <Picker label={t("web.portal.ps.changeApprover")} placeholder={t("web.portal.ps.choosePerson")} value={successor} disabled={busy || checking} onSelect={setSuccessor}
              options={candidates.map(p=>({ value: p.accountId, name: p.displayName }))} />
            {successor && <Button variant="secondary" disabled={busy || checking} onClick={()=>setConfirm(true)}>{t("web.portal.ps.changeApprover")}</Button>}
          </div>}
        </div>}
      </Section>
      {canEditPeople && person && <PlacePersonDialog key={person.accountId} person={person} place={place} busy={busy || checking} close={() => setPersonId(null)} save={editPerson} />}
      <Dialog open={!!invitationAction} onOpenChange={open=>{if(!open) setInvitationAction(null);}} title={invitationAction?.action === "reissue" ? t("web.portal.ps.reissueInvite") : t("web.portal.ps.withdrawInvite")} description={invitationAction?.action === "reissue" ? t("web.portal.ps.reissueEffect",{email:invitationAction.email}) : t("web.portal.ps.withdrawEffect",{email:invitationAction?.email ?? ""})} closeLabel={t("web.portal.work.close")}><Button disabled={busy || checking} onClick={manageInvitation}>{t("web.portal.ps.confirm")}</Button></Dialog>
      <Dialog open={confirm} onOpenChange={setConfirm} title={t("web.portal.ps.confirmApprover")} description={t("web.portal.ps.approverEffect", { name: place.people.find(p=>p.accountId===successor)?.displayName ?? "" })} closeLabel={t("web.portal.work.close")}><Button disabled={busy} onClick={changeApprover}>{t("web.portal.ps.confirm")}</Button></Dialog>
    </>}
  </Frame>;
}
