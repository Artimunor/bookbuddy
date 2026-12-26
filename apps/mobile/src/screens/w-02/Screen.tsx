import { listShiftsRoute, type ShiftAgenda } from "@plannearby/api-contract";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { useRemote, type CachedRead } from "../../api";
import { useFormat, useT } from "../../i18n";
import { tradeBeside, tradeName } from "../../i18n/trade";
import { Button, Card, Screen, SegmentedControl } from "../../ui/controls";
import { useProjectionList, useRepository, useTopicRevision, useVisibilityGeneration } from "../../repository/hooks";
import { Copy } from "../../ui/controls/shared";
import { siteWindow } from "../c-01/clock";
import { useRefreshable } from "../c-01/refreshable";
import { nowProgress, type NowProgress } from "../w-01/progress";

type Segment = ShiftAgenda["segment"];
type Status = "idle" | "loading" | "ready" | "error" | "offline";
type Agenda = ShiftAgenda | CachedRead<"shift_agenda">;
export default function ShiftsScreen() {
  const [segment, setSegment] = useState<Segment>("upcoming");
  const visibility = useVisibilityGeneration(useRepository());
  // Rows of earlier pages live in state, where nothing else would drop what this account may no longer show.
  return <Shifts key={visibility} segment={segment} onSegment={setSegment} />;
}
function Shifts({ segment, onSegment }: { segment: Segment; onSegment: (segment: Segment) => void }) {
  const [cursor, setCursor] = useState<string | undefined>();
  const [previous, setPrevious] = useState<Array<Agenda["rows"][number]>>([]);
  const changes = useTopicRevision(useRepository(), "shifts");
  const [seen, setSeen] = useState(changes);
  // Rows of earlier pages are not read again, so a change starts over from the first page.
  if (seen !== changes) { setSeen(changes); setPrevious([]); setCursor(undefined); }
  const remote = useRefreshable(useRemote(listShiftsRoute, { query: { segment, cursor } }, { cache: { kind: "shift_agenda" }, followShifts: true }), `${segment}:${cursor ?? ""}`);
  const own = useProjectionList("worker_field_shift");
  const router = useRouter();
  return <ShiftsView data={remote.data} progress={assignmentId => nowProgress(own.find(({ id }) => id === assignmentId))} previous={previous} status={remote.status} lastConfirmedAt={remote.lastConfirmedAt} segment={segment} onSegment={next => { setPrevious([]); setCursor(undefined); onSegment(next); }} onRetry={() => void remote.refresh()}
    // Pages after the first were appended to older ones; a pull goes back to the first page, which the read refreshes once it is stale.
    onRefresh={() => { if (!cursor) return remote.refresh(); setPrevious([]); setCursor(undefined); return Promise.resolve(); }} onMore={() => { if (remote.status !== "ready" || !remote.data.hasMore || !remote.data.cursor) return; const page = remote.data; setPrevious(rows => [...rows, ...page.rows]); setCursor(page.cursor!); }} onNavigate={path => router.push(path as Href)} />;
}
export function ShiftsView({ data, progress = () => 0, previous = [], status, lastConfirmedAt, segment, onSegment, onRetry, onRefresh, onMore, onNavigate }: { data: Agenda | null; progress?: (assignmentId: string) => NowProgress; previous?: Array<Agenda["rows"][number]>; status: Status; lastConfirmedAt: number | null; segment: Segment; onSegment: (s: Segment) => void; onRetry: () => void; onRefresh?: () => Promise<unknown>; onMore?: () => void; onNavigate: (path: string) => void }) {
  const t = useT(); const format = useFormat();
  const labels = { upcoming: t("mobile.crewSchedule.upcoming"), offers: t("mobile.crewSchedule.offers"), past: t("mobile.crewSchedule.past") };
  const outcomes = { completed: t("mobile.foremanHome.finished"), cancelled: t("mobile.customerHome.cancelled"), dropped: t("mobile.foremanHome.dropped"), released: t("mobile.crewSchedule.assignmentReleased") };
  const stages: Record<NowProgress, string> = { 0: t("mobile.crewSchedule.confirmed"), 1: t("mobile.liveShift.onWay"), 2: t("mobile.liveShift.onSite"), 4: t("mobile.liveShift.departed") };
  const rows = [...(status === "offline" ? [] : previous), ...(data?.segment === segment ? data.rows : [])];
  const loading = status === "idle" || status === "loading";
  return <Screen title={t("mobile.crewSchedule.shifts")} loading={loading && !rows.length} onRefresh={onRefresh}>
    <Button label={t("mobile.crewSchedule.availability")} variant="quiet" onPress={() => onNavigate("/w/availability")} />
    <SegmentedControl label={t("mobile.crewSchedule.shifts")} hideLabel value={segment} onChange={onSegment} options={(["upcoming", "offers", "past"] as const).map(value => ({ value, label: value === "upcoming" && data?.segment === "upcoming" && status === "ready" ? `${labels[value]} · ${data.total}` : labels[value] }))} />
    {loading && rows.length > 0 && <Copy>{t("mobile.crewSchedule.loading")}</Copy>}
    {status === "offline" && <><Copy>{t("mobile.crewSchedule.offline")}</Copy>{lastConfirmedAt !== null && rows[0] && <Copy>{t("shared.status.lastConfirmed", { time: format.lines(lastConfirmedAt, rows[0].kind === "shift" ? rows[0].shift.siteZone : rows[0].siteZone)?.site ?? "" })}</Copy>}</>}
    {data && data.segment === segment && rows.length === 0 && status === "ready" && <Copy>{segment === "upcoming" ? t("mobile.crewSchedule.emptyUpcoming") : segment === "offers" ? t("mobile.crewSchedule.emptyOffers") : t("mobile.crewSchedule.emptyPast")}</Copy>}
    {rows.map(row => {
      const shift = row.kind === "shift" ? row.shift : row;
      const clock = siteWindow(format, shift.startsAt, shift.endsAt, shift.siteZone);
      const when = clock ? [clock.date, `${clock.time} ${clock.zone}`].filter(Boolean).join(" · ") : "";
      if (row.kind === "shift") {
        const s = row.shift;
        const doing = tradeBeside(t, s.job.title, "task" in s && typeof s.task === "string" ? s.task : s.skill);
        return <Card key={row.assignment.id}>
          <Copy variant="sectionTitle">{tradeName(t, s.job.title)}</Copy><Copy variant="supporting">{[s.job.reference, when].filter(Boolean).join(" · ")}</Copy>
          {doing && <Copy>{doing}</Copy>}
          <Copy>{"outcome" in row ? outcomes[row.outcome] : stages[progress(row.assignment.id)]}</Copy>
          {!("outcome" in row) && <Button label={t("mobile.crewSchedule.openShift")} variant="quiet" onPress={() => onNavigate(`/w/shifts/${s.id}?assignmentId=${encodeURIComponent(row.assignment.id)}`)} />}
        </Card>;
      }
      const gapId = row.source === "cover" && "gapId" in row && typeof row.gapId === "string" ? row.gapId : null;
      return <Card key={row.id}><Copy variant="sectionTitle">{row.areaName}</Copy><Copy variant="supporting">{when}</Copy>{"task" in row && typeof row.task === "string" && <Copy>{tradeName(t, row.task)}</Copy>}<Copy>{row.state === "awaiting_confirmation" ? t("mobile.crewSchedule.waiting") : t("mobile.crewSchedule.offer")}</Copy><Button label={t("mobile.crewSchedule.openOffer")} variant="quiet" disabled={row.source === "cover" && !gapId} onPress={() => onNavigate(`/w/offers/${row.id}${gapId ? `?gapId=${encodeURIComponent(gapId)}` : ""}`)} /></Card>;
    })}
    {status === "error" && <><Copy>{t("mobile.crewSchedule.error")}</Copy><Button label={t("mobile.crewSchedule.retry")} onPress={onRetry} /></>}
    {data?.hasMore && status === "ready" && onMore && <Button label={t("mobile.crewSchedule.more")} onPress={onMore} />}
  </Screen>;
}
