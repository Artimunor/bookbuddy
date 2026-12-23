import { finishVisitWorkRoute, getJobRoute, getVisitLiveRoute, startVisitWorkRoute, type ForemanVisitControl, type JobDetail } from "@plannearby/api-contract";
import { formatSiteDateTime, JOURNEY_STEPS, withinVisitTrip, type ClockParts, type SiteDateTime } from "@plannearby/domain";
import { uuid } from "expo";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { useCommand, useRemote } from "../../api";
import { useLiveHints, useHeldRead, useLiveMap } from "../../api/live";
import type { RemoteStatus } from "../../api/requests";
import { useFormat, useLocale, useT } from "../../i18n";
import { useSession } from "../../session";
import { useLiveMapCopy, useVisitSharing } from "../../system/live-map";
import { Badge, Button, Card, Dock, ListRow, Screen, SegmentedControl } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { CrewDots, JobLine, LiveArrivalMap, LiveCapsule, Stamp, type LiveCapsuleState } from "../../ui/live";
import { useBeaconTheme } from "../../ui/theme";
import { siteWindow } from "../c-01/clock";
import { journeyLabels } from "../c-01/common";
import { stageLabel } from "../f-01/Screen";
import { CustomerRequest } from "../f-04/request";
import { tripEstimate } from "../w-04/arrival";
import { confirmAction } from "../s-17/confirmAction";

type Job = Extract<Extract<JobDetail, { audience: "foreman" }>["job"], { view: "whole" }>;
type Moment = NonNullable<Job["history"]>["items"][number];
type PageAccess = { cursor: string; firstCursor: string; earlier: Moment[] };
export function clockTime(time: number, zone: string, locale: string): string {
  const clock = formatSiteDateTime(time, zone, locale);
  return clock.kind === "available" ? clock.site.time : "";
}
type ViewMode = "today" | "whole";
export default function JobControlScreen() {
  const { jobId, fromSwitch, visit } = useLocalSearchParams<{ jobId: string; fromSwitch?: string; visit?: string }>();
  const { session } = useSession();
  return <JobControlRoute key={`${session?.sessionId}:${session?.activeContext?.contextId}:${jobId}:${visit ?? ""}`} jobId={jobId} fromSwitch={fromSwitch === "1"} exactVisit={visit} />;
}

function JobControlRoute({ jobId, fromSwitch, exactVisit }: { jobId: string; fromSwitch: boolean; exactVisit?: string }) {
  const router = useRouter(); const { bootstrap, session } = useSession(); const t = useT();
  const format = useFormat();
  const [viewOverride, setView] = useState<ViewMode>();
  const [pageAccess, setPageAccess] = useState<PageAccess>();
  const jobRead = useRemote(getJobRoute, { params: { j: jobId ?? "" }, query: { view: "whole" } }, { enabled: !!jobId });
  const jobData = useHeldRead(jobRead)?.data;
  const job = jobData?.audience === "foreman" && jobData.job.view === "whole" ? jobData.job : null;
  const booking = job?.tripVisit ?? job?.nextVisit;
  const now = booking && job ? format.siteTime(Date.now(), job.siteZone) : null;
  const scheduled = booking && job ? format.siteTime(booking.window.startsAt, job.siteZone) : null;
  const siteToday = now?.kind === "available" && scheduled?.kind === "available" && now.site.date === scheduled.site.date;
  const preSignOff = job && !job.journey.cancelled && job.journey.step !== "signed_off" && job.journey.step !== "paid";
  const view = viewOverride ?? (exactVisit || (preSignOff && (job.live || job.tripVisit || siteToday)) ? "today" : "whole");
  const visitId = view === "today" ? exactVisit ?? booking?.visitId : undefined;
  const firstCursor = job?.history?.page.hasMore ? job.history.page.cursor : null;
  const pagination = pageAccess?.firstCursor === firstCursor ? pageAccess : undefined;
  const earlierRead = useRemote(getJobRoute, { params: { j: jobId ?? "" }, query: { view: "whole", cursor: pagination?.cursor } }, { enabled: !!pagination && !!jobId });
  const earlierPage = earlierRead.data?.audience === "foreman" && earlierRead.data.job.view === "whole" ? earlierRead.data.job.history : null;
  const earlier = [...(pagination?.earlier ?? []), ...(earlierRead.status === "ready" ? earlierPage?.items ?? [] : [])];
  const earlierCursor = pagination ? earlierPage?.page.hasMore ? earlierPage.page.cursor : null : firstCursor;
  const active = bootstrap?.activeContext ?? session?.activeContext;
  const canSwitchToProvider = !!active?.businessId && !!bootstrap?.contexts.some(context => context.role === "provider_admin" && context.businessId === active.businessId);
  const visitRead = useRemote(getVisitLiveRoute, { params: { id: visitId ?? "" } }, { enabled: !!visitId });
  const heldVisit = useHeldRead(visitRead);
  const visitData = heldVisit?.data;
  const visit = visitData && "workGate" in visitData && visitData.visitId === visitId ? visitData : null;
  const live = useLiveMap(visitId ?? null, visit, visitRead.lastConfirmedAt, visitRead.refresh);
  // A refused job cannot be watched, so asking for its channel again would be useless.
  const retryLive = useLiveHints(jobId && jobRead.error?.code !== "NOT_FOUND" ? { kind: "provider-job", opaqueId: jobId } : null,
    visitId ? visitRead.refresh : jobRead.refresh, { onPosition: live.onPosition, onScopeClosed: jobRead.refresh });
  const start = useCommand(startVisitWorkRoute), finish = useCommand(finishVisitWorkRoute);
  const focusedOnce = useRef(false);
  const refreshCurrent = useRef({ job: jobRead.refresh, visit: visitRead.refresh, visitId });
  refreshCurrent.current = { job: jobRead.refresh, visit: visitRead.refresh, visitId };
  useFocusEffect(useCallback(() => { if (focusedOnce.current) { void refreshCurrent.current.job(); if (refreshCurrent.current.visitId) void refreshCurrent.current.visit(); } else focusedOnce.current = true; }, []));
  const busy = [start.state, finish.state].some(s => s === "sending" || s === "checking");
  function work(kind: "start" | "finish") {
    if (!visit || !job || busy || jobRead.status !== "ready" || visitRead.status !== "ready" || visit.workGate.status !== "ready") return;
    const command = kind === "start" ? start : finish;
    const label = kind === "start" ? t("mobile.jobControl.start") : t("mobile.jobControl.finish");
    confirmAction(router, { title: label, actionLabel: label, actionLabelKey: kind === "start" ? "mobile.jobControl.start" : "mobile.jobControl.finish", item: job.reference, actor: bootstrap?.account.displayName ?? "", role: session?.activeContext?.businessName ?? "", effects: [t("mobile.jobControl.workEffect")], onReview: () => {}, onConfirm: async () => { const result = await command.run({ params: { id: visit.visitId }, body: { expectedRevision: visit.revision, payload: { id: uuid.v4(), bookedWindowId: visit.window.id } } }); if (result.ok) { await visitRead.refresh(); return "confirmed"; } return result.error.code === "INTERNAL_ERROR" || ("delivery" in result.error && result.error.delivery === "unknown") ? "uncertain" : "invalidated"; } });
  }
  const sharing = useVisitSharing(visit?.visitId);
  if (fromSwitch && jobRead.error?.code === "NOT_FOUND") return <Redirect href="/f/now" />;
  return <JobControlView job={job} visit={visit && { ...visit, arrivalMap: live.map }} visitConfirmedAt={heldVisit?.confirmedAt} mapNow={live.now} sharing={sharing} viewMode={view} onView={setView} exact={!!exactVisit} status={jobRead.status} visitStatus={visitRead.status} busy={busy}
    checking={start.state === "checking" || finish.state === "checking"} failed={[start.state, finish.state].some(s => s === "failed" || s === "conflict")}
    payee={active?.businessName} canSwitchToProvider={canSwitchToProvider}
    earlier={earlier} earlierStatus={pagination ? earlierRead.status : "idle"}
    onEarlier={firstCursor && earlierCursor ? () => setPageAccess({ cursor: earlierCursor, earlier, firstCursor }) : undefined}
    onRetryEarlier={() => { void earlierRead.refresh(); }}
    onBack={() => router.back()} onRetry={() => { retryLive(); void jobRead.refresh(); if (visitId) void visitRead.refresh(); }}
    onNavigate={path => router.push(path as Href)} onWork={work}
    request={jobId ? <CustomerRequest jobId={jobId} onNavigate={path => router.push(path as Href)} /> : undefined} />;
}
export function JobControlView({ job, visit, status, visitStatus, busy, checking, failed, onBack, onRetry, onNavigate, onWork, initialView,
  viewMode, onView, earlier = [], earlierStatus, onEarlier, onRetryEarlier, payee, canSwitchToProvider,
  visitConfirmedAt, mapNow = Date.now(), sharing, request, exact = false }: {
  job: Job | null; visit: ForemanVisitControl | null; status: RemoteStatus; visitStatus: RemoteStatus; busy: boolean; checking: boolean; failed: boolean;
  onBack: () => void; onRetry: () => void; onNavigate: (path: string) => void; onWork: (kind: "start" | "finish") => void;
  initialView?: ViewMode; viewMode?: ViewMode; onView?: (view: ViewMode) => void; earlier?: Moment[]; earlierStatus?: RemoteStatus;
  onEarlier?: () => void; onRetryEarlier?: () => void; payee?: string; canSwitchToProvider?: boolean;
  visitConfirmedAt?: number; mapNow?: number; sharing?: ReturnType<typeof useVisitSharing>; request?: ReactNode;
  /** One of the job's other visits, opened by itself; the job's next step is not about it. */
  exact?: boolean;
}) {
  const t = useT(), { locale } = useLocale(); const { space } = useBeaconTheme(); const [previewView, setPreviewView] = useState<ViewMode>(initialView ?? "today");
  const view = viewMode ?? previewView;
  // Whoever is sharing can always stop.
  const mayShare = !!visit && !!sharing && (sharing.sharing || withinVisitTrip(visit.window, mapNow));
  const root = job ? `/f/jobs/${job.jobId}` : ""; const ready = status === "ready" && visitStatus === "ready"; const live = visit?.customerPreview.live;
  const statusLabels = { confirmed: t("mobile.foremanHome.confirmed"), on_the_way: t("mobile.foremanHome.onWay"), on_site: t("mobile.foremanHome.onSite"), working: t("mobile.foremanHome.working"), finished: t("mobile.foremanHome.finished"), paused: t("mobile.foremanHome.paused"), cover_arranging: t("mobile.foremanHome.gap"), no_crew_available: t("mobile.liveVisit.noCrew") };
  const statusStates: Record<keyof typeof statusLabels, LiveCapsuleState> = { confirmed: "crewConfirmed", on_the_way: "onTheWay", on_site: "onSite", working: "working", finished: "finished", paused: "paused", cover_arranging: "coverBeingArranged", no_crew_available: "quiet" };
  const customerLabel = live?.status ? statusLabels[live.status] : t("mobile.jobControl.noUpdate");
  const at = (value: number) => clockTime(value, visit?.siteZone ?? job?.siteZone ?? "UTC", locale);
  const format = useFormat();
  const booked = visit ? siteWindow(format, visit.window.startsAt, visit.window.endsAt, visit.siteZone) : null;
  const mapCopy = useLiveMapCopy(visit?.siteZone);
  const estimates = Object.fromEntries((visit?.arrivalMap?.travelers ?? []).map(({ id, role, label }) => {
    // The map names people, not assignments. Two workers of one name get no estimate rather than each other's.
    const named = role === "customer" ? [] : visit!.crew.filter(({ workerName }) => workerName === label);
    return [id, named.length === 1 && !named[0]!.attendance.arrival ? named[0]!.estimate?.band : undefined];
  }));
  const arrival = live?.arrival?.band;
  const estimated = visit && arrival ? siteWindow(format, arrival.startsAt, arrival.endsAt, visit.siteZone) : null;
  const since = live?.since != null && (live.status === "working" || live.status === "on_site" || live.status === "finished") ? at(live.since) : null;
  const heroTime = estimated?.time ?? since ?? booked?.time;
  const zoneLine = [booked?.zone, (estimated || since) && booked ? t("mobile.jobControl.windowTime", { time: booked.time }) : null].filter(Boolean).join(" · ");
  const days = [t("mobile.foremanHome.confirmed"), t("mobile.foremanHome.onWay"), t("mobile.foremanHome.onSite"), t("mobile.foremanHome.working"), t("mobile.foremanHome.finished")] as [string,string,string,string,string];
  const steps = ["confirmed", "on_the_way", "on_site", "working", "finished"] as const;
  const dayIndex = Math.max(0, steps.findIndex(s => s === live?.step)) as 0|1|2|3|4;
  const stageIndex = job ? JOURNEY_STEPS.indexOf(job.journey.step) as 0|1|2|3|4|5 : 0;
  const assignmentShift = job?.nextStep?.kind === "assign_crew" ? job.nextStep.recordId : null;
  const staffedVisit = job?.visits?.find(entry => entry.visitId === job.nextVisit?.visitId);
  const assignmentSlot = staffedVisit?.vacantSlotId;
  const bill = job?.bill;
  const signed = job?.history?.items.find(item => item.kind === "signed_off");
  const billSent = job?.history?.items.find(item => item.kind === "bill_issued");
  const paid = job?.history?.items.find(item => item.kind === "paid");
  const stageLabelText = job ? stageLabel(t, job.journey.step, job.journey.cancelled) : "";
  const stageAccent = job?.journey.step === "signed_off" ? signed : job?.journey.step === "paid" ? paid : null;
  const stageSummary = t("mobile.customerHome.step", { step: stageIndex + 1, stage: stageLabelText });
  const hasSignedOff = job?.journey.step === "signed_off" || job?.journey.step === "paid";
  const workKind = visit?.work?.kind === "work_started" ? "finish" : "start";
  const workAllowed = visit?.workGate.status === "ready" && !busy && ready;
  const canWork = visit && visit.work?.kind !== "work_finished" && !job?.journey.complete;
  const share = () => onNavigate(`${root}/share${visit ? `?visitId=${encodeURIComponent(visit.visitId)}` : ""}`);
  let dock;
  if (job && !job.journey.cancelled && !job.journey.complete) {
    if (bill?.state === "sent") {
      dock = <Dock context={t("mobile.jobControl.paymentAdminOnly")} primary={{ label: t("mobile.jobControl.recordAsPaid"), disabled: true, onPress: () => {} }} />;
    } else if (!hasSignedOff && !exact && assignmentShift && assignmentSlot) {
      dock = <Dock primary={{ label: t("mobile.jobControl.assign"), disabled: status !== "ready", onPress: () => onNavigate(`${root}/assign?shiftId=${encodeURIComponent(assignmentShift)}&slotId=${encodeURIComponent(assignmentSlot)}`) }} />;
    } else if (view === "today" && !hasSignedOff) {
      if (visit?.work?.kind === "work_finished" && job.chatThreadId) {
        dock = <Dock primary={{ label: t("mobile.jobControl.chat"), onPress: () => onNavigate(`/threads/${job.chatThreadId}`) }} />;
      } else if (canWork) {
        dock = <Dock context={visit.workGate.status === "held" ? t("mobile.jobControl.hold") : !workAllowed ? t("mobile.jobControl.notReady") : t("mobile.jobControl.workEffect")}
          primary={{ label: workKind === "start" ? t("mobile.jobControl.start") : t("mobile.jobControl.finish"), onPress: () => onWork(workKind), disabled: !workAllowed, live: true }}
          secondary={{ label: t("mobile.jobControl.shareTitle"), onPress: share, disabled: !ready }} />;
      }
    }
  }
  return <Screen title={job?.title ?? t("mobile.foremanHome.untitled")} subtitle={job ? `${job.reference} · ${job.place.alias}` : undefined} navigation={{ kind: "back", label: t("mobile.crewSchedule.back"), onPress: onBack }} dock={dock}>
    {!job && (status === "idle" || status === "loading") && <Copy>{t("mobile.foremanHome.loading")}</Copy>}{status === "offline" && <Copy>{t("mobile.foremanHome.offline")}</Copy>}{status === "error" && <><Copy>{t("mobile.jobControl.error")}</Copy><Button label={t("mobile.foremanHome.retry")} onPress={onRetry} /></>}
    {job && <>
      {(job.tripVisit || job.nextVisit) && <SegmentedControl label={t("mobile.liveVisit.views")} hideLabel value={view} onChange={onView ?? setPreviewView} options={[{ value: "today", label: t("mobile.jobControl.today") }, { value: "whole", label: t("mobile.jobControl.whole") }]} />}
      {!exact && !!job.otherLiveVisits?.length && <Card>{job.otherLiveVisits.map(other =>
        <ListRow key={other.visitId} glyph="van" label={other.status ? statusLabels[other.status] : t("mobile.foremanHome.visit")} description={stampTime(format, other.window.startsAt, job.siteZone)}
          onPress={() => onNavigate(`${root}?visit=${encodeURIComponent(other.visitId)}`)} />)}</Card>}
      {job.flags.includes("crew_gap") && <Badge label={t("mobile.foremanHome.gap")} tone="critical" />}
      {job.flags.includes("open_problem") && <Badge label={t("mobile.jobHome.problemOpen")} tone="critical" />}
      {job.flags.includes("open_change") && <Card><Copy>{t("mobile.jobControl.changePending")}</Copy></Card>}
      {view === "whole" && <>
        <Card>
          <Copy variant="supporting">{stageSummary}{stageAccent?.by ? ` · ${stageAccent.by}` : ""}</Copy>
          <Copy variant="pageTitle">{stageLabelText}</Copy>
          {stageAccent && <Copy>{stampTime(format, stageAccent.at, job.siteZone)}</Copy>}
          <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <JobLine kind="journey" steps={journeyLabels(t)} current={stageIndex} accessibilityLabel={stageSummary} pulse={false} activity={job.journey.complete ? "finished" : "quiet"}
              status={job.journey.cancelled ? { state: "cancelled", label: stageLabelText } : undefined} />
          </View>
        </Card>
        <BillCard bill={bill} payee={payee} sent={billSent} paid={paid} siteZone={job.siteZone} ready={status === "ready"} canSwitchToProvider={canSwitchToProvider}
          onSwitch={() => onNavigate(`/switch-role?jobId=${encodeURIComponent(job.jobId)}`)} />
        <Card>
          {/* An older API sends only `address`. */}
          <ListRow glyph="⌖" label={job.place.alias} description={job.siteAddress === undefined ? job.address : job.siteAddress ?? t("shared.job.addressNotRecorded")} />
          <VersionRow kind="quote" version={job.quote} root={root} history={job.history?.items} onNavigate={onNavigate} siteZone={job.siteZone} />
          {job.change && <VersionRow kind="change" version={job.change} root={root} history={job.history?.items} onNavigate={onNavigate} siteZone={job.siteZone} />}
          {(job.nextVisit || (job.quote?.state === "approved" && !job.journey.cancelled && !hasSignedOff)) &&
            <ListRow label={t("mobile.jobControl.schedule")} description={job.nextVisit ? stampTime(format, job.nextVisit.window.startsAt, job.siteZone) : undefined} onPress={() => onNavigate(`${root}/schedule`)} />}
          {staffedVisit?.shifts.map(shift => <ListRow key={shift.shiftId} label={t("mobile.cover.shift")} onPress={() => onNavigate(`/f/shifts/${shift.shiftId}`)} />)}
        </Card>
        <History history={job.history?.items ?? []} earlier={earlier} status={earlierStatus} siteZone={job.siteZone} onEarlier={onEarlier} onRetry={onRetryEarlier} />
      </>}
      {view === "today" && <>
      {visit && <>
        {(visitStatus === "offline" || visitStatus === "error") && <>
          <Copy>{[status === visitStatus ? null : visitStatus === "offline" ? t("mobile.foremanHome.offline") : t("mobile.jobControl.error"),
            visitConfirmedAt === undefined ? null : t("mobile.liveVisit.last", { time: at(visitConfirmedAt) })].filter(Boolean).join(" · ")}</Copy>
          {visitStatus === "error" && status !== "error" && <Button label={t("mobile.foremanHome.retry")} onPress={onRetry} />}
        </>}
        <LiveCapsule size="hero" state={live?.status ? statusStates[live.status] : "quiet"} stateLabel={customerLabel} source={`${job.customerName} · ${job.place.alias}`}
          reference={booked?.date ?? job.reference} time={heroTime} zoneLine={zoneLine} provenance={t("mobile.jobControl.shared", { status: customerLabel })}
          accessibilityLabel={[customerLabel, heroTime, zoneLine].filter(Boolean).join(", ")} line={{ kind: "visit", steps: days, current: dayIndex, accessibilityLabel: t("mobile.liveVisit.step", { step: dayIndex + 1, stage: days[dayIndex] }) }} />
        {(visit.arrivalMap || (mayShare && visit.work?.kind !== "work_finished")) && (
          <LiveArrivalMap
            map={visit.arrivalMap}
            now={mapNow}
            estimates={estimates}
            sharing={sharing?.sharing}
            busy={sharing?.busy}
            error={sharing?.error}
            onToggleShare={mayShare && visit.work?.kind !== "work_finished" ? sharing?.toggle : undefined}
            copy={mapCopy}
          />
        )}
        <Card><ListRow glyph="◉" label={t("mobile.jobControl.preview")} description={live?.source?.sharedByName
          ? t("mobile.jobControl.sharedAt", { name: live.source.sharedByName, time: at(live.source.at) })
          : t("mobile.jobControl.shared", { status: customerLabel })} onPress={share} disabled={!ready} /></Card>
        <Card>
          <Copy variant="label" accessibilityRole="header">{t("mobile.jobControl.crew")}</Copy>
          {!visit.crew.length && <Copy variant="supporting">{t("mobile.jobControl.noCrew")}</Copy>}
          {visit.crew.map(person => {
            const hold = person.holds.some(h => h.state === "active");
            const travelling = !person.attendance.hasPendingReview && !!tripEstimate({ bookedWindow: visit.window, estimate: person.estimate });
            const label = hold ? t("mobile.foremanHome.briefingHold") : person.attendance.departure ? t("mobile.foremanHome.departed") : person.attendance.arrival ? t("mobile.foremanHome.onSite") : travelling ? t("mobile.foremanHome.onWay") : t("mobile.foremanHome.confirmed");
            const arrival = person.attendance.arrival ? at(person.attendance.arrival.actualAt) : null;
            const briefing = person.instruction ? `${person.briefingReceipt?.acknowledgement ? t("mobile.foremanHome.briefingDone") : t("mobile.foremanHome.briefingDue")} · v${person.instruction.version.no}` : null;
            return <CrewDots key={person.assignmentId} audience="foreman" people={[{ id: person.assignmentId, initials: person.workerName.split(/\s+/).map(x => x[0]).join("").slice(0, 2), name: person.workerName,
              status: hold ? "hold" : person.attendance.arrival ? "onSite" : travelling ? "onTheWay" : "confirmed", statusLabel: [label, arrival, briefing].filter(Boolean).join(" · ") }]} />;
          })}
        </Card>
      </>}
      {!visit && (job.tripVisit || job.nextVisit) && <><Copy>{visitStatus === "offline" ? t("mobile.foremanHome.offline") : visitStatus === "error" ? t("mobile.jobControl.error") : t("mobile.foremanHome.loading")}</Copy>{visitStatus === "error" && <Button label={t("mobile.foremanHome.retry")} onPress={onRetry} />}</>}
      {!hasSignedOff && visit?.work?.kind === "work_finished" && <Copy>{t("mobile.jobControl.awaiting")}</Copy>}
      </>}
      {!hasSignedOff && assignmentShift && !assignmentSlot && <Copy>{t("mobile.jobControl.assignUnavailable")}</Copy>}
      {request}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.grid[2] }}>
        {[...(view === "today" ? [{ glyph: "≋", label: t("mobile.jobControl.quote"), path: versionPath(root, "quote", job.quote?.versionId) }, { glyph: "▦", label: t("mobile.jobControl.schedule"), path: `${root}/schedule` }] : []),
          { glyph: "≡", label: t("mobile.jobControl.siteLog"), path: `${root}/site-log` },
          ...(!job.change || view === "today" ? [{ glyph: "✎", label: t("mobile.jobControl.change"), path: versionPath(root, "change", job.change?.versionId) }] : []),
          { glyph: "⚑", label: t("mobile.jobControl.wrap"), path: `${root}/wrap-up` },
          ...(job.chatThreadId ? [{ glyph: "✉", label: t("mobile.jobControl.chat"), path: `/threads/${job.chatThreadId}` }] : []),
        ].map(link => <Button key={link.path} glyph={link.glyph} label={link.label} variant="neutral" onPress={() => onNavigate(link.path)} />)}
      </View>
      {checking && <Copy>{t("mobile.jobControl.checking")}</Copy>}{failed && <Copy>{t("mobile.jobControl.failed")}</Copy>}
    </>}
  </Screen>;
}

function stampTime(format: { siteTime: (at: number, zone: string) => SiteDateTime; zoneLabel: (zone: string, at: ClockParts<"site">) => string }, at: number, zone: string) {
  const clock = format.siteTime(at, zone);
  return clock.kind === "available" ? `${clock.siteTime} · ${format.zoneLabel(zone, clock.site)}` : zone;
}

function BillCard({ bill, payee, sent, paid, siteZone, ready, canSwitchToProvider, onSwitch }: {
  bill: Job["bill"]; payee?: string; sent?: Moment; paid?: Moment; siteZone: string;
  ready: boolean; canSwitchToProvider?: boolean; onSwitch: () => void;
}) {
  const t = useT(); const format = useFormat();
  const [preview, setPreview] = useState(false);
  if (!bill) return null;
  const label = bill.state === "none" ? t("mobile.jobControl.noBill") : bill.state === "draft" ? t("mobile.jobControl.billDraft")
    : bill.state === "sent" ? t("mobile.jobControl.billSent") : t("mobile.foremanHome.paid");
  const amount = bill.total ? format.money(bill.total.minor, bill.total.currency) : null;
  const stamp = bill.state === "sent" ? sent : bill.state === "paid_recorded" ? paid : null;
  return <>
    <Card>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 }}>
        <Copy variant="sectionTitle">{label}</Copy>
        {stamp && <Copy variant="supporting">{stampTime(format, stamp.at, siteZone)}</Copy>}
      </View>
      {bill.state === "sent" && <Badge label={t("mobile.jobControl.paymentNotRecorded")} tone="attention" />}
      {bill.state === "paid_recorded" && paid?.by && <Copy variant="supporting">{paid.by}</Copy>}
      {amount && <ListRow label={t("mobile.jobControl.billAmount")} trailing={<Copy variant="sectionTitle">{amount}</Copy>} />}
      {bill.state === "sent" && payee && <ListRow label={t("mobile.jobControl.billPayee")} trailing={<Copy variant="label">{payee}</Copy>} />}
    </Card>
    {bill.state === "sent" && <>
      <Card>
        <ListRow label={t("mobile.jobControl.customerSeesBill")} trailing={<Copy variant="label">{t("mobile.jobControl.billPreview")}</Copy>} selected={preview} onPress={() => setPreview(open => !open)} />
        {preview && <>
          <Copy variant="sectionTitle">{amount}</Copy>
          <Copy>{t("mobile.aftercare.due")}</Copy>
          {payee && <Copy>{t("mobile.aftercare.payDirect", { provider: payee })}</Copy>}
        </>}
      </Card>
      {canSwitchToProvider && <Card>
        <ListRow label={t("mobile.jobControl.alsoProviderAdmin")} description={t("mobile.jobControl.switchForPayment")} onPress={ready ? onSwitch : undefined} />
      </Card>}
    </>}
  </>;
}

function versionPath(root: string, kind: "quote" | "change", versionId?: string) {
  return `${root}/${kind}${versionId ? `?versionId=${encodeURIComponent(versionId)}` : ""}`;
}

function VersionRow({ kind, version, root, history, onNavigate, siteZone }: {
  kind: "quote" | "change"; version: Job["quote"] | Job["change"]; root: string; history?: Moment[];
  onNavigate: (path: string) => void; siteZone: string;
}) {
  const t = useT(); const format = useFormat();
  const label = kind === "quote" ? t("mobile.jobControl.quote") : t("mobile.jobControl.currentChange");
  const state = version?.state;
  const labels = {
    draft: t("mobile.foremanQuote.draft"), in_review: t("mobile.foremanQuote.inReview"), returned: t("mobile.foremanQuote.returned"),
    issued: t("mobile.foremanQuote.sent"), approved: t("mobile.foremanQuote.approved"), declined: t("mobile.foremanQuote.rejected"),
    rejected: t("mobile.foremanQuote.rejected"), superseded: t("mobile.customerQuote.superseded"), withdrawn: t("mobile.provider.withdrawn"),
  };
  const stamp = version && history?.find(item => item.recordId === version.versionId && (
    (state === "issued" && item.kind === `${kind}_issued`) || (state === "approved" && item.kind === `${kind}_approved`)
    || (state === "in_review" && item.kind === `${kind}_in_review`) || (state === "returned" && item.kind === `${kind}_returned`)
  ));
  const description = version && state ? [
    t("mobile.foremanQuote.version", { number: version.no, status: labels[state] }),
    ...(stamp ? [stamp.by, stampTime(format, stamp.at, siteZone)] : []),
  ].filter(Boolean).join(" · ") : t("mobile.jobHome.noQuote");
  return <ListRow label={label} description={description} onPress={() => onNavigate(versionPath(root, kind, version?.versionId))} />;
}

function History({ history, earlier, status, siteZone, onEarlier, onRetry }: {
  history: Moment[]; earlier: Moment[]; status?: RemoteStatus; siteZone: string; onEarlier?: () => void; onRetry?: () => void;
}) {
  const t = useT(); const format = useFormat();
  const labels: Record<Moment["kind"], string> = {
    requested: t("mobile.jobHome.eventRequested"),
    quote_issued: t("mobile.jobHome.eventQuote"), quote_approved: t("mobile.jobHome.eventApproved"),
    visit_booked: t("mobile.jobHome.eventBooked"), visit_revised: t("mobile.jobControl.visitRevised"), cancelled: t("mobile.jobHome.eventCancelled"),
    change_issued: t("mobile.jobControl.changeSent"), completion_submitted: t("mobile.jobControl.completionSubmitted"), signed_off: t("mobile.jobHome.eventSigned"),
    bill_issued: t("mobile.jobControl.billSent"), paid: t("mobile.jobHome.eventPaid"), case_opened: t("mobile.jobHome.eventCase"),
    crew_confirmed: t("mobile.foremanHome.confirmed"), on_the_way: t("mobile.foremanHome.onWay"), arrival_revised: t("mobile.jobControl.arrivalRevised"),
    arrival_withdrawn: t("mobile.jobControl.arrivalWithdrawn"), on_site: t("mobile.foremanHome.onSite"), working: t("mobile.foremanHome.working"),
    paused: t("mobile.foremanHome.paused"), photo: t("mobile.liveVisit.photo"), cover_arranging: t("mobile.cover.coverArranging"),
    no_crew_available: t("mobile.liveVisit.noCrew"),
    crew_updated: t("mobile.cover.crewUpdated"), finished: t("mobile.foremanHome.finished"),
    quote_in_review: t("mobile.jobControl.quoteInReview"), quote_returned: t("mobile.jobControl.quoteReturned"),
    change_in_review: t("mobile.jobControl.changeInReview"), change_returned: t("mobile.jobControl.changeReturned"),
    change_approved: t("mobile.jobControl.changeApproved"), payment_corrected: t("mobile.jobControl.paymentCorrected"),
  };
  return <Card>
    <Copy variant="sectionTitle">{t("mobile.jobHome.history")}</Copy>
    {!history.length && <Copy>{t("mobile.jobHome.noHistory")}</Copy>}
    {[...history, ...earlier].map(item =>
      <Stamp key={`${item.kind}:${item.recordId}`} title={labels[item.kind]} attribution={item.by ?? undefined} time={stampTime(format, item.at, siteZone)}
        kind={item.kind === "signed_off" || item.kind === "paid" || item.kind === "quote_approved" || item.kind === "change_approved" ? "decision" : "system"} />)}
    {status === "loading" && <Copy>{t("mobile.foremanHome.loading")}</Copy>}
    {status === "error" && onRetry && <Button variant="quiet" label={t("mobile.foremanHome.retry")} onPress={onRetry} />}
    {onEarlier && <Button variant="neutral" label={t("mobile.jobControl.earlierHistory")} onPress={onEarlier} />}
  </Card>;
}
