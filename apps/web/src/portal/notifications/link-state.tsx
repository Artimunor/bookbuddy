import type { InvitationOpening } from "@plannearby/api-contract";
import type { ReactNode } from "react";
import { ActionLink, Glyph, type GlyphName } from "../../ui";
import { SignOutControl, usePortal, type T } from "../now/common";
import "./styles.css";

type LinkStateProps = { glyph: GlyphName; tone?: "success" | "problem"; title: string; detail?: ReactNode; children?: ReactNode };

/** A page whose whole message is what became of a link, so the message itself is the h1. Pass it as the page's `header`. */
export function LinkState({ glyph, tone, title, detail, children }: LinkStateProps) {
  return <header className="link-state" data-tone={tone}>
    <span className="bb-empty-icon"><Glyph name={glyph} /></span>
    <div role={tone === "problem" ? "alert" : "status"}>
      <h1 className="text-page-title">{title}</h1>
      {detail && <p className="link-state-detail" dir="auto">{detail}</p>}
    </div>
    {children && <div className="link-state-actions">{children}</div>}
  </header>;
}

export type LinkProblem = Extract<InvitationOpening, { status: "unavailable" }>["reason"];

export function linkProblemTitle(t: T, reason: LinkProblem) {
  switch (reason) {
    case "expired": return t("web.portal.ps.invitationExpired");
    case "wrong_account": return t("web.portal.ps.invitationWrongAccount");
    case "unavailable": case "removed": return t("web.portal.ps.linkUnavailable");
  }
}

export function LinkProblemState({ reason }: { reason: LinkProblem }) {
  const { t, account } = usePortal();
  return <LinkState glyph={reason === "expired" ? "clock" : "alert"} tone="problem" title={linkProblemTitle(t, reason)}
    detail={reason === "wrong_account" ? undefined : t("web.portal.help.newLinkDetail")}>
    <StartPage />
    {reason === "wrong_account" && <SignOutControl />}
    {/* The server does not tell a link for someone else from an unknown one, so the account in use is worth a look. */}
    {reason !== "expired" && account && <p className="link-state-account">{t("web.portal.auth.alreadySignedInAs", { identity: account.email })}</p>}
  </LinkState>;
}

export function StartPage() {
  const { t } = usePortal();
  return <ActionLink to="/portal/now">{t("web.portal.ps.startPage")}</ActionLink>;
}
