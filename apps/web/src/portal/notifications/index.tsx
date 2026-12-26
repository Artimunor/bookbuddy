import { createAccessClient, listNotifications, markNotificationsRead } from "@plannearby/api-client";
import { noticeLabelKey } from "@plannearby/domain";
import { sharedNoticeLabel } from "@plannearby/i18n/shared";
import type { LinkOpening, NotificationProjection } from "@plannearby/api-contract";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router";
import { Button, EmptyState, ErrorState, LoadingState, Row, RowList, Section, StatusBanner, type GlyphName } from "../../ui";
import { Frame, jobTitle, usePortal, useTimes } from "../now/common";
import { usePortalAuth } from "../session";
import { useUnreadFeed } from "../session/unread";
import { byDay } from "./days";
import { customerJobPath, requiresNativeApp, storeCheckedOpening } from "./handoff";
import { LinkProblemState, linkProblemTitle, LinkState, StartPage, type LinkProblem } from "./link-state";
import "./styles.css";

// By family, so a kind a newer server adds still gets a fitting icon.
const glyphs: [RegExp, GlyphName][] = [
  [/^chat_/, "message"], [/^case_/, "alert"], [/_(cancelled|withdrawn|declined)$/, "cancel"], [/^(visit_live|crew_departed)$/, "van"],
  [/^(visit|session)_/, "calendar"], [/_(paid|approved|accepted|confirmed)$/, "check"], [/^(quote|change|bill|commercial|completion|sign_off)_/, "decision"],
  [/^place_/, "pin"], [/^(job|assignment|cover|invitation|availability)/, "crew"],
];
function noticeGlyph(kind: string): GlyphName { return glyphs.find(([family]) => family.test(kind))?.[1] ?? "bell"; }

export function Notifications() {
  const { api, locale, activeContext, preferences, reload, t } = usePortal();
  const times = useTimes();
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
  const title = t("web.portal.ps.notifications");
  const days = items && byDay(items, locale, preferences?.twoClock ? preferences.displayZone ?? undefined : undefined, Date.now());
  return <Frame title={title} header={<header className="notices-header">
    <h1 className="text-page-title">{title}</h1>
    {items?.some((item) => !item.readAt) && <Button variant="text" disabled={busy} onClick={() => void markAll()}>{t("web.portal.ps.markAll")}</Button>}
  </header>}>
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={contextId ? () => setGeneration((n) => n + 1) : reload} />}
    {!items && !failed && <LoadingState shape="list" label={t("web.portal.work.loading")} />}
    {days && (days.length ? <div className="notices">{days.map((day) => <Section key={day.key} title={day.label}><RowList label={day.label}>{day.items.map((item) => {
      const row = {
        lead: noticeGlyph(item.kind),
        title: sharedNoticeLabel(t, noticeLabelKey(item.kind)),
        detail: item.subject ? [item.subject.title && jobTitle(t, item.subject.title, item.subject.reference), item.subject.reference].filter(Boolean).join(" · ") : undefined,
        end: times.clock(item.createdAt, null, { show: "time" }).main.value,
        unreadLabel: item.readAt ? undefined : `${t("web.portal.ps.unread")}:`,
      };
      return item.linkToken ? <Row key={item.id} {...row} to={`/l/${encodeURIComponent(item.linkToken)}`} state={{ notificationId: item.id, contextId }} /> : <Row key={item.id} {...row} />;
    })}</RowList></Section>)}</div>
      : <EmptyState title={t("web.portal.ps.noNotifications")} glyph="bell" action={<StartPage />} />)}
    {items && cursor && <Button variant="secondary" disabled={busy} onClick={() => void more()}>{t("web.portal.work.more")}</Button>}
  </Frame>;
}
export function LinkResolver() {
  const { opaque = "" } = useParams(); const { api, activeContext, acceptBootstrap, bootstrap, t } = usePortal(); const navigate = useNavigate(); const location = useLocation();
  const authClient = usePortalAuth();
  const [status,setStatus] = useState<"loading" | "failed" | "native" | "choose" | LinkProblem>("loading");
  const [choices,setChoices] = useState<Extract<LinkOpening,{kind:"switch_context"}>["choices"]>([]);
  const [switching,setSwitching] = useState(false); const [switchError,setSwitchError] = useState(false);
  const [generation,setGeneration] = useState(0);
  const pendingSwitch = useRef<{operationId:string; contextId:string} | null>(null);
  useEffect(()=>{ const c = new AbortController(); setStatus("loading"); void createAccessClient(api).openLink(opaque,{signal:c.signal}).then(r=>{
    if(c.signal.aborted) return; if(!r.ok) {setStatus("failed"); return;} if(r.data.kind === "unavailable") {setStatus("unavailable"); return;}
    if(r.data.kind === "invitation" && r.data.invitation.status === "unavailable") { setStatus(r.data.invitation.reason); return; }
    if(r.data.kind === "switch_context") { const available = r.data.choices.filter(choice=>choice.scope.role === "customer"); if(available.length) { setChoices(available); setStatus("choose"); return; } }
    const opening = r.data; let destination: string | null = null;
    if(opening.kind === "place") destination = `/portal/places/${encodeURIComponent(opening.place.id)}`;
    else if(opening.kind === "job") destination = customerJobPath(opening.record);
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
  const title = status === "loading" ? t("web.portal.ps.openingLink") : status === "failed" ? t("web.portal.work.failed") : status === "native" ? t("web.portal.ps.nativeOnly")
    : status === "choose" ? t("web.portal.ps.switchRole") : linkProblemTitle(t, status);
  return <Frame width="form" title={title} header={status === "loading" ? undefined
    : status === "failed" ? <LinkState glyph="alert" tone="problem" title={title}>
      <Button variant="secondary" onClick={() => setGeneration(value => value + 1)}>{t("web.portal.work.retry")}</Button>
    </LinkState>
    : status === "native" ? <LinkState glyph="info" title={title}><StartPage /></LinkState>
    : status === "choose" ? <LinkState glyph="replace" title={title} detail={t("web.portal.ps.switchRoleHint")}>
      {choices.map(choice => <Button key={choice.scope.contextId} disabled={switching || !!pendingSwitch.current && pendingSwitch.current.contextId !== choice.scope.contextId}
        onClick={() => void switchContext(choice.scope.contextId)}>{t("web.portal.ps.customerRole")}</Button>)}
      {switchError && <StatusBanner tone={pendingSwitch.current ? "attention" : "critical"} announce="assertive"
        title={pendingSwitch.current ? t("web.portal.auth.uncertain") : t("web.portal.work.failed")} />}
    </LinkState>
    : <LinkProblemState reason={status} />}>
    {status === "loading" && <LoadingState label={t("web.portal.work.loading")} />}
  </Frame>;
}
