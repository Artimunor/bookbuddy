import { getJobsRoute, type JobsPage } from "@plannearby/api-contract";
import { JOURNEY_STEPS } from "@plannearby/domain";
import { useRouter, type Href } from "expo-router";
import { useRef, useState, type ComponentRef } from "react";
import { ScrollView, View } from "react-native";
import { useRemote, type CachedRead } from "../../api";
import { useFormat, useT } from "../../i18n";
import { tradeName } from "../../i18n/trade";
import { useSession } from "../../session";
import { Badge, BookingCard, Button, Card, IdentityChip, Screen, ScreenSkeleton, SegmentedControl } from "../../ui/controls";
import { usePullRefresh } from "../../ui/controls/pull-refresh";
import { controlMetrics, Copy } from "../../ui/controls/shared";
import { JobLine, LiveCapsule, type LiveCapsuleState } from "../../ui/live";
import { useBeaconTheme } from "../../ui/theme";
import { siteWindow } from "../c-01/clock";
import { journeyLabels } from "../c-01/common";
import { useRefreshable } from "../c-01/refreshable";
import { siteTime, stageLabel, visitLabel } from "../f-01/Screen";

const liveCapsuleStates: Record<NonNullable<Extract<JobsPage, { audience: "foreman" }>["live"]>["visit"]["status"], LiveCapsuleState> = {
  confirmed: "crewConfirmed", on_the_way: "onTheWay", on_site: "onSite", working: "working",
  finished: "finished", cover_arranging: "coverBeingArranged", paused: "paused",
};

type Jobs = Extract<JobsPage, { audience: "foreman" }>;
type CachedJobs = Extract<CachedRead<"jobs_list">, { audience: "foreman" }>;
type Segment = "incoming" | "active" | "past";
type Status = "idle" | "loading" | "ready" | "error" | "offline";
type JobRow = Jobs["list"]["items"][number];
type Pagination = { cursor: string; previous: JobRow[] };
export default function ForemanJobs() {
  const { session } = useSession();
  return <JobsRoute key={`${session?.sessionId}:${session?.activeContext?.contextId}`} />;
}

function JobsRoute() {
  const [segment, setSegment] = useState<Segment>("active");
  const [pagination, setPagination] = useState<Partial<Record<Segment, Pagination>>>({});
  const current = pagination[segment];
  const remote = useRefreshable(useRemote(getJobsRoute, { query: { segment } }, { cache: { kind: "jobs_list" } }), segment);
  const next = useRemote(getJobsRoute, { query: { segment, cursor: current?.cursor } }, { enabled: !!current });
  const router = useRouter(); const { bootstrap } = useSession();
  const data = remote.status === "ready" && remote.data?.audience === "foreman" ? remote.data : null;
  const cached = remote.status === "offline" && remote.data?.audience === "foreman" ? remote.data : null;
  const nextPage = next.status === "ready" && next.data?.audience === "foreman" && next.data.list.segment === segment ? next.data : null;
  const page = current ? nextPage : data;
  const cursor = page?.page.hasMore ? page.page.cursor : null;
  const pageStatus = current ? next.status : "idle";
  const items = current ? [...current.previous, ...(nextPage?.list.items ?? [])] : data?.list.items;
  return <JobsView
    data={data} items={items} cached={cached} lastConfirmedAt={remote.status === "offline" ? remote.lastConfirmedAt : null}
    segment={segment} onSegment={setSegment} status={remote.status} name={bootstrap?.account.displayName ?? ""}
    onRetry={() => { void remote.refresh(); }}
    // Later pages were cut from the old first page, so a pull starts again from the first one.
    onRefresh={() => { setPagination(state => ({ ...state, [segment]: undefined })); return remote.refresh(); }}
    pageStatus={pageStatus}
    onMore={cursor && items ? () => setPagination(state => ({ ...state, [segment]: { cursor, previous: items } })) : undefined}
    onRetryMore={() => { void next.refresh(); }}
    onNavigate={path => router.push(path as Href)}
  />;
}
export function JobsView({ data, items = data?.list.items ?? [], cached, lastConfirmedAt, segment, onSegment, status, name, onRetry, onRefresh, pageStatus, onMore, onRetryMore, onNavigate }: {
  data: Jobs | null; items?: JobRow[]; cached?: CachedJobs | null; lastConfirmedAt?: number | null; segment: Segment;
  onSegment: (value: Segment) => void; status: Status; name: string; onRetry: () => void; onRefresh?: () => Promise<unknown>;
  pageStatus?: Status; onMore?: () => void; onRetryMore?: () => void; onNavigate: (path: string) => void;
}) {
  const t = useT(); const format = useFormat();
  const { space, field } = useBeaconTheme();
  const gap = controlMetrics(field).controlGap;
  const scrollOffsets = useRef<Partial<Record<Segment, number>>>({});
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const refreshControl = usePullRefresh(onRefresh);
  const restored = useRef<Segment | null>(null);
  const labels = { incoming: t("mobile.foremanHome.incoming"), active: t("mobile.foremanHome.active"), past: t("mobile.foremanHome.past") };
  const counts = { incoming: data?.incomingCount, active: data?.activeCount, past: data?.pastCount };
  const options = (["incoming", "active", "past"] as const).map(value => ({ value, label: data && status === "ready" ? t("mobile.foremanHome.count", { label: labels[value], count: counts[value] ?? 0 }) : labels[value] }));
  const labelsForLine = journeyLabels(t);
  const flags = {
    crew_gap: { label: t("mobile.foremanHome.gap"), tone: "critical" },
    open_change: { label: t("mobile.foremanJobs.openChange"), tone: "attention" },
    open_problem: { label: t("mobile.jobHome.problemOpen"), tone: "critical" },
    unpaid_bill: { label: t("mobile.foremanJobs.unpaidBill"), tone: "attention" },
  } as const;
  const live = data?.live;
  const liveBand = live && (live.visit.arrival ?? live.visit.window);
  const liveClock = live && liveBand ? siteWindow(format, liveBand.startsAt, liveBand.endsAt, live.siteZone) : null;
  const liveTime = liveClock ? [liveClock.date, liveClock.time].filter(Boolean).join(" · ") : undefined;
  const zoneClock = data ? format.siteTime(Date.now(), data.siteZone) : null;
  const subtitle = data ? [data.businessName, zoneClock?.kind === "available" ? format.zoneLabel(data.siteZone, zoneClock.site) : data.siteZone].filter(Boolean).join(" · ") : undefined;
  const line = (journey: JobRow["journey"], current: 0 | 1 | 2 | 3 | 4 | 5, label: string, isLive = false) =>
    <JobLine kind="journey" steps={labelsForLine} current={current} accessibilityLabel={label} compact pulse={false}
      activity={journey.complete ? "finished" : isLive ? "live" : "quiet"}
      status={journey.cancelled ? { state: "cancelled", label: t("mobile.foremanHome.cancelled") } : undefined} />;
  const livePill = live && <View style={{ paddingHorizontal: space.contentInset, paddingVertical: space.grid[2] }}>
    <LiveCapsule size="pill" state={liveCapsuleStates[live.visit.status]} stateLabel={visitLabel(t, live.visit.status)} source={tradeName(t, live.title) ?? live.reference} time={liveClock?.time ?? liveTime} zoneLine={liveClock?.zone} provenance=""
      accessibilityLabel={[live.reference, visitLabel(t, live.visit.status), liveTime].filter(Boolean).join(", ")} onPress={() => onNavigate(`/f/jobs/${live.jobId}`)} />
  </View>;
  return <Screen title={t("mobile.foremanHome.jobs")} subtitle={subtitle} scroll={false} dock={livePill}
    identity={<IdentityChip name={name || t("mobile.foremanHome.foreman")} initials={name.split(/\s+/).map(x => x[0]).join("").slice(0,2)} person="personB" context={[t("mobile.foremanHome.foreman"), data?.businessName].filter(Boolean).join(" · ")} accessibilityLabel={t("mobile.foremanHome.profile")} onPress={() => onNavigate("/you")} />}
    bell={<Button variant="neutral" iconOnly glyph="bell" badgeCount={data?.unreadCount} label={t("mobile.foremanHome.bell", { count: data?.unreadCount ?? 0 })} onPress={() => onNavigate("/notifications")} />}>
    <View style={{ paddingHorizontal: space.contentInset, paddingTop: space.grid[2], gap }}>
      <SegmentedControl hideLabel label={t("mobile.foremanHome.stages")} options={options} value={segment}
        onChange={next => { if (next !== segment) { restored.current = null; onSegment(next); } }} />
    </View>
    <ScrollView key={segment} ref={list} refreshControl={refreshControl} contentContainerStyle={{ padding: space.contentInset, gap }} scrollEventThrottle={64}
      onContentSizeChange={() => {
        if ((!data && !cached) || restored.current === segment) return;
        restored.current = segment;
        const y = scrollOffsets.current[segment];
        if (y) list.current?.scrollTo({ y, animated: false });
      }}
      onScroll={event => {
        if (restored.current === segment) scrollOffsets.current[segment] = Math.max(0, event.nativeEvent.contentOffset.y);
      }}>
    {(status === "loading" || status === "idle") && !data && <ScreenSkeleton />}
    {status === "offline" && <><Copy>{t("mobile.foremanHome.offline")}</Copy>{cached && lastConfirmedAt != null && <Copy>{t("shared.status.lastConfirmed", { time: siteTime(format, lastConfirmedAt, cached.siteZone) })}</Copy>}</>}
    {status === "error" && <><Copy>{t("mobile.foremanHome.unavailable")}</Copy><Button label={t("mobile.foremanHome.retry")} onPress={onRetry} /></>}
    {cached && status === "offline" && cached.list.segment === segment && cached.list.items.map(job => {
      const stage = stageLabel(t, job.journey.step, job.journey.cancelled);
      const current = JOURNEY_STEPS.indexOf(job.journey.step) as 0 | 1 | 2 | 3 | 4 | 5;
      return <Card key={job.jobId}>
        <Copy variant="sectionTitle">{tradeName(t, job.title) ?? t("mobile.foremanHome.untitled")}</Copy><Copy>{job.reference}</Copy><Copy>{stage}</Copy>
        <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{line(job.journey, current, stage)}</View>
        {"nextVisit" in job && job.nextVisit && <Copy>{siteTime(format, job.nextVisit.window.startsAt, job.siteZone)}</Copy>}
        {"handoff" in job && job.handoff && <Copy>{t("mobile.foremanHome.replyBy", { time: siteTime(format, job.handoff.expiresAt, job.siteZone) })}</Copy>}
        {"submittedAt" in job && job.submittedAt != null && <Copy>{t("mobile.foremanHome.waitingSince", { time: siteTime(format, job.submittedAt, job.siteZone) })}</Copy>}
      </Card>;
    })}
    {data && status === "ready" && data.list.segment === segment && <>
      {!items.length && <Copy>{segment === "incoming" ? t("mobile.foremanHome.emptyIncoming") : segment === "active" ? t("mobile.foremanHome.emptyActive") : t("mobile.foremanHome.emptyPast")}</Copy>}
      {items.map(job => {
        const title = tradeName(t, job.title) ?? t("mobile.foremanHome.untitled");
        const incoming = "source" in job;
        const handoff = "handoff" in job ? job.handoff : null;
        const submittedAt = "submittedAt" in job ? job.submittedAt : null;
        const customerName = "customerName" in job ? job.customerName : null;
        const isLive = !incoming && segment === "active" && job.live;
        const liveStatus = isLive && live?.jobId === job.jobId ? visitLabel(t, live.visit.status) : null;
        const stage = [stageLabel(t, job.journey.step, job.journey.cancelled), liveStatus].filter(Boolean).join(" · ");
        const current = JOURNEY_STEPS.indexOf(job.journey.step) as 0 | 1 | 2 | 3 | 4 | 5;
        const step = job.journey.cancelled ? stage : t("mobile.customerHome.step", { step: current + 1, stage });
        const next = incoming ? handoff ? t("mobile.foremanHome.replyBy", { time: siteTime(format, handoff.expiresAt, job.siteZone) })
            : submittedAt == null ? undefined : t("mobile.foremanHome.waitingSince", { time: siteTime(format, submittedAt, job.siteZone) })
          : segment === "past" ? (job.finalAt == null ? undefined : siteTime(format, job.finalAt, job.siteZone))
          : liveStatus && liveTime ? liveTime
          : job.nextStep?.kind === "assign_crew" ? t("mobile.jobControl.assign")
          : job.nextStep?.kind === "write_quote" ? t("mobile.foremanJobs.writeQuote")
          : job.nextVisit ? t("mobile.jobHome.nextVisit", { time: siteTime(format, job.nextVisit.window.startsAt, job.siteZone) }) : undefined;
        const place = "town" in job ? job.town : incoming ? t("mobile.foremanHome.openRequest") : job.place.alias;
        const jobFlags = incoming || segment !== "active" ? [] : job.flags;
        const stageTone = job.journey.cancelled ? "critical"
          : (isLive || job.journey.step === "signed_off" || job.journey.step === "paid") ? "success"
          : (incoming || job.journey.step === "requested") ? "attention" : "info";
        return <BookingCard key={handoff ? handoff.handoffId : job.jobId} title={title}
          place={[job.reference, place, customerName].filter(Boolean).join(" · ")} stage={stage} next={next} tone={stageTone}
          progress={<>{line(job.journey, current, step, isLive)}
            {!!jobFlags.length && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
              {jobFlags.map(flag => <Badge key={flag} {...flags[flag]} />)}
            </View>}</>}
          accessibilityLabel={[title, place, customerName, step, next, ...jobFlags.map(flag => flags[flag].label)].filter(Boolean).join(", ")}
          onPress={() => onNavigate(handoff ? `/f/intake/${handoff.handoffId}` : incoming ? `/f/requests/${job.jobId}` : `/f/jobs/${job.jobId}`)} />;
      })}
      {pageStatus === "loading" && <Copy>{t("mobile.foremanHome.loading")}</Copy>}
      {pageStatus === "error" && <><Copy>{t("mobile.foremanHome.unavailable")}</Copy>{onRetryMore && <Button label={t("mobile.foremanHome.retry")} onPress={onRetryMore} />}</>}
      {onMore && <Button variant="neutral" label={t("mobile.foremanJobs.more")} onPress={onMore} />}
    </>}
    </ScrollView>
  </Screen>;
}
