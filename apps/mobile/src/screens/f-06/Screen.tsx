import { getBusinessScheduleRoute, proposeVisitWindowsRoute, type BusinessSchedule } from "@plannearby/api-contract";
import { uuid } from "expo";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useCommand, useRemote, useSeedRemote } from "../../api";
import { useT } from "../../i18n";
import { useSession } from "../../session";
import { addDays, siteDate } from "../../ui/controls/calendar";
import { holdRead, type Held } from "../../ui/controls/hold-read";
import { useLocalDraft } from "../f-04/draft";
import { confirmAction } from "../s-17/confirmAction";
import { ScheduleView, type Window } from "./View";
import { missingWeek, openingWeek } from "./weeks";

const emptyDraft: { windows: Window[] } = { windows: [] };
export default function ForemanSchedule() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>(); const { session } = useSession();
  return <ScheduleRoute key={`${session?.sessionId}:${session?.activeContext?.contextId}:${jobId}`} />;
}
function ScheduleRoute() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>(); const { session, bootstrap } = useSession(); const router = useRouter(); const t = useT();
  const businessId = session?.activeContext?.businessId ?? "";
  const local = useLocalDraft(`schedule:${jobId ?? "missing"}`, emptyDraft); const windows = local.value.windows;
  const params = { b: businessId }; const query = { jobId: jobId ?? "" };
  // Null until the draft is read: the first request already names the week its windows need.
  const [week, setWeek] = useState<{ of?: string } | null>(null);
  useEffect(() => { if (local.loaded) setWeek(current => current ?? { of: openingWeek(local.value.windows, Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone) }); }, [local.loaded, local.value]);
  const remote = useRemote(getBusinessScheduleRoute, { params, query: { ...query, weekOf: week?.of } }, { enabled: !!businessId && !!jobId && !!week });
  const command = useCommand(proposeVisitWindowsRoute);
  const [newVisitId] = useState(() => uuid.v4());
  const [changing, setChanging] = useState(false);
  // The week on screen stays while another loads: the form that asked for it must not vanish.
  // Another week starts idle. The key of this route drops what is held with the session it was read in.
  const weekStatus = remote.status === "idle" ? "loading" : remote.status;
  const held = useRef<Held>(null); const kept = holdRead(held.current, { status: weekStatus, data: remote.data }, "schedule"); held.current = kept.held;
  const data = kept.view.status === "ready" ? kept.view.data : null; const visit = data?.visit;

  // Unsent windows in other weeks need the crew's hours there too. Those weeks are read behind the one on screen, one
  // after another, until the foreman chooses a week, a day or a window: from then on the screen follows only them.
  const [filling, setFilling] = useState(true);
  const [behind, setBehind] = useState<string | null>(null);
  const other = useRemote(getBusinessScheduleRoute, { params, query: { ...query, weekOf: behind ?? undefined } }, { enabled: !!businessId && !!jobId && !!behind });
  const days = useRef(new Map<string, Extract<BusinessSchedule["capacity"], { state: "ready" }>["days"][number]>());
  const read = useRef(new Set<string>());
  if (behind && other.status === "ready") {
    read.current.add(behind);
    if (other.data.capacity.state === "ready") for (const day of other.data.capacity.days) days.current.set(day.date, day);
  }
  if (data?.capacity.state === "ready") for (const day of data.capacity.days) days.current.set(day.date, day);
  else if (data) days.current.clear();
  if (week?.of && remote.status === "ready") read.current.add(week.of);
  const booked = visit?.bookedWindow; const revised = booked?.crewAvailability === "no_crew_available";
  const proposing = !booked || revised || changing;
  // From what is on screen, so a refresh of it does not start a failed week again.
  const missing = filling && proposing && data?.capacity.state === "ready"
    ? missingWeek(windows, { now: Date.now(), zone: data.siteZone, days: days.current, read: read.current }) : null;
  const missingWeekOf = missing?.week ?? null; const show = missing?.earliest ?? false;
  useEffect(() => {
    if (show && missingWeekOf) setWeek({ of: missingWeekOf });
    // A request already sent when the foreman takes over still brings its answer.
    else if (filling || other.status !== "loading") setBehind(missingWeekOf);
  }, [missingWeekOf, show, filling, other.status]);
  const behindStopped = !!missing && missing.week === behind && (other.status === "error" || other.status === "offline");
  const status = weekStatus !== "ready" ? weekStatus : behindStopped ? other.status : missing || other.status === "loading" ? "loading" : "ready";

  const seedRemote = useSeedRemote();
  const firstWeek = week && !week.of && remote.status === "ready" && remote.data.capacity.state === "ready" ? remote.data.capacity.days[0]?.date : undefined;
  // The first read may name no week. Known by its date as well, that week is not fetched again on the way back.
  useEffect(() => { if (firstWeek && remote.status === "ready") seedRemote(getBusinessScheduleRoute, { params, query: { ...query, weekOf: firstWeek } }, remote.data, remote.lastConfirmedAt); }, [firstWeek, remote.data]);
  const capacity = (w: Window) => { const day = data?.capacity.state === "ready" ? days.current.get(siteDate(w.startsAt, data.siteZone)) : undefined; if (!day) return null; return { free: day.lanes.filter(lane => lane.available.some(a => a.startsAt <= w.startsAt && a.endsAt >= w.endsAt) && !lane.busy.some(b => b.startsAt < w.endsAt && b.endsAt > w.startsAt)).length, total: day.lanes.length }; };
  function chooseWeek(delta: number) {
    if (data?.capacity.state !== "ready") return;
    setFilling(false);
    // A day of the week on screen, chosen while only other weeks were being read.
    if (!delta && remote.status === "ready") return;
    setWeek({ of: addDays(data.capacity.days[0]!.date, 7 * delta) });
  }
  const busy = command.state === "sending" || command.state === "checking";
  function send() {
    if (!data || status !== "ready" || !data.approvedQuote || !jobId || !windows.length || busy || windows.some(w => !capacity(w)?.free || w.startsAt <= Date.now())) return;
    confirmAction(router, { title: revised ? t("mobile.crewSchedule.newVisit") : t("mobile.crewSchedule.sendWindows"), actionLabel: revised ? t("mobile.crewSchedule.newVisit") : t("mobile.crewSchedule.sendWindows"), actionLabelKey: revised ? "mobile.crewSchedule.newVisit" : "mobile.crewSchedule.sendWindows", item: data.job.reference, actor: bootstrap?.account.displayName ?? "", role: session?.activeContext?.businessName ?? "", effects: [t("mobile.crewSchedule.proposalEffect")], onReview: () => {}, onConfirm: async () => { const result = await command.run({ params: { j: jobId }, body: { expectedRevision: visit?.revision ?? 0, payload: { visitId: visit?.id ?? newVisitId, approvedQuoteVersionId: data.approvedQuote!.id, purpose: booked ? { kind: "agreement", replacesWindowId: booked.id, requestId: visit?.rescheduleRequest?.id ?? null } : { kind: "booking", visitKind: visit?.kind ?? "work", requestId: visit?.rescheduleRequest?.id ?? null }, windows: windows.map(w => ({ ...w, expiresAt: Math.min(w.startsAt, Date.now() + 86400000) })) } } }); if (result.ok) { await local.remove().catch(() => {}); router.replace(`/f/jobs/${jobId}` as Href); return "confirmed"; } return "delivery" in result.error && result.error.delivery === "unknown" ? "uncertain" : "invalidated"; } });
  }
  return <ScheduleView data={data} status={status} windows={windows} capacity={capacity} busy={busy} checking={command.state === "checking"} failed={command.state === "failed" || command.state === "conflict"} onBack={() => router.back()} onRetry={() => void (behindStopped ? other : remote).refresh()} onWeek={chooseWeek} changing={changing} onChange={() => setChanging(true)} onWindows={next => { setFilling(false); local.change({ windows: next }); }} onSend={send} />;
}
