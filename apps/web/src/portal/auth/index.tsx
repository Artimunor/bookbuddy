import { emailStartRoute, type AccountSettingsPatch, type EmailAttempt, type SessionBootstrap } from "@plannearby/api-contract";
import { enabledLocales, type LocaleTag } from "@plannearby/i18n/locales";
import { createWebTranslator } from "@plannearby/i18n/web";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { localizedPath } from "../../entry/public-paths";
import { BrandLockup } from "../../public/brand";
import { ActionLink, Button, Card, CodeField, Dock, Select, SwitchRow, TextField, TwoClock } from "../../ui";
import { usePortalAuth, useSession } from "../session";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { formatPortalClock, formatViewerTime } from "../time";
import { authDraft, initialSetupClocks, sanitizeNextTarget, type Device } from "./flow";
import "./styles.css";

const deviceId = (() => {
  const fresh = crypto.randomUUID();
  try {
    const stored = localStorage.getItem("plannearby.otp-device-id.v1");
    if (stored && /^[a-z0-9-]{36}$/i.test(stored)) return stored;
    localStorage.setItem("plannearby.otp-device-id.v1", fresh);
  } catch { /* Storage may be unavailable; the ID is not a credential. */ }
  return fresh;
})();
function attemptToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
function useDestination() {
  const [params] = useSearchParams();
  const next = sanitizeNextTarget(params.get("next"));
  return { next, query: `?next=${encodeURIComponent(next)}` };
}
function useClock(deadline: number, offset = 0) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (deadline <= Date.now() + offset) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current + offset >= deadline) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deadline, offset]);
  return Math.max(0, deadline - now - offset);
}
function useOffline() {
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  return offline;
}

function Frame({ step, children }: { step: 1 | 2 | 3; children: ReactNode }) {
  const { locale, setGuestLocale, bootstrap } = useSession();
  const { t } = createWebTranslator(locale);
  const steps = [
    { num: 1, label: t("web.portal.auth.step1") },
    { num: 2, label: t("web.portal.auth.step2") },
    { num: 3, label: t("web.portal.auth.step3") },
  ] as const;

  return (
    <div className="auth-page">
      <header className="auth-topbar">
        <div className="auth-topbar-inner">
          <BrandLockup to={localizedPath(locale, "/")} />
          <div className="auth-topbar-links">
            <Link to={localizedPath(locale, "/")} className="auth-topbar-link">
              {t("web.portal.auth.backToSite")}
            </Link>
            <Link to={localizedPath(locale, "/deck")} className="auth-topbar-link">
              {t("web.portal.auth.viewDeck")}
            </Link>
            {!bootstrap && (
              <div className="pn-locale-switch" role="group" aria-label={t("web.public.nav.language")}>
                {enabledLocales.map((entry) => {
                  const active = entry.tag === locale;
                  const shortLabel = entry.tag === "pt-PT" ? "PT" : "EN";
                  return (
                    <button
                      key={entry.tag}
                      type="button"
                      lang={entry.tag}
                      aria-pressed={active}
                      className={`pn-locale-pill${active ? " is-active" : ""}`}
                      onClick={() => setGuestLocale(entry.tag as LocaleTag)}
                    >
                      {shortLabel}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </header>

      <main id="main" className="auth-shell">
        <div className="auth-grid">
          <aside className="auth-aside">
            <div className="space-y-4">
              <span className="pn-eyebrow pn-eyebrow--night">
                <span className="pn-live-dot" aria-hidden="true" />
                {t("web.portal.auth.eyebrow")}
              </span>
              <p className="auth-aside-title">{t("web.portal.auth.asideTitle")}</p>
              <p className="auth-aside-lead">{t("web.portal.auth.asideLead")}</p>

              <ol className="auth-steps" aria-label={t("web.portal.auth.modeLabel")}>
                {steps.map((item) => {
                  const state = item.num < step ? "done" : item.num === step ? "current" : "next";
                  return (
                    <li key={item.num} className="auth-step" data-state={state} aria-current={state === "current" ? "step" : undefined}>
                      <span className="auth-step-num">0{item.num}</span>
                      <span>{item.label}</span>
                    </li>
                  );
                })}
              </ol>
            </div>

            <ul className="auth-aside-list">
              <li>{t("web.portal.auth.asideBullet1")}</li>
              <li>{t("web.portal.auth.asideBullet2")}</li>
              <li>{t("web.portal.auth.asideBullet3")}</li>
            </ul>
          </aside>

          <section className="auth-panel">{children}</section>
        </div>
      </main>
    </div>
  );
}

function viewerTime(locale: string, at: number) { return formatViewerTime(at, locale); }
function unknown(error: { code: string; delivery?: string }) {
  return error.delivery === "unknown" || error.code === "INTERNAL_ERROR";
}

function EmailAuthForm({ mode }: { mode: "sign-in" | "register" }) {
  const { locale, status, bootstrap, signOut, signOutStatus } = useSession();
  const authClient = usePortalAuth();
  const offline = useOffline();
  const { t } = createWebTranslator(locale);
  const navigate = useNavigate();
  const { next, query } = useDestination();
  const [email, setEmail] = useState(authDraft.email);
  const [displayName, setDisplayName] = useState(authDraft.displayName);
  const [error, setError] = useState<"invalid" | "uncertain" | "unavailable" | null>(null);
  const [retryAt, setRetryAt] = useState(0);
  const remaining = useClock(retryAt);
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ attemptId: string; device: Device } | null>(null);
  const inFlight = useRef(false);

  const isRegister = mode === "register";

  async function send(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || remaining || offline || status === "loading") return;
    inFlight.current = true; setBusy(true);
    try {
      if (pending.current) {
        const result = await authClient.status(pending.current.attemptId);
        if (result.ok && result.data.state !== "invalidated" && result.data.state !== "consumed") {
          authDraft.challenge = { device: pending.current.device, attempt: result.data, offset: result.meta.serverTime - Date.now() };
          pending.current = null; navigate(`/portal/verify${query}`);
        } else if (!result.ok && result.error.code === "NOT_FOUND" || result.ok) { pending.current = null; setError("unavailable"); }
        return;
      }
      const parsed = emailStartRoute.input.shape.body.shape.email.safeParse(email);
      if (!parsed.success) { setError("invalid"); return; }
      const device: Device = { email: parsed.data, deviceId, transport: "web" };
      const attemptId = attemptToken();
      const result = await authClient.start({ ...device, attemptId });
      if (result.ok) {
        authDraft.challenge = { device, attempt: result.data, offset: result.meta.serverTime - Date.now() };
        authDraft.email = email;
        if (isRegister && displayName.trim()) authDraft.displayName = displayName.trim();
        navigate(`/portal/verify${query}`);
      } else if (unknown(result.error)) { pending.current = { device, attemptId }; setError("uncertain"); }
      else if (result.error.code === "RATE_LIMITED" && result.error.retryAt) { setRetryAt(result.error.retryAt); setError(null); }
      else if (result.error.code === "VALIDATION_FAILED") setError("invalid");
      else setError("unavailable");
    } finally { inFlight.current = false; setBusy(false); }
  }

  if (status === "authenticated" && bootstrap) {
    const identity = bootstrap.account.displayName || bootstrap.account.email;
    return (
      <Frame step={1}>
        <h1>{t("web.portal.auth.alreadySignedInTitle")}</h1>
        <p className="text-muted">{t("web.portal.auth.alreadySignedInAs", { identity })}</p>
        <div className="flex flex-wrap gap-3 pt-2">
          <ActionLink to={bootstrap.setup === "required" ? `/portal/setup${query}` : next}>
            {t("web.portal.auth.openWorkspace")}
          </ActionLink>
          <Button variant="secondary" pending={signOutStatus === "sending"} onClick={signOut}>
            {t("web.portal.auth.signOut")}
          </Button>
        </div>
        {signOutStatus === "failed" && <p role="alert">{t("web.portal.auth.signOutFailed")}</p>}
      </Frame>
    );
  }

  return (
    <Frame step={1}>
      <nav className="auth-mode-tabs" aria-label={t("web.portal.auth.modeLabel")}>
        <Link to={`/portal/sign-in${query}`} className="auth-mode-tab" aria-current={!isRegister ? "page" : undefined}>
          {t("web.portal.auth.tabSignIn")}
        </Link>
        <Link to={`/portal/register${query}`} className="auth-mode-tab" aria-current={isRegister ? "page" : undefined}>
          {t("web.portal.auth.tabRegister")}
        </Link>
      </nav>

      <div className="space-y-1.5">
        <h1>{isRegister ? t("web.portal.auth.registerHeading") : t("web.portal.auth.signInHeading")}</h1>
        <p className="text-supporting text-muted">
          {isRegister ? t("web.portal.auth.registerLead") : t("web.portal.auth.signInLead")}
        </p>
      </div>

      <form onSubmit={send} noValidate aria-label={t("web.portal.auth.emailTitle")}>
        {isRegister && (
          <TextField
            label={t("web.portal.auth.registerNameOptional")}
            hint={t("web.portal.auth.registerNameHint")}
            type="text"
            autoComplete="name"
            maxLength={100}
            value={displayName}
            readOnly={!!pending.current}
            onChange={(event) => { setDisplayName(event.target.value); authDraft.displayName = event.target.value; }}
          />
        )}

        <TextField
          label={t("web.portal.auth.email")}
          hint={t("web.portal.auth.emailHint")}
          error={error === "invalid" ? t("web.portal.auth.invalidEmail") : undefined}
          type="email"
          autoComplete="email"
          dir="ltr"
          value={email}
          readOnly={!!pending.current}
          onChange={(event) => { setEmail(event.target.value); authDraft.email = event.target.value; setError(null); }}
        />

        <Card>{t("web.portal.auth.roles")}</Card>
        {offline && <p role="status">{t("web.portal.auth.offline")}</p>}
        {remaining > 0 && <p role="status">{t("web.portal.auth.rate", { time: viewerTime(locale, retryAt) })}</p>}
        {error === "uncertain" && <p role="alert">{t("web.portal.auth.uncertain")}</p>}
        {error === "unavailable" && <p role="alert">{t("web.portal.auth.unavailable")}</p>}

        <Dock
          primary={{
            type: "submit",
            label: pending.current
              ? t("web.portal.auth.check")
              : isRegister
                ? t("web.portal.auth.registerSubmit")
                : t("web.portal.auth.send"),
            disabled: busy || offline || remaining > 0 || status === "loading",
          }}
          secondary={{ to: `/portal/help${query}`, label: t("web.portal.auth.help") }}
        />
      </form>

      <div className="auth-footer-switch">
        <Link to={isRegister ? `/portal/sign-in${query}` : `/portal/register${query}`}>
          {isRegister ? t("web.portal.auth.switchToSignIn") : t("web.portal.auth.switchToRegister")}
        </Link>
        <Link to={localizedPath(locale, "/help")}>{t("web.public.nav.help")}</Link>
      </div>
    </Frame>
  );
}

export function SignIn() {
  return <EmailAuthForm mode="sign-in" />;
}

export function Register() {
  return <EmailAuthForm mode="register" />;
}

type Pending = { kind: "verify"; operationId: string; code: string } | { kind: "resend" };
export function Verify() {
  const { locale, acceptBootstrap } = useSession();
  const authClient = usePortalAuth();
  const offline = useOffline();
  const { t } = createWebTranslator(locale);
  const navigate = useNavigate();
  const { next, query } = useDestination();
  const [flow, setFlow] = useState(authDraft.challenge);
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState<number | null>(null);
  const [issue, setIssue] = useState<"uncertain" | "unavailable" | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<Pending | null>(null);
  const inFlight = useRef(false);
  const field = useRef<HTMLDivElement>(null);
  const left = useClock(flow?.attempt.resendAt ?? 0, flow?.offset);
  const lockLeft = useClock(flow?.attempt.retryAt ?? 0, flow?.offset);
  const expires = useClock(flow?.attempt.expiresAt ?? 0, flow?.offset);
  useEffect(() => {
    if (wrong !== null && !busy) field.current?.querySelector("input")?.focus();
  }, [wrong, busy]);
  if (!flow) return <Navigate replace to={`/portal/sign-in${query}`} />;
  const current = flow;
  const locked = current.attempt.state === "locked" && lockLeft > 0;
  const expired = !expires || current.attempt.state === "expired";
  function adopt(attempt: EmailAttempt, serverTime: number) {
    const nextFlow = { ...current, attempt, offset: serverTime - Date.now() };
    authDraft.challenge = nextFlow; setFlow(nextFlow);
  }
  async function run(action: "verify" | "resend" | "check") {
    if (inFlight.current || offline || action !== "check" && pending.current || action === "check" && !pending.current) return;
    inFlight.current = true; setBusy(true);
    try {
      if (pending.current?.kind === "resend" || action === "resend" && current.attempt.state === "locked" && !lockLeft) {
        const result = await authClient.status(current.attempt.attemptId);
        if (result.ok) { pending.current = null; adopt(result.data, result.meta.serverTime); setIssue(null); setCode(""); setWrong(null); }
        else setIssue("uncertain");
        return;
      }
      if (action === "resend") {
        if (left || locked) return;
        const result = await authClient.resend(current.attempt.attemptId, { operationId: crypto.randomUUID(), expectedRevision: current.attempt.generation, payload: current.device });
        if (result.ok) { adopt(result.data, result.meta.serverTime); setCode(""); setWrong(null); setIssue(null); }
        else if (result.error.code === "RATE_LIMITED" && result.error.retryAt) adopt({ ...current.attempt, resendAt: result.error.retryAt }, Date.now() + current.offset);
        else if (unknown(result.error) || result.error.code === "CONFLICT") { pending.current = { kind: "resend" }; setIssue("uncertain"); }
        else setIssue("unavailable");
        return;
      }
      const proof = pending.current?.kind === "verify" ? pending.current : { kind: "verify" as const, operationId: crypto.randomUUID(), code };
      if (!/^\d{6}$/.test(proof.code) || (!pending.current && (locked || expired))) return;
      const result = await authClient.verify(current.attempt.attemptId, { operationId: proof.operationId, payload: { ...current.device, code: proof.code } });
      if (result.ok) {
        pending.current = null; setIssue(null);
        if (result.data.status === "verified") {
          authDraft.challenge = null;
          if (acceptBootstrap(result.data.session)) navigate(result.data.session.setup === "required" ? `/portal/setup${query}` : next, { replace: true });
        } else if (result.data.status === "wrong_code") { setCode(""); setWrong(result.data.triesLeft); }
        else { setCode(""); adopt({ ...current.attempt, state: "expired" }, Date.now() + current.offset); }
      } else if (result.error.code === "RATE_LIMITED" && result.error.retryAt) {
        pending.current = null; setCode(""); adopt({ ...current.attempt, state: "locked", retryAt: result.error.retryAt }, Date.now() + current.offset);
      } else if (unknown(result.error) || pending.current && result.error.code === "UNAVAILABLE") { pending.current = proof; setIssue("uncertain"); }
      else { pending.current = null; setIssue("unavailable"); }
    } finally { inFlight.current = false; setBusy(false); }
  }
  return <Frame step={2}><form className="flex flex-1 flex-col gap-4" onSubmit={(event) => { event.preventDefault(); if (!busy && !offline && !locked && !expired && !pending.current && code.length === 6) void run("verify"); }}>
    <h1>{t("web.portal.auth.verifyTitle")}</h1>
    <p className="text-muted">{t("web.portal.auth.sentTo", { email: current.device.email })}</p>
    <span className="auth-email-pill" dir="ltr">{current.device.email}</span>
    {locked ? <><div className="auth-critical" role="alert">{t("web.portal.auth.locked", { time: viewerTime(locale, current.attempt.retryAt!) })}</div><Card>{t("web.portal.auth.unchanged")}</Card></> : <>
      <div ref={field} aria-live="polite"><CodeField label={t("web.portal.auth.code")} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
        error={wrong !== null ? t("web.portal.auth.wrong", { count: wrong }) : expired ? t("web.portal.auth.expired") : undefined} disabled={busy || !!pending.current || expired} /></div>
      <p className="text-supporting text-muted">{left > 0 ? t("web.portal.auth.resendIn", { seconds: Math.ceil(left / 1000) }) : t("web.portal.auth.spam")}</p>
      <Button variant="text" className="self-start" disabled={busy || offline || left > 0 || !!pending.current} onClick={() => void run("resend")}>{t("web.portal.auth.resend")}</Button>
    </>}
    {issue && <p role="alert">{issue === "uncertain" ? t("web.portal.auth.uncertain") : t("web.portal.auth.unavailable")}</p>}
    {offline && <p role="status">{t("web.portal.auth.offline")}</p>}
    <div className="auth-footer-switch">
      <Link to={`/portal/sign-in${query}`} onClick={() => { authDraft.challenge = null; }}>{t("web.portal.auth.changeEmail")}</Link>
      <Link to={`/portal/help${query}`}>{t("web.portal.auth.help")}</Link>
    </div>
    {pending.current ? <Dock primary={{ label:t("web.portal.auth.check"), disabled:busy || offline, onClick:()=>void run("check") }} />
      : locked || current.attempt.state === "locked" ? <Dock primary={{ label:t("web.portal.auth.resend"), disabled:busy || offline || locked, onClick:()=>void run("resend") }} />
        : <Dock context={code.length !== 6 && !expired ? t("web.portal.auth.enterSix") : undefined}
          primary={{ label:t("web.portal.auth.verify"), type:"submit", disabled:busy || offline || expired || code.length !== 6 }} />}
  </form></Frame>;
}

const readingLanguages = ["en", "es", "de", "ro", "ar", "pt-PT"] as const;
export function Setup() {
  const { bootstrap, status, locale, acceptBootstrap, reload } = useSession();
  const { t } = createWebTranslator(locale);
  const { next, query } = useDestination();
  if (status === "loading") return <Frame step={3}><p role="status">{t("web.portal.auth.loading")}</p></Frame>;
  if (status === "error") return <Frame step={3}><p role="alert">{t("web.portal.auth.unavailable")}</p><Button onClick={reload}>{t("web.portal.auth.retry")}</Button></Frame>;
  if (!bootstrap) return <Navigate replace to={`/portal/sign-in${query}`} />;
  if (bootstrap.setup === "complete") return <Navigate replace to={next} />;
  return <SetupForm key={bootstrap.sessionId} session={bootstrap} next={next} accept={acceptBootstrap} locale={locale} />;
}
function SetupForm({ session, next, accept, locale }: { session: SessionBootstrap; next: string; accept: (value: SessionBootstrap) => boolean; locale: "en" | "pt-PT" }) {
  const { t } = createWebTranslator(locale);
  const navigate = useNavigate();
  const offline = useOffline();
  const viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const initialLanguage = typeof navigator === "undefined" ? "" : navigator.language;
  const matched = readingLanguages.find((tag) => tag.toLowerCase() === initialLanguage.toLowerCase() || tag.split("-")[0] === initialLanguage.split("-")[0]);
  const [name, setName] = useState(session.account.displayName ?? authDraft.displayName ?? "");
  const [reading, setReading] = useState(session.preferences.readingLocale ?? matched ?? "");
  const [clocks, setClocks] = useState(() => initialSetupClocks(viewerZone));
  const authClient = usePortalAuth();
  const { reload } = useSession();
  const command = usePendingOperation("setup",
    (body: { operationId: string; expectedRevision: number; payload: AccountSettingsPatch }) => authClient.patchSettings(body),
    result => {
      authDraft.displayName = "";
      if (accept(result)) navigate(next, { replace: true });
    }, undefined, { onCommitted: reload });
  const checking = command.state === "checking";
  const busy = command.state === "sending";
  function save(event: FormEvent) {
    event.preventDefault();
    if (offline || busy) return;
    if (checking) { command.check(); return; }
    if (!name.trim()) return;
    command.start({ operationId: crypto.randomUUID(), expectedRevision: session.preferences.revision,
      payload: { displayName: name.trim(), readingLocale: reading || null, ...clocks, displayZone: clocks.twoClock ? viewerZone ?? null : null } });
  }
  const example = formatPortalClock(Date.UTC(2026, 10, 24, 8), "Europe/Madrid", locale, clocks.twoClock ? viewerZone : undefined, Date.UTC(2026, 10, 24, 9));
  const names = new Intl.DisplayNames([locale], { type: "language" });
  return <Frame step={3}><h1>{t("web.portal.auth.setupTitle")}</h1><form onSubmit={save}>
    <TextField label={t("web.portal.auth.name")} hint={t("web.portal.auth.nameHint")} value={name} maxLength={100} readOnly={checking || busy} onChange={(event) => setName(event.target.value)} />
    <Select label={t("web.portal.auth.reading")} hint={t("web.portal.auth.originalHint")} value={reading} disabled={checking || busy} onChange={(event) => setReading(event.target.value)}>
      <option value="">{t("web.portal.auth.original")}</option>{readingLanguages.map((tag) => <option key={tag} value={tag}>{names.of(tag)}</option>)}
    </Select>
    <Card><div className="space-y-3">
      <SwitchRow label={t("web.portal.auth.twoClock")} checked={clocks.twoClock} disabled={checking || busy} onCheckedChange={twoClock => setClocks(old => ({ ...old, twoClock }))} />
      <SwitchRow label={t("web.portal.auth.shareDisplayZone")} checked={clocks.shareDisplayZone} disabled={checking || busy} onCheckedChange={shareDisplayZone => setClocks(old => ({ ...old, shareDisplayZone }))} />
      {example && <TwoClock {...example} />}
    </div></Card>
    <p className="text-supporting text-muted">{t("web.portal.auth.permissions")}</p>{offline && <p role="status">{t("web.portal.auth.offline")}</p>}
    {checking && <p role="status">{t("web.portal.auth.uncertain")}</p>}{command.state === "failed" && <p role="alert">{t("web.portal.auth.notSaved")}</p>}
    <PendingReceiptNotice state={command.state} />
    <Dock primary={{ type:"submit", label:checking ? t("web.portal.auth.check") : t("web.portal.auth.continue"), disabled:busy || offline || (!checking && !name.trim()) }} />
  </form></Frame>;
}
