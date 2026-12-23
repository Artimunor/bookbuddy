import { HISTORY_GROUPS, historyGroupLimit } from "@plannearby/api-contract";
import type { AccountHistory, HistoryGroup } from "@plannearby/api-contract";
import type { HistoryState } from "@plannearby/api-client";
import { uuid } from "expo";
import { useFocusEffect, useRouter, type Href } from "expo-router";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { useApiAccess } from "../../api/provider";
import { useFormat, useLocale, useT } from "../../i18n";
import { useRepository, useNeededGroups } from "../../repository/hooks";
import type { NeededGroups } from "../../repository/history";
import type { SessionAccess } from "../../session/provider";
import { trips } from "../../system/trip/runtime";
import { Button, Card, CodeField, EmptyState, ListRow, Screen, StatusBanner, SwitchRow } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { emailDevice, newAttemptId, useAuthClient, useDeadline, viewerTime, type EmailDevice } from "../s-02/flow";
import { useAccountDetails } from "../s-06/account";
import { createPhoneHistory } from "./history";

type AuthClient = NonNullable<ReturnType<typeof useAuthClient>>;
type Contexts = NonNullable<SessionAccess["bootstrap"]>["contexts"];

export default function DeleteHistoryScreen() {
  const router = useRouter();
  const auth = useAuthClient();
  const { session, bootstrap, offline, loading, retry } = useAccountDetails();
  const [known, setKnown] = useState<{ device: EmailDevice; contexts: Contexts }>();
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const account = bootstrap?.account;
  const contexts = bootstrap?.contexts;
  // Kept once known: the account's details go away with the connection, the steps already taken here must not.
  useEffect(() => {
    if (!account || !contexts || known) return;
    let live = true;
    setFailed(false);
    void emailDevice(account.email).then((device) => { if (live) setKnown({ device, contexts }); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [account, contexts, known, tries]);
  const leave = () => router.canGoBack() ? router.back() : router.replace("/you" as Href);
  const onSavedLocations = () => router.push("/saved-locations" as Href);
  if (session && auth && known) {
    return <History key={session.sessionId} auth={auth} {...known} offline={offline} onLeave={leave} onSavedLocations={onSavedLocations} />;
  }
  return <DeleteHistoryView state={null} unavailable={failed || (!loading && !bootstrap)} offline={offline} email="" needed={null} canHide={false}
    onRetry={() => { retry(); setTries((count) => count + 1); }} onLeave={leave} onSavedLocations={onSavedLocations} />;
}

function History({ auth, device, contexts, offline, onLeave, onSavedLocations }: {
  auth: AuthClient; device: EmailDevice; contexts: Contexts; offline: boolean; onLeave: () => void; onSavedLocations: () => void;
}) {
  const repo = useRepository();
  const latestRepo = useRef(repo);
  useLayoutEffect(() => { latestRepo.current = repo; }, [repo]);
  const { isOffline } = useApiAccess();
  const [controller] = useState(() => createPhoneHistory({
    client: auth, device, newOperationId: uuid.v4, newAttemptId, stopSharing: trips.stop, repository: () => latestRepo.current,
    membershipIds: contexts.flatMap(({ membershipId }) => membershipId ?? []),
  }));
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  const { step, history, chosen } = state;
  const needed = useNeededGroups(history?.groups ?? null);
  const visitedLocations = useRef(false);

  useEffect(() => { if (!offline && !controller.getState().history) void controller.load(); }, [controller, offline]);
  useFocusEffect(useCallback(() => {
    // Locations deleted one by one there would still be counted here.
    if (visitedLocations.current && !isOffline()) { visitedLocations.current = false; void controller.load(); }
  }, [controller, isOffline]));
  useEffect(() => {
    if (step === "choose") for (const group of chosen) if (guarded(group) && needed?.[group]) controller.choose(group, false);
  }, [controller, step, needed, chosen]);

  return <DeleteHistoryView state={state} offline={offline} email={device.email} needed={needed}
    canHide={contexts.some(({ role }) => role === "customer" || role === "worker")}
    onChoose={controller.choose} onRetry={() => { void controller.load(); }} onRequestCode={() => { void controller.requestCode(); }}
    onResend={() => { void controller.resend(); }} onConfirm={(code) => { void controller.confirm(code); }}
    onCheckDeletion={() => { void controller.retryDeletion(); }} onStepBack={controller.back} onLeave={onLeave}
    onHide={(hidden) => { void controller.setHidden(hidden); }}
    onSavedLocations={() => { visitedLocations.current = true; onSavedLocations(); }} />;
}

export type DeleteHistoryViewProps = {
  /** Null while the account itself is not known yet. */
  state: HistoryState | null;
  unavailable?: boolean;
  offline: boolean;
  email: string;
  /** Null until this phone has looked. */
  needed: NeededGroups | null;
  canHide: boolean;
  initialCode?: string;
  onChoose?: (group: HistoryGroup, on: boolean) => void;
  onRequestCode?: () => void;
  onResend?: () => void;
  onConfirm?: (code: string) => void;
  onCheckDeletion?: () => void;
  onStepBack?: () => void;
  onHide?: (hidden: boolean) => void;
  onRetry: () => void;
  onLeave: () => void;
  onSavedLocations: () => void;
};

export function DeleteHistoryView(props: DeleteHistoryViewProps) {
  const t = useT();
  const { state, unavailable, offline, onRetry, onLeave, onStepBack } = props;
  const { space } = useBeaconTheme();
  const history = state?.history;
  const step = state?.step ?? "choose";
  // Until a lost answer is known there is nothing to go back and change.
  const stepsBack = step !== "choose" && !(state?.problem?.kind === "unconfirmed" && state.problem.request === "deletion");
  const failed = unavailable || (!history && !!state?.problem);
  // A new key per step starts each one at its top.
  return <Screen key={step} title={t("shared.history.title")} loading={!history && !offline && !failed}
    navigation={{ kind: "back", label: t("shared.action.back"), disabled: state?.busy === "deletion", onPress: stepsBack && onStepBack ? onStepBack : onLeave }}>
    {offline && <StatusBanner state="offline" label={t("mobile.auth.common.offline")} />}
    {!history && failed && !offline && <StatusBanner state="not-sent" label={t("mobile.auth.common.unavailable")} action={{ label: t("shared.action.retry"), onPress: onRetry }} />}
    {state && history && <View style={{ gap: space.grid[4] }}>
      {step === "choose" ? <Choose {...props} state={state} history={history} />
        : step === "code" ? <Confirm {...props} state={state} history={history} />
          : <Done {...props} state={state} history={history} />}
    </View>}
  </Screen>;
}

type StepProps = DeleteHistoryViewProps & { state: HistoryState; history: AccountHistory };

const guarded = (group: HistoryGroup): group is keyof NeededGroups => group === "places" || group === "uploads";

function useReasons(): Record<keyof NeededGroups, string> {
  const t = useT();
  return { places: t("shared.history.placesNeeded"), uploads: t("shared.history.uploadsNeeded") };
}

function useGroups(history: AccountHistory) {
  const t = useT();
  const { locale } = useLocale();
  const number = new Intl.NumberFormat(locale);
  const copy: Record<HistoryGroup, { label: string; detail: string }> = {
    places: { label: t("shared.history.places"), detail: t("shared.history.placesDetail") },
    notices: { label: t("shared.history.notices"), detail: t("shared.history.noticesDetail") },
    posts: { label: t("shared.history.posts"), detail: t("shared.history.postsDetail") },
    uploads: { label: t("shared.history.uploads"), detail: t("shared.history.uploadsDetail") },
    availability: { label: t("shared.history.availability"), detail: t("shared.history.availabilityDetail") },
    live_location: { label: t("shared.history.liveLocation"), detail: t("shared.history.liveLocationDetail") },
    check_in_locations: { label: t("shared.history.checkInLocations"), detail: t("shared.history.checkInLocationsDetail") },
  };
  return (group: HistoryGroup) => {
    const { length } = history.groups[group];
    const { label, detail } = copy[group];
    return { label, detail, counted: `${label}\u00a0·\u00a0${number.format(length)}`, limit: length >= historyGroupLimit ? t("shared.history.countLimit", { count: length }) : null };
  };
}

/** Every place or ad by its own name: a number does not tell a new home from one that is no longer used. */
const Names = memo(function Names({ history, group }: { history: AccountHistory; group: HistoryGroup }) {
  const named = history.groups[group].filter((id) => history.names[id]);
  const { space } = useBeaconTheme();
  return named.length > 0 && <View style={{ gap: space.grid[1], paddingVertical: space.grid[1] }}>
    {named.map((id) => <Copy key={id}>{`\u2068${history.names[id]}\u2069`}</Copy>)}
  </View>;
});

function Choose({ state, history, offline, needed, canHide, onChoose, onRequestCode, onHide, onSavedLocations }: StepProps) {
  const t = useT();
  const format = useFormat();
  const { color, space } = useBeaconTheme();
  const describe = useGroups(history);
  const reasons = useReasons();
  const { problem, busy, chosen, visibilityProblem } = state;
  const filled = HISTORY_GROUPS.filter((group) => history.groups[group].length > 0);
  const waitUntil = problem?.kind === "wait" ? problem.until : null;
  const waiting = useDeadline(waitUntil ?? 0) > 0;
  const issue = useCodeIssue(problem, waiting);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const hidden = history.hiddenBefore === null ? null : format.siteTime(history.hiddenBefore, zone);
  return <>
    <Copy>{t("shared.history.intro")}</Copy>
    {filled.length === 0 ? <EmptyState glyph="check" title={t("shared.history.empty")} description={t("shared.history.emptyDetail")} />
      : filled.map((group) => {
        const { detail, counted, limit } = describe(group);
        const reason = guarded(group) && needed?.[group] ? reasons[group] : null;
        return <Card dense key={group}>
          <SwitchRow label={counted} description={reason ?? (limit ? `${detail} ${limit}` : detail)} value={chosen.includes(group)}
            disabled={offline || busy !== null || (guarded(group) && needed?.[group] !== false)} onValueChange={(on) => onChoose?.(group, on)} />
          {(group === "places" || group === "posts") && <Names history={history} group={group} />}
        </Card>;
      })}
    <Stays history={history} />
    {filled.length > 0 && <View style={{ gap: space.grid[3] }}>
      <Copy variant="label">{t("shared.history.final")}</Copy>
      {issue && <StatusBanner state="not-sent" label={issue} />}
      <Button label={problem?.kind === "unconfirmed" ? t("mobile.auth.common.check") : t("shared.history.sendCode")} busy={busy === "code"}
        disabled={!chosen.length || waiting || busy !== null} disabledReason={offline ? t("mobile.auth.common.offline") : undefined}
        onPress={() => onRequestCode?.()} />
    </View>}
    <View style={{ borderTopWidth: 1, borderTopColor: color.separator, paddingTop: space.grid[5], marginTop: space.grid[3], gap: space.grid[4] }}>
      {canHide && <Card dense>
        <SwitchRow label={t("shared.history.hide")} description={t("shared.history.hideDetail")} value={history.hiddenBefore !== null}
          disabled={offline || busy !== null} onValueChange={(next) => onHide?.(next)} />
        {hidden?.kind === "available" && <Copy variant="supporting" style={{ color: color.muted }}>
          {t("shared.history.hiddenSince", { time: `${hidden.site.date} · ${hidden.site.time}` })}
        </Copy>}
        {visibilityProblem && <Copy accessibilityRole="alert">{t("shared.history.hideFailed")}</Copy>}
      </Card>}
      <Card dense><ListRow glyph="pin" label={t("mobile.savedLocations.title")} description={t("mobile.savedLocations.description")} onPress={onSavedLocations} /></Card>
    </View>
  </>;
}

function Stays({ history: { kept } }: { history: AccountHistory }) {
  const t = useT();
  const { color } = useBeaconTheme();
  const lines = [
    kept.jobs > 0 && t("shared.history.keptJobs", { count: kept.jobs }), kept.attendance > 0 && t("shared.history.keptAttendance", { count: kept.attendance }),
    kept.messages > 0 && t("shared.history.keptMessages", { count: kept.messages }), kept.ratings > 0 && t("shared.history.keptRatings", { count: kept.ratings }),
  ].filter((line) => line !== false);
  return <Card dense>
    <Copy variant="sectionTitle" accessibilityRole="header">{t("shared.history.staysTitle")}</Copy>
    <Copy variant="supporting" style={{ color: color.muted }}>{t("shared.history.staysBody")}</Copy>
    {lines.map((line) => <Copy key={line}>{line}</Copy>)}
  </Card>;
}

function useCodeIssue(problem: HistoryState["problem"], waiting: boolean): string | null {
  const t = useT();
  const { locale } = useLocale();
  switch (problem?.kind) {
    case "wait":
      if (problem.until === null) return t("mobile.auth.common.unavailable");
      if (problem.request === "code") return waiting ? t("mobile.auth.email.rate", { time: viewerTime(locale, problem.until) }) : null;
      return waiting ? t("mobile.auth.verify.unlock", { time: viewerTime(locale, problem.until) }) : t("mobile.auth.verify.lockFinished");
    case "unconfirmed": return problem.request === "code" ? t("shared.history.codeUnconfirmed") : t("shared.history.unconfirmed");
    case "expired": return t("mobile.auth.verify.expired");
    case "code_unusable": return t("shared.history.codeUnusable");
    case "failed": return t("shared.history.failed");
    default: return null;
  }
}

function Confirm({ state, history, offline, email, needed, initialCode = "", onConfirm, onResend, onCheckDeletion, onStepBack }: StepProps) {
  const t = useT();
  const { color, space } = useBeaconTheme();
  const describe = useGroups(history);
  const reasons = useReasons();
  const [code, setCode] = useState(initialCode);
  const { problem, busy, chosen } = state;
  const wrong = problem?.kind === "wrong_code" ? problem : null;
  // What was typed is worth keeping only while the code it was typed for may still work.
  useEffect(() => { if (problem?.kind === "wrong_code") setCode(""); }, [problem]);
  const typedFor = useRef(state.code);
  useEffect(() => { if (typedFor.current !== state.code) { typedFor.current = state.code; setCode(""); } }, [state.code]);
  const waiting = useDeadline(problem?.kind === "wait" ? problem.until ?? 0 : 0) > 0;
  const expired = useDeadline(state.code?.expiresAt ?? 0) === 0;
  const resendIn = Math.ceil(useDeadline(state.code?.resendAt ?? 0, 0, true) / 1000);
  const issue = useCodeIssue(expired && !problem ? { kind: "expired" } : problem, waiting);
  const offlineReason = offline ? t("mobile.auth.common.offline") : undefined;

  if (problem?.kind === "unconfirmed" && problem.request === "deletion") return <>
    <StatusBanner state="not-sent" label={t("shared.history.unconfirmed")} />
    <Button label={t("mobile.auth.common.check")} busy={busy === "deletion"} disabledReason={offlineReason} onPress={() => onCheckDeletion?.()} />
  </>;

  const usable = !expired && (!problem || problem.kind === "wrong_code" || problem.kind === "failed" || (problem.kind === "wait" && problem.request === "code"));
  const resendLabel = problem?.kind === "unconfirmed" ? t("mobile.auth.common.check") : t("mobile.auth.verify.resend");
  const held = chosen.filter(guarded).filter((group) => needed?.[group] !== false);
  const reason = held.find((group) => needed?.[group]);
  return <>
    <View style={{ gap: space.grid[2] }}>
      <Copy variant="pageTitle" accessibilityRole="header">{t("shared.history.codeTitle")}</Copy>
      <Copy>{t("mobile.auth.verify.sent")}</Copy>
      <Copy variant="label">{`\u2066${email}\u2069`}</Copy>
    </View>
    {issue && <StatusBanner state="not-sent" label={issue} />}
    {usable && <View style={{ gap: space.grid[2] }}>
      <CodeField label={t("mobile.auth.verify.label")} value={code} onChangeText={setCode} readOnly={busy !== null}
        error={wrong && !code ? t("mobile.auth.verify.wrong") : undefined} />
      {wrong && <Copy variant="supporting" style={{ color: color.muted }}>{t("mobile.auth.verify.tries", { count: wrong.triesLeft })}</Copy>}
      {!wrong && <Copy variant="supporting" style={{ color: color.muted }}>{t("mobile.auth.common.emailHint")}</Copy>}
    </View>}
    {resendIn > 0 ? <Copy variant="supporting" style={{ color: color.muted }}>{t("mobile.auth.verify.resendCountdown", { count: resendIn })}</Copy>
      : <Button variant={usable ? "quiet" : "primary"} label={resendLabel} busy={busy === "code"} disabled={offline || waiting || busy !== null}
          disabledReason={usable ? undefined : offlineReason} onPress={() => onResend?.()} />}
    {usable && <>
      <Card dense>
        <Copy variant="sectionTitle" accessibilityRole="header">{t("shared.history.goesTitle")}</Copy>
        {chosen.map((group) => {
          const { counted, limit } = describe(group);
          return <View key={group}>
            <Copy variant="label">{counted}</Copy>
            {limit && <Copy variant="supporting" style={{ color: color.muted }}>{limit}</Copy>}
            <Names history={history} group={group} />
          </View>;
        })}
      </Card>
      <Stays history={history} />
      <View style={{ gap: space.grid[3] }}>
        <Copy variant="label">{t("shared.history.final")}</Copy>
        <Button variant="destructive" label={t("shared.history.delete")} busy={busy === "deletion"} disabled={code.length !== 6 || busy !== null || held.length > 0}
          disabledReason={offlineReason ?? (reason && reasons[reason])} onPress={() => onConfirm?.(code)} />
      </View>
    </>}
    <Button variant="quiet" label={t("shared.history.change")} disabled={busy !== null} onPress={() => onStepBack?.()} />
  </>;
}

function Done({ state: { deleted }, history, onLeave }: StepProps) {
  const t = useT();
  const { color } = useBeaconTheme();
  const describe = useGroups(history);
  return <>
    <Card>
      <Copy variant="sectionTitle" accessibilityRole="header" accessibilityLiveRegion="polite">{t("shared.history.doneTitle")}</Copy>
      <Copy>{t("shared.history.doneBody")}</Copy>
      {deleted.map((group) => <Copy key={group} variant="label">{describe(group).label}</Copy>)}
      {deleted.includes("uploads") && <Copy variant="supporting" style={{ color: color.muted }}>{t("shared.history.uploadsLater")}</Copy>}
      <Copy variant="supporting" style={{ color: color.muted }}>{t("shared.history.otherDevices")}</Copy>
    </Card>
    <Stays history={history} />
    <Button label={t("shared.action.close")} onPress={onLeave} />
  </>;
}
