import { createJobsClient } from "@plannearby/api-client";
import { submitSupportRoute } from "@plannearby/api-contract";
import { createWebTranslator } from "@plannearby/i18n/web";
import { useMemo, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { localizedPath } from "../../entry/public-paths";
import { BrandLockup } from "../../public/brand";
import { ActionLink, Button, Card, Dialog, ErrorState, Glyph, LoadingState, Page, TextField } from "../../ui";
import "../auth/styles.css";
import { Frame } from "../now/common";
import { useSession } from "../session";
import { usePendingOperation } from "../session/pending-operation";
import { supportIntent } from "../session/pending-storage";
import { RoleChooser, RoleGuide, roleFromHash } from "./guide";
import "./styles.css";

export function Help() {
  const { bootstrap, locale, reload, status } = useSession();
  const { t } = createWebTranslator(locale);
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const role = roleFromHash(hash) ?? bootstrap?.activeContext?.role ?? "customer";
  const page = { width: "wide" as const, title: t("web.portal.help.title"), header: <header className="bb-night help-hero">
      <div>
        <h1>{t("web.portal.help.title")}</h1>
        <p className="help-lead">{t("web.portal.help.guide.intro")}</p>
      </div>
      <RoleChooser t={t} role={role} onChoose={next => navigate({ search, hash: next }, { replace: true, preventScrollReset: true })} />
    </header> };
  const content = <div className="help-page">
    <RoleGuide t={t} role={role} />
    <section aria-labelledby="help-support" className="help-columns help-support">
      <div className="help-aside">
        <h2 id="help-support" className="text-page-title">{t("web.portal.help.account")}</h2>
        <p>{t("web.portal.help.accountDetail")}</p>
        <div>
          <h3 className="text-label">{t("web.portal.help.newLink")}</h3>
          <p className="text-supporting text-muted">{t("web.portal.help.newLinkDetail")}</p>
        </div>
      </div>
      {status === "loading" ? <LoadingState label={t("web.portal.auth.loading")} /> : status === "error"
        ? <ErrorState title={t("web.portal.auth.unavailable")} retryLabel={t("web.portal.auth.retry")} onRetry={reload} />
        : <SupportForm key={bootstrap ? `${bootstrap.sessionId}:${bootstrap.activeContext?.contextId ?? ""}` : "anonymous"} />}
    </section>
  </div>;
  // Signed in, Help is one of the account's pages and keeps the portal's navigation; signed out it stands alone.
  if (bootstrap) return <Frame current="help" {...page}>{content}</Frame>;
  return <div className="auth-page">
    <header className="auth-topbar">
      <div className="auth-topbar-inner help-topbar">
        <BrandLockup to={localizedPath(locale, "/")} />
        <ActionLink variant="text" className="help-back" to="/portal/sign-in">{t("web.portal.help.backSignIn")}</ActionLink>
      </div>
    </header>
    <main id="main" className="help-shell"><Page {...page}>{content}</Page></main>
  </div>;
}

function SupportForm() {
  const { api, bootstrap, locale } = useSession();
  const { t } = createWebTranslator(locale);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [emailInvalid, setEmailInvalid] = useState(false);
  const [resending, setResending] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const { submitSupport } = useMemo(() => createJobsClient(api), [api]);
  const command = usePendingOperation(supportIntent, submitSupport, receipt => {
    setMessage("");
    setEmail("");
    setReference(receipt.reference);
  }, undefined, { replay: true, allowAnonymous: true });
  const busy = command.state === "sending";
  const locked = busy || command.replacement !== null;
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const replyEmail = email.trim();
    const parsed = submitSupportRoute.input.safeParse({ body: {
      operationId: command.pending?.operationId ?? crypto.randomUUID(),
      payload: { kind: "access", message, ...(replyEmail ? { replyEmail } : {}) },
    } });
    setEmailInvalid(!parsed.success);
    if (!parsed.success) {
      event.currentTarget.querySelector<HTMLInputElement>("input[type=email]")?.focus();
      return;
    }
    setResending(command.canResend);
    if (command.canResend) command.resend(parsed.data.body);
    else command.start(parsed.data.body);
  }

  return <Card>
    {reference ? <div role="status" className="flex items-start gap-3">
      <span className="bb-stamp-icon flex-none"><Glyph name="check" /></span>
      <div className="space-y-1">
        <p className="text-section-title">{t("web.portal.help.sent")}</p>
        <p>{t("web.portal.help.reference")}: <bdi dir="ltr">{reference}</bdi></p>
      </div>
    </div> : <form onSubmit={send} noValidate aria-labelledby="help-contact" className="space-y-5">
      <h3 id="help-contact" className="text-section-title">{t("web.portal.help.contact")}</h3>
      <label className="bb-field">
        <span className="text-label">{t("web.portal.help.message")}</span>
        <textarea className="bb-input" dir="auto" rows={5} maxLength={2000} value={message} readOnly={locked}
          onChange={event => setMessage(event.target.value)} />
      </label>
      <div className="help-email">
        <TextField label={t("web.portal.help.email")} type="email" autoComplete="email" dir="ltr" value={email} readOnly={locked}
          hint={bootstrap ? t("web.portal.help.emailHintAccount") : t("web.portal.help.emailHint")}
          error={emailInvalid ? t("web.portal.help.emailInvalid") : undefined}
          onChange={event => { setEmail(event.target.value); setEmailInvalid(false); }} />
      </div>
      {!emailInvalid && command.state === "failed" && <p role="alert" className="text-critical-ink">{t("web.portal.help.unavailable")}</p>}
      {command.canResend && !busy && <p role="status">{t("web.portal.help.uncertain")}</p>}
      <div className="help-send">
        <Button type="submit" pending={busy} disabled={locked || !message.trim()}>
          {(busy ? resending : command.canResend) ? t("web.portal.help.sendAgain") : t("web.portal.help.send")}
        </Button>
        <p className="text-supporting text-muted">{bootstrap ? t("web.portal.help.privacyAccount") : t("web.portal.help.privacy")}</p>
      </div>
    </form>}
    <Dialog open={command.replacement !== null} onOpenChange={open => { if (!open) command.replacement?.dismiss(); }}
      title={t("web.portal.help.sendChanged")} description={t("web.portal.help.sendChangedDetail")} closeLabel={t("web.portal.work.close")}
      footer={<Button onClick={command.replacement?.confirm}>{t("web.portal.ps.confirm")}</Button>}>{null}</Dialog>
  </Card>;
}
