import { getJobRoute, listContractNoticesRoute, withdrawRequestRoute, type ContractNotice, type JobDetail } from "@plannearby/api-contract";
import { JOURNEY_STEPS } from "@plannearby/domain";
import type { Translator } from "@plannearby/i18n";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { uuid } from "expo";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { useCommand, useRemote } from "../../api";
import { useLiveHints } from "../../api/live";
import type { RemoteStatus } from "../../api/requests";
import { useFormat, useT } from "../../i18n";
import { tradeName } from "../../i18n/trade";
import { useSession } from "../../session";
import { Badge, Button, Card, Dock, ListRow, Screen, SegmentedControl, StatusBanner } from "../../ui/controls";
import { Copy, Target } from "../../ui/controls/shared";
import { JobLine, Stamp } from "../../ui/live";
import { journeyLabels } from "../c-01/common";
import { siteWindow } from "../c-01/clock";
import { useBeaconTheme } from "../../ui/theme";
import { LiveVisitScreen } from "../c-09/Screen";
import { readingLanguageLabel } from "../s-12/language";
import { confirmAction } from "../s-17/confirmAction";
import { requestDraftHref } from "../c-02/draft";
import { useRepository } from "../../repository/hooks";
import { followedVisitId, hubManage, hubPrimary, hubRecords, jobRoot, messagesPath, requestAgainDraft, showVisitRow, type HubRecord, type Job, type PrimaryLabel } from "./hub";

type Moment = Job["history"]["items"][number];
type T = Translator<"mobile">["t"];

function momentTitle(t: T, kind: Moment["kind"]) {
  switch (kind) {
    case "requested": return t("mobile.jobHome.eventRequested");
    case "quote_issued": return t("mobile.jobHome.eventQuote");
    case "quote_approved": return t("mobile.jobHome.eventApproved");
    case "visit_booked": return t("mobile.jobHome.eventBooked");
    case "cancelled": return t("mobile.jobHome.eventCancelled");
    case "signed_off": return t("mobile.jobHome.eventSigned");
    case "bill_issued": return t("mobile.jobHome.eventBill");
    case "paid": return t("mobile.jobHome.eventPaid");
    case "case_opened": return t("mobile.jobHome.eventCase");
    default: return t("mobile.customerHome.update");
  }
}

function momentPath(jobId: string, item: Moment): string | null {
  const root = `/c/jobs/${jobId}`;
  switch (item.kind) {
    case "quote_issued": case "quote_approved": return `${root}/quote/${item.recordId}`;
    case "visit_booked": case "visit_revised": return `${root}/windows`;
    case "change_issued": return `${root}/change/${item.recordId}`;
    case "completion_submitted": case "signed_off": return `${root}/completion`;
    case "bill_issued": case "paid": return `${root}/bill`;
    case "case_opened": return `${root}/case/${item.recordId}`;
    default: return null;
  }
}

export default function JobHomeScreen() {
  const { visit } = useLocalSearchParams<{ visit?: string }>();
  return visit ? <OtherVisitScreen visitId={visit} /> : <JobHomeRoute />;
}

function OtherVisitScreen({ visitId }: { visitId: string }) {
  const router = useRouter();
  const { preferences } = useSession();
  return <LiveVisitScreen visitId={visitId} twoClock={preferences?.twoClock ?? false} viewSwitcher={null} onBack={() => router.back()} onNavigate={path => router.push(path as Href)} />;
}

function JobHomeRoute() {
  const { jobId, view: requestedView, fromSwitch } = useLocalSearchParams<{ jobId: string; view?: string; fromSwitch?: string }>();
  const router = useRouter();
  const { bootstrap, preferences } = useSession();
  const [view, setView] = useState<"today" | "whole">(requestedView === "whole" ? "whole" : "today");
  useEffect(() => { setView(requestedView === "whole" ? "whole" : "today"); }, [requestedView]);
  const remote = useRemote(getJobRoute, { params: { j: jobId ?? "" }, query: { view: "whole" } }, { enabled: !!jobId });
  useEffect(() => {
    if (remote.error?.code === "NOT_FOUND") router.replace(fromSwitch === "1" ? "/c/now" : "/help?reason=removed" as Href);
    if (remote.error?.code === "UNAUTHENTICATED") router.replace("/help?reason=removed" as Href);
  }, [fromSwitch, remote.error, router]);
  const job = remote.data?.audience === "customer" && remote.data.job.view === "whole" ? remote.data.job : null;
  const lastVisit = useRef<{ jobId: string; visitId: string } | null>(null);
  const followed = job ? followedVisitId(job) : undefined;
  if (job && followed) lastVisit.current = { jobId: job.jobId, visitId: followed };
  const liveVisitId = job ? followed : remote.status === "offline" && lastVisit.current?.jobId === jobId ? lastVisit.current.visitId : undefined;
  const subscribedVisit = liveVisitId ?? (remote.status === "loading" && lastVisit.current?.jobId === jobId ? lastVisit.current?.visitId : undefined);
  const retryLive = useLiveHints(view === "whole" && subscribedVisit ? { kind: "customer-visit", opaqueId: subscribedVisit } : null, remote.refresh);
  const withdraw = useCommand(withdrawRequestRoute, { resourceId: jobId });
  const t = useT();
  // The confirmation sheet pops itself on success, so leaving the withdrawn request waits until it has.
  const [withdrawn, setWithdrawn] = useState(false);
  useEffect(() => { if (withdrawn) router.dismissTo("/c/(tabs)/bookings" as Href); }, [withdrawn, router]);
  const withdrawRequest = job?.nextStep?.kind === "wait_for_provider" ? () => {
    const label = t("mobile.jobHome.withdrawRequest");
    confirmAction(router, {
      title: label, actionLabel: label, actionLabelKey: "mobile.jobHome.withdrawRequest", item: [tradeName(t, job.title), job.reference].filter(Boolean).join(" · "),
      actor: bootstrap?.account.displayName ?? "", role: t("mobile.jobHome.requester"), effects: [t("mobile.jobHome.withdrawEffect")], destructive: true,
      onReview: () => { void remote.refresh(); },
      onConfirm: async () => {
        const result = await withdraw.run({ params: { r: job.jobId }, body: { payload: {} } });
        if (result.ok) { setWithdrawn(true); return "confirmed"; }
        return ("delivery" in result.error && result.error.delivery === "unknown") || result.error.code === "INTERNAL_ERROR" ? "uncertain" : "invalidated";
      },
    });
  } : undefined;
  const repo = useRepository();
  const [again, setAgain] = useState<"idle" | "saving" | "failed">("idle");
  const words = job?.requestText;
  // A fresh id keeps this from touching any draft the customer already has.
  const startRequestAgain = job && words ? async () => {
    if (again === "saving") return;
    if (!repo?.isActive) { setAgain("failed"); return; }
    setAgain("saving");
    const draftId = uuid.v4();
    try { await repo.saveDraft(`request:${draftId}`, requestAgainDraft(words, job.place.placeId)); } catch { setAgain("failed"); return; }
    setAgain("idle");
    router.push(requestDraftHref("describe", draftId));
  } : undefined;
  const switcher = <>
    <JobViewSwitcher value={view} onChange={next => { setView(next); router.setParams({ view: next }); }} />
    {job && <OtherVisits job={job} onNavigate={path => router.push(path as Href)} />}
  </>;
  if (view === "today" && liveVisitId) return <LiveVisitScreen visitId={liveVisitId} twoClock={preferences?.twoClock ?? false} viewSwitcher={switcher} onBack={() => router.back()} onNavigate={path => router.push(path as Href)} />;
  return <JobHomeView job={job} status={jobId ? remote.status : "error"} twoClock={preferences?.twoClock ?? false} onBack={() => router.back()} onRetry={() => { retryLive(); void remote.refresh(); }} onRefresh={jobId ? remote.refresh : undefined} onNavigate={(path) => router.push(path as Href)} onWithdraw={withdrawRequest} onRequestAgain={startRequestAgain} requestAgain={again} viewSwitcher={switcher}
    history={job && <JobHistory key={`${job.jobId}:${job.history.page.cursor ?? ""}`} job={job} onNavigate={path => router.push(path as Href)} />}
    receipts={job?.quote && <WithdrawalReceipts key={job.jobId} job={job} />} />;
}

function JobViewSwitcher({ value, onChange }: { value: "today" | "whole"; onChange: (value: "today" | "whole") => void }) {
  const t = useT();
  return <SegmentedControl label={t("mobile.liveVisit.views")} hideLabel value={value} onChange={onChange} options={[{ value: "today", label: t("mobile.liveVisit.today") }, { value: "whole", label: t("mobile.liveVisit.whole") }]} />;
}

/** Two crews can be out for one job at once; the page follows one, and these open the live view of each other. */
export function OtherVisits({ job, onNavigate }: { job: Job; onNavigate: (path: string) => void }) {
  const t = useT(); const format = useFormat();
  if (!job.otherLiveVisits?.length) return null;
  const labels = { on_the_way: t("mobile.customerHome.onTheWay"), on_site: t("mobile.customerHome.onSite"), working: t("mobile.customerHome.working") };
  return <Card>{job.otherLiveVisits.map(({ visitId, window, status }) => {
    const clock = siteWindow(format, window.startsAt, window.endsAt, job.siteZone ?? undefined);
    return <ListRow key={visitId} glyph="van" label={status ? labels[status] : t("mobile.foremanHome.visit")} description={clock ? [clock.date, `${clock.time} ${clock.zone}`].filter(Boolean).join(" · ") : undefined}
      onPress={() => onNavigate(`${jobRoot(job)}?visit=${encodeURIComponent(visitId)}`)} />;
  })}</Card>;
}

/** C-09 can supply an in-place Today/Whole job switch without adding a route. */
export function JobHomeView({ job, status, twoClock = false, onBack, onRetry, onRefresh, onNavigate, onWithdraw, onRequestAgain, requestAgain = "idle", viewSwitcher, history, receipts }: {
  job: Job | null; status: RemoteStatus; twoClock?: boolean; onBack: () => void; onRetry: () => void; onRefresh?: () => Promise<unknown>;
  onNavigate: (path: string) => void; onWithdraw?: () => void; onRequestAgain?: () => void; requestAgain?: "idle" | "saving" | "failed";
  viewSwitcher?: ReactNode; history?: ReactNode; receipts?: ReactNode;
}) {
  const t = useT(); const format = useFormat(); const { color, space } = useBeaconTheme();
  const current = job ? JOURNEY_STEPS.indexOf(job.journey.step) as 0 | 1 | 2 | 3 | 4 | 5 : 0;
  const labels = journeyLabels(t);
  const readable = status === "ready" ? job : null;
  // Until a business accepts there is no site zone; the only times then are the customer's own.
  const zone = readable?.siteZone ?? viewerZone();
  const waiting = readable?.nextStep?.kind === "wait_for_provider";
  const root = readable ? jobRoot(readable) : "";
  const next = readable?.nextStep;
  const quote = readable?.quote;
  const crew = readable?.crew;
  const cancellation = readable?.cancellation;
  const lead = crew?.leadName;
  const stage = !readable ? "" : readable.journey.cancelled ? t("mobile.customerHome.cancelled") : readable.state === "closed" ? t("mobile.jobHome.closed") : waiting ? t("mobile.customerHome.waitingProvider") : next?.kind === "review_completion" || next?.kind === "sign_off" ? t("mobile.jobHome.finished") : quote?.state === "approved" && readable.journey.step === "quoted" ? t("mobile.jobHome.quoteApproved") : quote?.state === "issued" && readable.journey.step === "quoted" ? t("mobile.jobHome.quoteReady") : labels[current];
  const message = readable?.foremanName ? t("mobile.liveVisit.message", { name: readable.foremanName }) : t("mobile.jobHome.message");
  const band = readable?.nextVisit?.window;
  const clock = band ? siteWindow(format, band.startsAt, band.endsAt, zone, twoClock ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined) : null;
  const visitTime = clock ? [clock.date, `${clock.time} ${clock.zone}`].filter(Boolean).join(" · ") : null;
  const messages = readable ? messagesPath(readable) : null;
  const chat = messages ? () => onNavigate(messages) : undefined;
  const primary = readable ? hubPrimary(readable) : null;
  const records = readable ? hubRecords(readable, primary) : [];
  const manage = readable ? hubManage(readable) : null;
  const action = !primary ? undefined : primary.label === "withdraw"
    ? onWithdraw && { label: t("mobile.jobHome.withdrawRequest"), onPress: onWithdraw }
    : { label: primary.label === "message" ? message : primaryLabel(t, primary.label), onPress: () => onNavigate(primary.path), glyph: primary.label === "message" ? "✉" : undefined };
  const dock = action ? <Dock primary={action} secondary={chat && primary?.label !== "message" ? { label: message, onPress: chat } : undefined} /> : undefined;
  return <Screen title={tradeName(t, readable?.title) || t("mobile.customerHome.untitled")} subtitle={readable ? `${readable.reference} · ${readable.place.alias}` : undefined}
    navigation={{ kind: "back", label: t("mobile.jobHome.back"), onPress: onBack }} dock={dock} onRefresh={onRefresh}
    loading={!readable && (status === "loading" || status === "idle")}>
    {status === "offline" && <StatusBanner state="offline" label={t("mobile.jobHome.offline")} />}
    {(status === "error" || (status === "ready" && !readable)) && <><Copy>{t("mobile.jobHome.unavailable")}</Copy><Button label={t("mobile.jobHome.retry")} onPress={onRetry} /></>}
    {readable && <>
      {readable.hasTodayView && viewSwitcher}
      <Card>
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: space.grid[3] }}>
          <Copy variant="caption" style={{ color: color.muted }}>{readable.providerName ?? t("mobile.customerHome.waitingProvider")}</Copy>
          <Copy variant="caption" style={{ color: color.muted }}>{t("mobile.jobHome.journeyStep", { step: current + 1 })}</Copy>
        </View>
        <Copy variant="pageTitle" accessibilityLiveRegion="polite">{stage}</Copy>
        {cancellation && <Copy variant="supporting">{cancellation.by
          ? t("mobile.jobHome.cancelledBy", { name: cancellation.by, time: format.lines(cancellation.at, zone)?.site ?? zone })
          : t("mobile.jobHome.cancelledAt", { time: format.lines(cancellation.at, zone)?.site ?? zone })}</Copy>}
        {quote?.state === "issued" && <Copy variant="sectionTitle">{t("mobile.jobHome.wholeTotal", { amount: format.money(quote.total.minor, quote.total.currency) })}</Copy>}
        {next?.kind === "review_quote" && <Copy variant="supporting">{t("mobile.jobHome.approver", { place: readable.place.alias })}</Copy>}
        {next?.kind === "wait_for_approver" && next.waitingOn && <Copy variant="supporting">{t("mobile.jobHome.waitingApprover", { name: next.waitingOn })}</Copy>}
        {waiting && <Copy variant="supporting">{t("mobile.jobHome.waitingProviderDetail")}</Copy>}
        {next?.kind === "wait_for_quote" && <Copy variant="supporting">{t("mobile.jobHome.requestedDetail")}</Copy>}
        {next?.kind === "wait_for_windows" && <Copy variant="supporting">{t("mobile.jobHome.waitingWindows")}</Copy>}
        {readable.journey.step === "booked" && clock && <><Copy variant="label">{t("mobile.jobHome.nextVisit", { time: clock.date ?? clock.time })}</Copy><Copy variant="supporting" style={{ color: color.muted }}>{t("mobile.jobHome.nothingNeeded")}</Copy></>}
        <JobLine kind="journey" steps={labels} current={current} pulse={false} activity={readable.journey.complete ? "finished" : "live"} status={readable.journey.cancelled ? { state: "cancelled", label: t("mobile.customerHome.cancelled") } : undefined} accessibilityLabel={t("mobile.customerHome.step", { step: current + 1, stage })} />
      </Card>
      {readable.openCase && <Card onPress={() => onNavigate(`${root}/case/${readable.openCase!.caseId}`)} accessibilityLabel={t("mobile.jobHome.openCase")}><Badge tone="critical" label={t("mobile.jobHome.problemOpen")} />{readable.openCase.state === "awaiting_plan" && <Copy>{t("mobile.jobHome.awaitingPlan")}</Copy>}</Card>}
      <Card>
        {quote && <ListRow glyph="≋" label={t("mobile.jobHome.quote", { version: quote.version, amount: format.money(quote.total.minor, quote.total.currency) })} description={quote.approved
          ? `${quote.approved.by ? t("mobile.jobHome.approvedBy", { name: quote.approved.by }) : t("mobile.jobHome.eventApproved")} · ${format.lines(quote.approved.at, zone)?.site ?? zone}`
          : quote.sent ? `${quote.sent.by ? t("mobile.jobHome.sentBy", { name: quote.sent.by }) : t("mobile.jobHome.eventQuote")} · ${format.lines(quote.sent.at, zone)?.site ?? zone}` : undefined}
          onPress={() => onNavigate(`${root}/quote/${quote.versionId}`)} />}
        {showVisitRow(readable) && <ListRow glyph="▦" label={t("mobile.jobHome.visit")} description={visitTime ? [visitTime, clock?.viewer].filter(Boolean).join("\n") : quote?.state === "issued" ? t("mobile.jobHome.afterApproval") : t("mobile.jobHome.noWindows")} onPress={() => onNavigate(`${root}/windows`)} />}
        {crew && <>
          <ListRow glyph="●" label={lead ?? t("mobile.jobHome.crewConfirmed")} description={lead ? t("mobile.jobHome.crewLeadCount", { count: crew.count }) : t("mobile.jobHome.crewCount", { count: crew.count })} onPress={chat} />
          {readable.foremanName && readable.foremanName !== lead && <ListRow label={readable.foremanName} description={t("mobile.jobHome.foreman")} onPress={chat} />}
        </>}
        <ListRow label={t("mobile.jobHome.place")} description={[readable.place.alias, readable.siteAddress === null ? t("shared.job.addressNotRecorded") : readable.siteAddress].filter(Boolean).join("\n")} onPress={() => onNavigate(`/c/places/${readable.place.placeId}`)} />
      </Card>
      {!!records.length && <>
        <Copy variant="sectionTitle" accessibilityRole="header">{t("mobile.jobHome.records")}</Copy>
        <Card>{records.map(record => <RecordRow key={`${record.kind}:${record.path}`} record={record} onNavigate={onNavigate} />)}</Card>
      </>}
      {manage && (manage.report || manage.cancel || manage.requestAgain) && <>
        <Copy variant="sectionTitle" accessibilityRole="header">{t("mobile.jobHome.manage")}</Copy>
        <Card>
          {manage.report && <ListRow label={t("mobile.jobHome.report")} onPress={() => onNavigate(manage.report!)} />}
          {manage.cancel && <ListRow label={t("mobile.jobHome.cancel")} onPress={() => onNavigate(manage.cancel!)} />}
          {manage.requestAgain && onRequestAgain && <ListRow label={t("mobile.jobHome.requestAgain")} disabled={requestAgain === "saving"} onPress={onRequestAgain} />}
        </Card>
        {requestAgain === "failed" && <StatusBanner state="not-sent" label={t("mobile.jobHome.requestAgainFailed")} />}
      </>}
      {history ?? <HistoryStamps job={readable} pages={[readable.history]} onNavigate={onNavigate} />}
      {receipts}
    </>}
  </Screen>;
}

function primaryLabel(t: T, label: Exclude<PrimaryLabel, "message">) {
  switch (label) {
    case "reviewQuote": return t("mobile.customerHome.reviewQuote");
    case "readQuote": return t("mobile.jobHome.readQuote");
    case "reviewChange": return t("mobile.customerHome.reviewChange");
    case "pickWindow": return t("mobile.customerHome.pickWindow");
    case "reviewRevised": return t("mobile.customerHome.reviewRevised");
    case "signOff": return t("mobile.customerHome.signOff");
    case "reviewCompletion": return t("mobile.customerHome.reviewCompletion");
    case "seeBill": return t("mobile.customerHome.seeBill");
    case "openCase": return t("mobile.jobHome.openCase");
    case "rate": return t("mobile.jobHome.rate");
  }
}

function RecordRow({ record, onNavigate }: { record: HubRecord; onNavigate: (path: string) => void }) {
  const t = useT(); const format = useFormat();
  const row = (label: string, description?: string) => <ListRow label={label} description={description} onPress={() => onNavigate(record.path)} />;
  switch (record.kind) {
    case "messages": return row(t("mobile.chat.messages"));
    case "change": {
      const { state, delta } = record.change;
      const verdict = state === "approved" ? t("mobile.jobHome.changeApproved") : state === "rejected" ? t("mobile.jobHome.changeDeclined") : t("mobile.jobHome.changeProposed");
      return row(t("mobile.jobHome.changeRecord"), `${verdict} · ${format.money(delta.minor, delta.currency)}`);
    }
    case "completion": {
      const { state, canSignOff } = record.completion;
      return row(t("mobile.jobHome.completionRecord"), state === "signed_off" ? t("mobile.customerHome.signedOff")
        : state === "returned" ? t("mobile.jobHome.completionReturned")
          : state === "submitted" ? canSignOff ? t("mobile.jobHome.completionWaitingYou") : t("mobile.jobHome.completionWaiting") : undefined);
    }
    case "bill": {
      const { total, status } = record.bill;
      // Collection may be on hold, which only the bill page knows, so this row may not say that money is due.
      const label = status === "paid" ? t("mobile.customerHome.paid") : status === "checking" ? t("shared.notice.billChecking") : t("mobile.jobHome.eventBill");
      return row(t("mobile.aftercare.bill"), `${format.money(total.minor, total.currency)} · ${label}`);
    }
    case "case": return row(t("mobile.jobHome.caseRecord", { reference: record.reference }),
      record.state === "awaiting_plan" ? t("mobile.jobHome.awaitingPlan") : record.state === "resolved" ? t("mobile.case.resolved") : record.state === "closed" ? t("mobile.case.closed") : t("mobile.case.open"));
    case "rating": return row(record.state === "submitted" ? t("mobile.jobHome.ratingSent") : t("mobile.jobHome.rate"));
  }
}

function JobHistory({ job, onNavigate }: { job: Job; onNavigate: (path: string) => void }) {
  const t = useT();
  const [earlier, setEarlier] = useState<{ cursor: string; pages: Job["history"][] } | null>(null);
  const remote = useRemote(getJobRoute, { params: { j: job.jobId }, query: { view: "whole", cursor: earlier?.cursor } }, { enabled: earlier !== null });
  const current = earlier && remote.data?.audience === "customer" && remote.data.job.view === "whole" ? remote.data.job.history : null;
  const pages = [job.history, ...earlier?.pages ?? [], ...(current ? [current] : [])];
  const tail = pages.at(-1)!;
  const cursor = tail.page.hasMore ? tail.page.cursor : null;
  const waiting = earlier !== null && (remote.status === "idle" || remote.status === "loading");
  const blocked = earlier !== null && (remote.status === "offline" || remote.status === "error");
  return <>
    <HistoryStamps job={job} pages={pages} onNavigate={onNavigate} />
    {blocked && <Copy variant="supporting">{remote.status === "offline" ? t("mobile.jobHome.offline") : t("mobile.jobHome.historyUnavailable")}</Copy>}
    {cursor && <Button variant="quiet" label={t("mobile.jobHome.earlier")} busy={waiting} disabled={waiting || remote.status === "offline"} onPress={() => {
      if (blocked) { void remote.refresh(); return; }
      setEarlier({ cursor, pages: current ? [...earlier?.pages ?? [], current] : [] });
    }} />}
  </>;
}

function HistoryStamps({ job, pages, onNavigate }: { job: Job; pages: readonly Job["history"][]; onNavigate: (path: string) => void }) {
  const t = useT(); const format = useFormat();
  return <>
    <Copy variant="sectionTitle" accessibilityRole="header">{t("mobile.jobHome.history")}</Copy>
    {!pages[0]?.items.length && <Copy variant="supporting">{t("mobile.jobHome.noHistory")}</Copy>}
    {pages.map(({ items }, page) => items.map((item, index) => {
      const title = momentTitle(t, item.kind);
      const path = momentPath(job.jobId, item);
      const time = format.lines(item.at, job.siteZone ?? viewerZone())?.site ?? "";
      const stamp = <Stamp kind="system" title={title} time={time} attribution={item.by ?? undefined} />;
      const key = `${page}-${index}-${item.recordId}`;
      return path ? <Target key={key} accessibilityRole="button" accessibilityLabel={[title, item.by, time].filter(Boolean).join(", ")} onPress={() => onNavigate(path)}>{stamp}</Target>
        : <View key={key}>{stamp}</View>;
    }))}
  </>;
}

function WithdrawalReceipts({ job }: { job: Job }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const remote = useRemote(listContractNoticesRoute, { params: { j: job.jobId } }, { enabled: open });
  return <Card>
    <Copy variant="sectionTitle" accessibilityRole="header">{t("mobile.jobHome.withdrawals")}</Copy>
    <Button variant="quiet" label={open ? t("mobile.jobHome.hideWithdrawals") : t("mobile.jobHome.showWithdrawals")} onPress={() => setOpen(!open)} />
    {open && (remote.status === "ready" ? <WithdrawalReceiptList notices={remote.data.notices} siteZone={job.siteZone ?? viewerZone()} /> :
      remote.status === "error" ? <><Copy>{t("mobile.jobHome.withdrawalsUnavailable")}</Copy>
        {remote.error?.code !== "NOT_FOUND" && remote.error?.code !== "UNAUTHENTICATED" && <Button variant="quiet" label={t("shared.action.retry")} onPress={() => { void remote.refresh(); }} />}</> :
      <Copy>{remote.status === "offline" ? t("mobile.jobHome.offline") : t("mobile.jobHome.withdrawalsLoading")}</Copy>)}
  </Card>;
}

function deliveryLabel(t: T, state: ContractNotice["deliveryState"]) {
  switch (state) {
    case "delivered": return t("mobile.jobHome.withdrawalEmailSent");
    case "pending": case "claimed": return t("mobile.jobHome.withdrawalEmailPending");
    case "failed": return t("mobile.jobHome.withdrawalEmailFailed");
    case "skipped": return t("mobile.jobHome.withdrawalEmailSkipped");
    default: return t("mobile.jobHome.withdrawalEmailUnknown");
  }
}

export function WithdrawalReceiptList({ notices, siteZone }: { notices: readonly ContractNotice[]; siteZone: string }) {
  const t = useT(); const format = useFormat();
  const withdrawals = notices.filter(notice => notice.kind === "withdrawal");
  if (!withdrawals.length) return <Copy variant="supporting">{t("mobile.jobHome.noWithdrawals")}</Copy>;
  return withdrawals.map(notice => <View key={notice.id}>
    <Stamp kind="decision" title={t("mobile.jobHome.withdrawalReceived")} attribution={notice.actorDisplayName} time={format.lines(notice.at, siteZone)?.site ?? siteZone} />
    <Copy variant="label">{t("mobile.jobHome.withdrawalNoticeLanguage", { language: readingLanguageLabel(t, notice.noticeLocale) })}</Copy>
    <Copy>{notice.noticeText}</Copy>
    <Copy variant="label">{t("mobile.jobHome.withdrawalTermsLanguage", { language: readingLanguageLabel(t, notice.termsLocale) })}</Copy>
    <Copy>{notice.termsText}</Copy>
    <Copy variant="supporting">{deliveryLabel(t, notice.deliveryState)}</Copy>
  </View>);
}

function viewerZone() { return Intl.DateTimeFormat().resolvedOptions().timeZone; }
