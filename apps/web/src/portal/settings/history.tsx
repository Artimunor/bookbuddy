import { createHistoryController, type HistoryController, type HistoryProblem, type HistoryState } from "@plannearby/api-client";
import { HISTORY_GROUPS, historyGroupLimit, type AccountHistory, type HistoryGroup } from "@plannearby/api-contract";
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, Card, CodeField, EmptyState, ErrorState, LoadingState, Section, StatusBanner, SwitchRow } from "../../ui";
import { attemptToken, deviceId } from "../auth/flow";
import { useClock } from "../clock";
import { Frame, usePortal, type T } from "../now/common";
import { useOffline } from "../offline";
import { usePortalAuth } from "../session";
import { readRequestDraft, requestDraftKey, type RequestDraft } from "../session/draft-storage";
import { pendingOperationKey, readPendingOperation } from "../session/pending-storage";
import { clockText, portalClock } from "../time";
import "./styles.css";

function groupCopy(t: T): Record<HistoryGroup, { label: string; detail: string }> {
  return {
    places: { label: t("shared.history.places"), detail: t("shared.history.placesDetail") },
    notices: { label: t("shared.history.notices"), detail: t("shared.history.noticesDetail") },
    posts: { label: t("shared.history.posts"), detail: t("shared.history.postsDetail") },
    uploads: { label: t("shared.history.uploads"), detail: t("shared.history.uploadsDetail") },
    availability: { label: t("shared.history.availability"), detail: t("shared.history.availabilityDetail") },
    live_location: { label: t("shared.history.liveLocation"), detail: t("shared.history.liveLocationDetail") },
    check_in_locations: {
      label: t("shared.history.checkInLocations"), detail: `${t("shared.history.checkInLocationsDetail")} ${t("web.portal.history.savedLocations")}`,
    },
  };
}

/** What the request being written in this tab, or sent from it without an answer, would lose. Both belong to the active role alone. */
export function groupsNeeded({ groups }: AccountHistory, draft: Pick<RequestDraft, "placeId" | "media"> | null, sentPlaceId?: string): HistoryGroup[] {
  const needed: HistoryGroup[] = [];
  if (groups.places.some((id) => id === draft?.placeId || id === sentPlaceId)) needed.push("places");
  if (draft?.media.some(({ id }) => groups.uploads.includes(id))) needed.push("uploads");
  return needed;
}

function Names({ history, group, locale }: { history: AccountHistory; group: HistoryGroup; locale: string }) {
  const { compare } = new Intl.Collator(locale, { numeric: true });
  const named = history.groups[group].flatMap((id) => history.names[id] === undefined ? [] : [{ id, name: history.names[id] }]);
  if (!named.length) return null;
  // Every name, however many: the count alone does not tell a person what goes.
  return <ul className="mb-3 mt-1 list-disc columns-2xs gap-6 ps-5 text-supporting">
    {named.sort((a, b) => compare(a.name, b.name)).map(({ id, name }) => <li key={id} className="break-inside-avoid"><bdi>{name}</bdi></li>)}
  </ul>;
}

export function DeleteHistory() {
  const { bootstrap, activeContext, markUnauthenticated, t, locale } = usePortal();
  const client = usePortalAuth();
  const offline = useOffline();
  const [controller] = useState(() => createHistoryController({
    client, device: { email: bootstrap?.account.email ?? "", deviceId, transport: "web" },
    newOperationId: () => crypto.randomUUID(), newAttemptId: attemptToken, onUnauthenticated: markUnauthenticated,
  }));
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  const { history, step, problem, busy } = state;
  useEffect(() => { if (!offline && !controller.getState().history) void controller.load(); }, [controller, offline]);

  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step]);

  if (!bootstrap) return null;
  const identity = `${bootstrap.sessionId}:${activeContext?.contextId ?? ""}`;
  const draftKey = requestDraftKey(identity), sentKey = pendingOperationKey(identity, "submit-request");
  const props = { controller, state, offline, t, locale };
  return <Frame current="settings" title={step === "code" ? t("shared.history.codeTitle") : t("shared.history.title")} headingRef={heading}
    back={{ to: "/portal/settings", label: t("shared.action.back") }}>
    {offline && <StatusBanner tone="attention" announce="polite" title={t("web.portal.auth.offline")} />}
    {!history && !offline && (problem && !busy
      ? <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => void controller.load()} />
      : <LoadingState label={t("web.portal.work.loading")} />)}
    {history && step === "choose" && <Choose {...props} history={history}
      needed={groupsNeeded(history, draftKey && readRequestDraft(draftKey, Date.now()), sentKey ? readPendingOperation(sentKey)?.placeId : undefined)}
      canHide={bootstrap.contexts.some(({ role }) => role === "customer" || role === "worker")} />}
    {history && step === "code" && <Confirm {...props} history={history} email={bootstrap.account.email} />}
    {history && step === "done" && <Done {...props} />}
  </Frame>;
}

type StepProps = { controller: HistoryController; state: HistoryState; offline: boolean; t: T; locale: string };

export function Choose({ controller, state, history, offline, needed, canHide, t, locale }: StepProps & {
  history: AccountHistory; needed: readonly HistoryGroup[]; canHide: boolean;
}) {
  const { chosen, busy, problem, visibilityProblem } = state;
  const groups = groupCopy(t);
  const number = new Intl.NumberFormat(locale);
  const filled = HISTORY_GROUPS.filter((group) => history.groups[group].length > 0);
  const limited = useClock(problem?.kind === "wait" ? problem.until ?? 0 : 0) > 0;
  const issue = codeIssue(t, locale, problem, limited);
  const { kept } = history;
  return <div className="history">
    {filled.length ? <Card>
      <p>{t("shared.history.intro")}</p>
      <div className="mt-3">
        {filled.map((group) => {
          const count = history.groups[group].length;
          const blocked = needed.includes(group);
          return <Fragment key={group}><SwitchRow label={`${groups[group].label} · ${number.format(count)}`}
            description={blocked ? group === "places" ? t("shared.history.placesNeeded") : t("shared.history.uploadsNeeded")
              : count >= historyGroupLimit ? `${groups[group].detail} ${t("shared.history.countLimit", { count })}` : groups[group].detail}
            checked={chosen.includes(group)} disabled={blocked || offline || busy !== null} onCheckedChange={(on) => controller.choose(group, on)} />
            <Names history={history} group={group} locale={locale} /></Fragment>;
        })}
      </div>
      <div className="history-action">
        <p className="text-label">{t("shared.history.final")}</p>
        {issue && <StatusBanner tone="critical" announce="assertive" title={issue} />}
        <Button pending={busy === "code"} disabled={!chosen.length || offline || limited || busy !== null && busy !== "code"}
          onClick={() => void controller.requestCode()}>{t("shared.history.sendCode")}</Button>
      </div>
    </Card> : <EmptyState glyph="check" title={t("shared.history.empty")} detail={t("shared.history.emptyDetail")} />}
    <div className="history-side">
      <Section title={t("shared.history.staysTitle")}>
        <p>{t("shared.history.staysBody")}</p>
        <ul className="text-supporting text-muted tabular-nums">
          {kept.jobs > 0 && <li>{t("shared.history.keptJobs", { count: kept.jobs })}</li>}
          {kept.attendance > 0 && <li>{t("shared.history.keptAttendance", { count: kept.attendance })}</li>}
          {kept.messages > 0 && <li>{t("shared.history.keptMessages", { count: kept.messages })}</li>}
          {kept.ratings > 0 && <li>{t("shared.history.keptRatings", { count: kept.ratings })}</li>}
        </ul>
      </Section>
      {canHide && <div className="history-hide">
        <SwitchRow label={t("shared.history.hide")} description={t("shared.history.hideDetail")} checked={history.hiddenBefore !== null}
          disabled={offline || busy !== null} onCheckedChange={(hidden) => void controller.setHidden(hidden)} />
        {history.hiddenBefore !== null && <p className="text-supporting">{t("shared.history.hiddenSince", {
          time: clockText(portalClock(history.hiddenBefore, null, locale)),
        })}</p>}
        {visibilityProblem && <StatusBanner tone="critical" announce="assertive" title={t("shared.history.hideFailed")} />}
      </div>}
    </div>
  </div>;
}

function codeIssue(t: T, locale: string, problem: HistoryProblem | null, limited: boolean): string | null {
  switch (problem?.kind) {
    case "failed": return t("shared.history.failed");
    case "unconfirmed": return problem.request === "code" ? t("shared.history.codeUnconfirmed") : t("shared.history.unconfirmed");
    case "code_unusable": return t("shared.history.codeUnusable");
    case "wait": {
      if (problem.until === null) return t("web.portal.auth.unavailable");
      if (!limited) return null;
      const time = portalClock(problem.until, null, locale, undefined, { show: "time" }).main.value;
      return problem.request === "code" ? t("web.portal.auth.rate", { time }) : t("web.portal.auth.locked", { time });
    }
    default: return null;
  }
}

export function Confirm({ controller, state, history, offline, email, t, locale }: StepProps & { history: AccountHistory; email: string }) {
  const { chosen, busy, code: sent, problem } = state;
  const [code, setCode] = useState("");
  const groups = groupCopy(t);
  const number = new Intl.NumberFormat(locale);
  const resendIn = useClock(sent?.resendAt ?? 0);
  const limited = useClock(problem?.kind === "wait" ? problem.until ?? 0 : 0) > 0;
  const expired = useClock(sent?.expiresAt ?? 0) === 0 || problem?.kind === "expired";
  const locked = problem?.kind === "wait" && problem.request === "deletion" && limited;
  const unconfirmed = problem?.kind === "unconfirmed" && problem.request === "deletion" || busy === "deletion";
  const wrong = problem?.kind === "wrong_code" ? problem.triesLeft : null;
  useEffect(() => { if (wrong !== null || expired) setCode(""); }, [wrong, expired]);
  const issue = codeIssue(t, locale, problem, limited);
  const usable = sent !== null && !expired && !locked;
  return <div className="history">
    <Card title={t("shared.history.goesTitle")}>
      <ul className="bb-rows history-goes">
        {chosen.map((group) => <li key={group}><p className="text-label">{groups[group].label} · {number.format(history.groups[group].length)}</p>
          <p className="text-supporting text-muted">{groups[group].detail}</p>
          <Names history={history} group={group} locale={locale} /></li>)}
      </ul>
      <div className="history-action">
        <p>{t("web.portal.auth.sentTo", { email })}</p>
        <div className="history-code">
          <CodeField label={t("web.portal.auth.code")} value={code} disabled={!usable || unconfirmed || busy !== null}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            error={wrong !== null ? t("web.portal.auth.wrong", { count: wrong }) : sent && expired ? t("web.portal.auth.expired") : undefined} />
          {!unconfirmed && <div className="bb-resend">
            <p className="text-supporting text-muted">{resendIn > 0 ? t("web.portal.auth.resendIn", { seconds: Math.ceil(resendIn / 1000) }) : t("web.portal.auth.spam")}</p>
            {resendIn <= 0 && <Button variant="text" pending={busy === "code"} disabled={offline || limited}
              onClick={() => { setCode(""); void controller.resend(); }}>{t("web.portal.auth.resend")}</Button>}
          </div>}
        </div>
        <p className="text-label">{t("shared.history.final")}</p>
        {issue && <StatusBanner tone="critical" announce="assertive" title={issue} />}
        <div className="flex flex-wrap gap-3">
          {problem?.kind === "unconfirmed" && problem.request === "deletion"
            ? <Button disabled={offline} onClick={() => void controller.retryDeletion()}>{t("web.portal.work.checkAgain")}</Button>
            : <>
              <Button variant="destructive" pending={busy === "deletion"} disabled={offline || !usable || code.length !== 6 || busy === "code"}
                onClick={() => void controller.confirm(code)}>{t("shared.history.delete")}</Button>
              <Button variant="text" disabled={busy !== null} onClick={controller.back}>{t("shared.history.change")}</Button>
            </>}
        </div>
      </div>
    </Card>
    <div className="history-side">
      <Section title={t("shared.history.staysTitle")}><p>{t("shared.history.staysBody")}</p></Section>
    </div>
  </div>;
}

function Done({ controller, state: { deleted }, t }: StepProps) {
  const groups = groupCopy(t);
  return <div className="history-done">
    <StatusBanner tone="success" announce="polite" title={t("shared.history.doneTitle")} detail={t("shared.history.doneBody")} />
    <ul className="bb-rows history-goes">{deleted.map((group) => <li key={group} className="text-label">{groups[group].label}</li>)}</ul>
    {deleted.includes("uploads") && <p>{t("shared.history.uploadsLater")}</p>}
    <p className="text-supporting text-muted">{t("shared.history.otherDevices")}</p>
    <div><Button onClick={controller.back}>{t("shared.action.close")}</Button></div>
  </div>;
}
