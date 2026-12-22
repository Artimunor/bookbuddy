import { createAccessClient, listNotifications, markNotificationsRead } from "@plannearby/api-client";
import { noticeLabelKey } from "@plannearby/domain";
import { sharedNoticeLabel } from "@plannearby/i18n/shared";
import type { LinkOpening, NotificationProjection } from "@plannearby/api-contract";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ActionLink, Button, Card, EmptyState, ErrorState, Glyph, LoadingState } from "../../ui";
import { Frame, jobTitle, usePortal } from "../now/common";
import { usePortalAuth } from "../session";
import { useUnreadFeed } from "../session/unread";
import { requiresNativeApp, storeCheckedOpening } from "./handoff";

export function Notifications() {
  const { api, locale, activeContext, reload, t } = usePortal();
  const unread = useUnreadFeed();
  const [items, setItems] = useState<NotificationProjection[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState(0);
  const contextId = activeContext?.contextId;
  useEffect(() => {
    if (!contextId) { setFailed(true); return; }
    const controller = new AbortController();
    setItems(null); setFailed(false);
    void listNotifications(api, { contextId, include: "subject" }, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) { setItems(result.data.items); setCursor(result.data.page.cursor); } else setFailed(true);
    });
    return () => controller.abort();
  }, [api, contextId, generation]);
  async function more() {
    if (!contextId || !cursor || busy) return;
    setBusy(true);
    const result = await listNotifications(api, { contextId, cursor, include: "subject" });
    setBusy(false);
    if (result.ok) { setItems((old) => [...(old ?? []), ...result.data.items]); setCursor(result.data.page.cursor); } else setFailed(true);
  }
  async function markAll() {
    if (!contextId || !items?.length || busy) return;
    const first = items[0]!;
    setBusy(true);
    const result = await markNotificationsRead(api, { contextId, operationId: crypto.randomUUID(), payload: { mode: "all", through: { createdAt: first.createdAt, id: first.id } } });
    setBusy(false);
    if (result.ok && result.data.status !== "rejected") { setItems(items.map((item) => ({ ...item, readAt: item.readAt ?? Date.now() }))); unread.markAllRead(); } else setFailed(true);
  }
  return <Frame title={t("web.portal.ps.notifications")}><div className="flex items-center justify-between gap-3">
      <h1 className="text-page-title">{t("web.portal.ps.notifications")}</h1>
      {items?.some((item) => !item.readAt) && <Button variant="text" className="-me-3.5" disabled={busy} onClick={() => void markAll()}>{t("web.portal.ps.markAll")}</Button>}
    </div>
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={contextId ? () => setGeneration((n) => n + 1) : reload} />}
    {!items && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {items && (items.length ? <>
      <Card><ul className="bb-inset-list">{items.map((item) => {
        const label = sharedNoticeLabel(t, noticeLabelKey(item.kind));
        const subject = item.subject ? [item.subject.title ? jobTitle(t, item.subject.title, item.subject.reference) : null, item.subject.reference].filter(Boolean).join(" · ") : null;
        const row = <>
          <span className="bb-notice-dot" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {!item.readAt && <span className="sr-only">{t("web.portal.ps.unread")}: </span>}
            <span className={`block text-label ${item.readAt ? "font-medium" : "font-extrabold"}`}>{label}</span>
            <span className="block text-supporting text-muted">
              {subject && <><bdi>{subject}</bdi> · </>}
              <time className="whitespace-nowrap" dateTime={new Date(item.createdAt).toISOString()}>{noticeTime(locale, item.createdAt)}</time>
            </span>
          </span>
        </>;
        return <li key={item.id}>{item.linkToken
          ? <Link className="bb-notice-row" data-unread={!item.readAt || undefined} to={`/l/${encodeURIComponent(item.linkToken)}`} state={{ notificationId: item.id, contextId }}>{row}<Glyph name="chevron" /></Link>
          : <div className="bb-notice-row" data-unread={!item.readAt || undefined}>{row}</div>}</li>;
      })}</ul></Card>
    </> : <Card><EmptyState title={t("web.portal.ps.noNotifications")} glyph="bell" action={<ActionLink variant="secondary" to="/portal/now">{t("web.portal.work.now")}</ActionLink>} /></Card>)}
    {items && cursor && <Button variant="secondary" disabled={busy} onClick={() => void more()}>{t("web.portal.work.more")}</Button>}
  </Frame>;
}
// The year is left out for this year's notices so a row stays on one line.
function noticeTime(locale: string, at: number) {
  const thisYear = new Date(at).getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(locale, { ...(thisYear ? {} : { year: "numeric" }), month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at);
}
export function LinkResolver() {
  const { opaque = "" } = useParams(); const { api, activeContext, acceptBootstrap, bootstrap, t } = usePortal(); const navigate = useNavigate(); const location = useLocation();
  const authClient = usePortalAuth();
  const [status,setStatus] = useState<"loading" | "failed" | "unavailable" | "native" | "expired" | "wrongAccount" | "choose">("loading");
  const [choices,setChoices] = useState<Extract<LinkOpening,{kind:"switch_context"}>["choices"]>([]);
  const [switching,setSwitching] = useState(false); const [switchError,setSwitchError] = useState(false);
  const [generation,setGeneration] = useState(0);
  const pendingSwitch = useRef<{operationId:string; contextId:string} | null>(null);
  useEffect(()=>{ const c = new AbortController(); setStatus("loading"); void createAccessClient(api).openLink(opaque,{signal:c.signal}).then(r=>{
    if(c.signal.aborted) return; if(!r.ok) {setStatus("failed"); return;} if(r.data.kind === "unavailable") {setStatus("unavailable"); return;}
    if(r.data.kind === "invitation" && r.data.invitation.status === "unavailable") { setStatus(r.data.invitation.reason === "expired" ? "expired" : r.data.invitation.reason === "wrong_account" ? "wrongAccount" : "unavailable"); return; }
    if(r.data.kind === "switch_context") { const available = r.data.choices.filter(choice=>choice.scope.role === "customer"); if(available.length) { setChoices(available); setStatus("choose"); return; } }
    const opening = r.data; let destination: string | null = null;
    if(opening.kind === "place") destination = `/portal/places/${encodeURIComponent(opening.place.id)}`;
    else if(opening.kind === "job" && opening.record.audience === "customer" && opening.record.job.view === "whole") destination = `/portal/jobs/${encodeURIComponent(opening.record.job.jobId)}`;
    else if(opening.kind === "thread") {
      if(opening.audience !== "job") { setStatus("native"); return; }
      destination = `/portal/messages/${encodeURIComponent(opening.threadId)}`;
    }
    else if(opening.kind === "invitation" && opening.invitation.status !== "unavailable") destination = `/portal/invite/${encodeURIComponent(opening.invitation.id)}`;
    else if(opening.kind === "completion" && opening.completion.audience === "customer") destination = `/portal/jobs/${encodeURIComponent(opening.completion.job.jobId)}/completion`;
    else if(opening.kind === "bill" && opening.bill.audience === "customer") destination = `/portal/jobs/${encodeURIComponent(opening.bill.job.jobId)}/bill`;
    else if(opening.kind === "problem_case" && opening.case.audience === "reporter" && activeContext?.role === "customer") destination = `/portal/jobs/${encodeURIComponent(opening.case.job.jobId)}/cases/${encodeURIComponent(opening.case.receipt.id)}`;
    if(!destination) {setStatus(requiresNativeApp(opening, activeContext?.role === "customer") ? "native" : "unavailable"); return;}
    const state = location.state as { notificationId?: unknown; contextId?: unknown } | null;
    if(activeContext && typeof state?.notificationId === "string" && state.contextId === activeContext.contextId) void markNotificationsRead(api,{contextId:activeContext.contextId,operationId:crypto.randomUUID(),payload:{mode:"ids",ids:[state.notificationId]}});
    const checkedNonce = bootstrap && opening.kind !== "thread" ? storeCheckedOpening(opening, bootstrap.sessionId, activeContext?.contextId ?? null) : null;
    navigate(destination,{replace:true,state:{checkedNonce}});
  }); return ()=>c.abort(); },[api,opaque,navigate,location.state,activeContext?.contextId,bootstrap?.sessionId,generation]);
  async function switchContext(contextId:string) { if(switching) return; const command = pendingSwitch.current ?? {operationId:crypto.randomUUID(),contextId}; if (pendingSwitch.current && pendingSwitch.current.contextId !== contextId) return; setSwitching(true); setSwitchError(false); const result = await authClient.switchContext({operationId:command.operationId,payload:{contextId:command.contextId}}); setSwitching(false); if(result.ok) {pendingSwitch.current = null; setStatus("loading"); acceptBootstrap(result.data); setGeneration(value=>value+1);} else {setSwitchError(true); if(result.error.code === "NETWORK_ERROR" || result.error.code === "INVALID_RESPONSE" || result.error.code === "INTERNAL_ERROR") pendingSwitch.current = command; else pendingSwitch.current = null;} }
  return <Frame title={t("web.portal.ps.notification")}>{status === "loading" ? <LoadingState label={t("web.portal.work.loading")} /> : status === "failed" ? <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={()=>setGeneration(value=>value+1)} /> : status === "choose" ? <><h1>{t("web.portal.ps.switchRole")}</h1><p>{t("web.portal.ps.switchRoleHint")}</p>{choices.map(choice=><Button key={choice.scope.contextId} disabled={switching || !!pendingSwitch.current && pendingSwitch.current.contextId !== choice.scope.contextId} onClick={()=>void switchContext(choice.scope.contextId)}>{t("web.portal.ps.customerRole")}</Button>)}{switchError && <p role="alert">{pendingSwitch.current ? t("web.portal.auth.uncertain") : t("web.portal.work.failed")}</p>}</> : <><p role="alert">{status === "native" ? t("web.portal.ps.nativeOnly") : status === "expired" ? t("web.portal.ps.invitationExpired") : status === "wrongAccount" ? t("web.portal.ps.invitationWrongAccount") : t("web.portal.ps.linkUnavailable")}</p><ActionLink variant="secondary" to="/portal/now">{t("web.portal.work.now")}</ActionLink></>}</Frame>;
}
