import { createAccessClient } from "@plannearby/api-client";
import type { InvitationOpening } from "@plannearby/api-contract";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useParams } from "react-router";
import { ActionLink, Badge, Button, Dialog, ErrorState, Glyph, LoadingState, StatusBanner } from "../../ui";
import { Frame, usePortal, useTimes } from "../now/common";
import { takeCheckedOpening } from "../notifications/handoff";
import { LinkProblemState, linkProblemTitle, LinkState, StartPage } from "../notifications/link-state";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import "./styles.css";

type InvitationAction = "accept" | "decline";
type InvitationOperation = { operationId: string; invitationId: string };
const noInvitation: InvitationOpening = { status: "unavailable", reason: "unavailable", supportReference: null };

export function Invitation() {
  const { opaque = "" } = useParams();
  const { bootstrap, activeContext, status } = usePortal();
  return <InvitationPage key={`${bootstrap?.sessionId}:${activeContext?.contextId}:${opaque}`} opaque={opaque} loading={status === "loading"} />;
}
function InvitationPage({ opaque, loading }: { opaque: string; loading: boolean }) {
  const location = useLocation(); const { api: portalApi, t, bootstrap, activeContext } = usePortal();
  const api = useMemo(() => createAccessClient(portalApi), [portalApi]);
  const [opening,setOpening] = useState<InvitationOpening | null>(null); const [failed,setFailed] = useState(false); const [generation,setGeneration] = useState(0); const [declined,setDeclined] = useState(false); const [dialog,setDialog] = useState<InvitationAction | null>(null);
  function adopt(result: Awaited<ReturnType<typeof api.getInvitation>>) {
    if (result.ok) setOpening(result.data);
    else if (result.error.code === "NOT_FOUND") setOpening(noInvitation);
    else setFailed(true);
  }
  useEffect(()=>{ if (loading) return; const checked = takeCheckedOpening(location.state,bootstrap?.sessionId,activeContext?.contextId ?? null); if(checked?.kind === "invitation" && checked.invitation.status !== "unavailable" && checked.invitation.id === opaque) {setOpening(checked.invitation); return;} const c = new AbortController(); void api.getInvitation(opaque,{signal:c.signal}).then(r=>{if(!c.signal.aborted) adopt(r);}); return ()=>c.abort(); },[api,opaque,location.state,bootstrap?.sessionId,activeContext?.contextId,loading,generation]);
  const [lastAction, setLastAction] = useState<InvitationAction | null>(null);
  const accept = usePendingOperation(`invitation:${opaque}`, (input: InvitationOperation) =>
    api.acceptInvitation(input.invitationId, { operationId: input.operationId, payload: {} }), setOpening, undefined, {
    onCommitted: () => {
      setOpening(null);
      void api.getInvitation(opaque).then(adopt);
    },
  });
  const decline = usePendingOperation(`invitation-decline:${opaque}`, (input: InvitationOperation) =>
    api.declineInvitation(input.invitationId, { operationId: input.operationId, payload: {} }),
  () => setDeclined(true), undefined, { onCommitted: () => setDeclined(true) });
  const action = decline.pending ? "decline" : accept.pending ? "accept" : lastAction ?? (decline.state === "idle" ? "accept" : "decline");
  const command = action === "decline" ? decline : accept;
  const busy = command.state === "sending" || command.state === "checking";
  function decide(action: InvitationAction) {
    if (!bootstrap || busy || opening?.status !== "pending") return;
    setLastAction(action);
    (action === "decline" ? decline : accept).start({ operationId: crypto.randomUUID(), invitationId: opening.id });
    setDialog(null);
  }
  const pending = !declined && opening?.status === "pending" ? opening : null;
  const title = declined ? t("web.portal.ps.invitationDeclined") : opening?.status === "unavailable" ? linkProblemTitle(t, opening.reason)
    : opening?.status === "accepted" ? t("web.portal.ps.invitationAccepted") : t("web.portal.ps.invitationTitle");
  return <Frame width="form" title={title} header={declined ? <LinkState glyph="cancel" title={title}><StartPage /></LinkState>
    : opening?.status === "unavailable" ? <LinkProblemState reason={opening.reason} />
    : opening?.status === "accepted" ? <LinkState glyph="check" tone="success" title={title}
      detail={opening.currentAccess.kind === "place" ? opening.currentAccess.placeAlias : <><bdi className="font-bold">{opening.currentAccess.context.businessName}</bdi><br />{t("web.portal.ps.roleInApp")}</>}>
      {opening.currentAccess.kind === "place" ? <ActionLink to={`/portal/places/${encodeURIComponent(opening.currentAccess.placeId)}`}>{t("web.portal.ps.placeDetails")}</ActionLink> : <StartPage />}
    </LinkState>
    : pending ? <InvitationPanel invitation={pending} /> : undefined}
    actions={pending ? {
      primary: { label: t("web.portal.ps.acceptInvite"), disabled: busy || !bootstrap, onClick: () => setDialog("accept") },
      secondary: { label: t("web.portal.ps.declineInvite"), disabled: busy || !bootstrap, onClick: () => setDialog("decline") },
    } : undefined}>
    {!opening && !failed && !declined && <LoadingState label={t("web.portal.work.loading")} />}
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => { setFailed(false); setGeneration(n => n + 1); }} />}
    {command.state === "failed" && <StatusBanner tone="critical" announce="assertive" title={t("web.portal.work.failed")} />}
    <PendingReceiptNotice state={command.state} />
    {command.state === "checking" && <StatusBanner tone="attention" announce="polite" title={t("web.portal.auth.uncertain")}
      action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>} />}
    <Dialog open={dialog !== null} onOpenChange={open=>{if(!open) setDialog(null);}} title={dialog === "accept" ? t("web.portal.ps.acceptInvite") : t("web.portal.ps.declineInvite")} description={dialog === "accept" ? t("web.portal.ps.acceptEffect") : t("web.portal.ps.declineEffect")} closeLabel={t("web.portal.work.close")} footer={<Button disabled={busy || !dialog} onClick={()=>{if(dialog) void decide(dialog);}}>{t("web.portal.ps.confirm")}</Button>}>{null}</Dialog>
  </Frame>;
}

function InvitationPanel({ invitation }: { invitation: Extract<InvitationOpening, { status: "pending" }> }) {
  const { t } = usePortal();
  const times = useTimes();
  const { grant, inviterDisplayName: inviter } = invitation;
  return <header className="bb-night invite">
    <div className="invite-from">
      <span className="bb-avatar" data-tone="b" aria-hidden="true"><bdi>{inviter.split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase()}</bdi></span>
      <p>{t("web.portal.ps.invitedBy", { name: inviter })}</p>
    </div>
    <div className="invite-to">
      <h1 dir="auto">{grant.kind === "business_role" ? grant.businessName : grant.placeAlias}</h1>
      {grant.kind === "business_role" && <Badge glyph="crew" label={grant.role === "foreman" ? t("web.portal.work.crew") : t("web.portal.ps.worker")} />}
    </div>
    <p className="invite-effect">{grant.kind === "place_view" ? t("web.portal.ps.inviteeView") : grant.kind === "place_transfer" ? t("web.portal.ps.inviteeOwner") : t("web.portal.ps.inviteBusiness")}</p>
    <p className="invite-expiry"><Glyph name="clock" />{t("web.portal.ps.invitationExpiry", { date: times.text(invitation.expiresAt, invitation.siteZone) })}</p>
  </header>;
}
