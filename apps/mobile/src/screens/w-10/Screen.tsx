import { visitTripRange } from "@plannearby/domain";
import { nextTripEdge, tripOffer } from "./share";
import { uuid } from "expo";
import { useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Platform, Pressable, View, useWindowDimensions } from "react-native";
import { useFormat, useT } from "../../i18n";
import { useAttendanceStatus } from "../../repository/hooks";
import { useSession } from "../../session";
import { initialShare, rememberShare, useOffScreenNote, useTrip } from "../../system/trip";
import type { Departure } from "../../system/trip/controller";
import { Button, Card, Dock, Sheet, SwitchRow, TextField } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { BeaconThemeProvider, useBeaconTheme } from "../../ui/theme";
import { siteWindow } from "../c-01/clock";
import { wallInstant } from "../w-08/Screen";
import { NativePicker } from "../w-08/NativePicker";
import { LiveShiftView, useFieldShift, type FieldShift } from "../w-04/Screen";

const shareByDefault = true;

type Band = { startsAt: number; endsAt: number };
const dayFormatters = new Map<string, Intl.DateTimeFormat>();
function formatIsoDay(instant: number, zone: string) {
  let formatter = dayFormatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
    dayFormatters.set(zone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export default function DepartScreen() { return <BeaconThemeProvider field><DepartRoute /></BeaconThemeProvider>; }
function DepartRoute() {
  const f = useFieldShift(); const router = useRouter(); const attendance = useAttendanceStatus(f.assignmentId);
  const { bootstrap, session } = useSession();
  const { trip, pending, departure, offScreen, start, depart, retryDeparture, requestAccess } = useTrip();
  const [earlier] = useState(departure);
  // One still open belongs to whoever opens the sheet again; one answered before that is history.
  const current = departure?.assignmentId === f.assignmentId && (departure !== earlier || open(departure)) ? departure : null;
  const recorded = current?.state === "recorded";
  useEffect(() => { if (recorded) void f.refresh(); }, [recorded]);
  const accountId = session?.accountId;
  const [share, setShare] = useState<boolean | null>(null);
  const [shareRefused, setShareRefused] = useState(false);
  const sharing = !!trip && !pending && trip.visitId === f.data?.visitId;
  const [now, setNow] = useState(Date.now);
  const booked = f.data?.bookedWindow;
  useEffect(() => {
    const edge = booked ? nextTripEdge(booked, now) : null;
    // Estimate options are rounded to the clock, and the offer to share appears and ends at fixed moments: a sheet left open must follow both.
    const wait = Math.min(edge === null ? Infinity : edge - now + 1, 30_000);
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [booked?.startsAt, booked?.endsAt, now]);
  const viewerZone = bootstrap?.preferences.twoClock ? bootstrap.preferences.displayZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
  const back = () => router.canGoBack() ? router.back() : router.replace(`/w/shifts/${f.shiftId}?assignmentId=${encodeURIComponent(f.assignmentId)}` as Href);
  useEffect(() => {
    if (!accountId) return;
    let live = true;
    void initialShare(accountId, shareByDefault).then(on => { if (live) setShare(current => current ?? on); });
    return () => { live = false; };
  }, [accountId]);
  function refuse() { setShare(false); setShareRefused(true); }
  async function changeShare(next: boolean) {
    setShare(next); setShareRefused(false);
    if (accountId) void rememberShare(accountId, next);
    if (next && !await requestAccess()) refuse();
  }
  function send(band: Band, shared: boolean) {
    if (!f.data || share === null || f.offline || f.data.state !== "confirmed" || attendance.arrival || f.data.attendance.arrival || open(current) || band.endsAt <= Date.now()) return;
    depart({ params: { id: f.assignmentId }, body: { operationId: uuid.v4(), payload: { id: uuid.v4(), band, expectedAudience: f.data.isLead ? "crew_and_customer" : "crew_only" } } });
    if (shared) void start({ visitId: f.data.visitId, assignmentId: f.assignmentId }, visitTripRange(f.data.bookedWindow)).then(outcome => { if (outcome === "denied") refuse(); });
  }
  return <><LiveShiftView {...f} attendance={attendance} onBack={back} onNavigate={path => router.push(path as Href)} onRetry={() => void f.refresh()} /><DepartSheet data={f.data} offline={f.offline} arrived={!!(attendance.arrival || f.data?.attendance.arrival)} departure={current} share={share} shareRefused={shareRefused} notificationsOff={offScreen === "refused"} sharing={sharing} onShareChange={next => void changeShare(next)} onSend={send} onRetry={retryDeparture} onClose={back} now={now} viewerZone={viewerZone} /></>;
}
const open = (departure: Departure | null) => departure?.state === "sending" || departure?.state === "unanswered";
export function DepartSheet({ data, offline, arrived, departure, share, shareRefused, notificationsOff, sharing, onShareChange, onSend, onRetry, onClose, now, viewerZone }: { data: FieldShift | null; offline: boolean; arrived: boolean; departure: Departure | null; share: boolean | null; shareRefused: boolean; notificationsOff: boolean; sharing: boolean; onShareChange: (share: boolean) => void; onSend: (band: Band, shared: boolean) => void; onRetry: () => void; onClose: () => void; now: number; viewerZone?: string }) {
  const t = useT(); const offScreenNote = useOffScreenNote(); const format = useFormat(); const { color, radius, space } = useBeaconTheme(); const { fontScale } = useWindowDimensions();
  const [minutes, setMinutes] = useState(15); const [other, setOther] = useState(false); const [custom, setCustom] = useState("");
  const [base, setBase] = useState(() => Math.floor(now / 300000) * 300000);
  useEffect(() => {
    const bucket = Math.floor(now / 300000) * 300000;
    if (bucket !== base && (now - base >= 300000 || now < base)) setBase(bucket);
  }, [now, base]);
  const zone = data?.siteZone ?? "UTC";
  const date = formatIsoDay(now, zone); const customAt = other ? wallInstant(date, custom, zone) : null; const center = other ? customAt : base + minutes * 60000;
  const band = center === null ? null : { startsAt: center - 5 * 60000, endsAt: center + 5 * 60000 };
  const clock = (window: Band) => siteWindow(format, window.startsAt, window.endsAt, zone, viewerZone);
  const estimate = band && clock(band);
  const booked = data && clock(data.bookedWindow);
  const previous = data?.estimate && clock(data.estimate.band);
  const busy = departure?.state === "sending"; const unanswered = departure?.state === "unanswered"; const receipt = departure?.state === "recorded" ? departure : null; const sent = !!receipt;
  const fixed = busy || unanswered || sent;
  const tooLate = !!data && now >= visitTripRange(data.bookedWindow).closesAt;
  const eligible = !!data && !tooLate && share !== null && data.state === "confirmed" && !offline && !arrived && !fixed && !!band && band.endsAt > now && (!other || (customAt !== null && customAt > now));
  const { shareable, starts } = data ? tripOffer(data.bookedWindow, now, share, sharing) : { shareable: false, starts: false };
  const action = data?.estimate ? starts ? t("mobile.briefing.sendUpdateShare") : t("mobile.briefing.sendUpdate")
    : starts ? t("mobile.briefing.sendWayShare") : t("mobile.briefing.sendWay");
  const choosing = shareable && !sharing && !unanswered && !sent;
  const shareOption = choosing || (shareRefused && !sharing) ? <Card dense>
    {choosing && <SwitchRow glyph="pin" label={t("mobile.liveMap.shareToggle")} value={!!share} disabled={busy || offline || share === null} onValueChange={onShareChange} />}
    {shareRefused && <Copy accessibilityRole="alert">{t("mobile.liveMap.permissionError")}</Copy>}
    {shareRefused && Platform.OS !== "web" && <Button variant="quiet" label={t("mobile.media.openSettings")} onPress={() => { void Linking.openSettings(); }} />}
  </Card> : undefined;
  return <Sheet visible title={t("mobile.briefing.depart")} closeLabel={t("mobile.liveShift.close")} onClose={onClose} dock={<Dock context={offline && !unanswered && !sent ? t("mobile.briefing.notSent") : undefined} option={shareOption} primary={sent ? { label: t("mobile.liveShift.backToShift"), onPress: onClose } : unanswered ? { label: t("mobile.liveShift.retry"), onPress: onRetry, disabled: offline, live: true } : { label: action, onPress: () => { if (band) onSend(band, starts); }, disabled: !eligible, busy, live: true }} />}>
    {!data && <Copy>{t("mobile.liveShift.unavailable")}</Copy>}
    {tooLate && !arrived && !sent && <Copy>{t("mobile.liveShift.notEligible")}</Copy>}
    {data && <>
      <View style={{ gap: space.grid[1] }}>
        <Copy variant="label">{data.job.reference} · {data.job.title ?? data.task}</Copy>
        {booked && <Copy variant="supporting" style={{ color: color.muted }}>{[booked.date, booked.time, booked.zone].filter(Boolean).join(" · ")}</Copy>}
        {booked?.viewer && <Copy variant="supporting" style={{ color: color.muted }}>{booked.viewer}</Copy>}
      </View>
      {previous && !arrived && <Copy>{t("mobile.briefing.previous", { band: `${previous.time} · ${previous.zone}` })}</Copy>}
      <Copy variant="label">{t("mobile.briefing.estimate")}</Copy>
      <View accessibilityRole="radiogroup" accessibilityLabel={t("mobile.briefing.estimate")} style={{ flexDirection: "row", flexWrap: "wrap", gap: space.grid[4] }}>
        {[10, 15, 20, 30].map(n => {
          const option = clock({ startsAt: base + (n - 5) * 60000, endsAt: base + (n + 5) * 60000 });
          if (!option) return null;
          const selected = !other && n === minutes;
          const ink = selected ? color.onBrand : color.ink;
          const duration = t("mobile.briefing.minutes", { minutes: n });
          return <Pressable key={n} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: fixed }}
            accessibilityLabel={`${option.time} · ${option.zone} · ${duration}`}
            disabled={fixed} onPress={() => { setMinutes(n); setOther(false); }}
            style={{ minHeight: 64, flexBasis: fontScale >= 1.5 ? "100%" : "45%", flexGrow: 1, padding: space.grid[3], justifyContent: "center", borderWidth: 2, borderColor: selected ? color.brand : color.outline, borderRadius: radius.input, backgroundColor: selected ? color.brand : color.surface }}>
            <Copy variant="label" style={{ color: ink, fontVariant: ["tabular-nums"] }}>{option.time}{selected ? " ✓" : ""}</Copy>
            <Copy variant="supporting" style={{ color: selected ? ink : color.muted }}>{duration}</Copy>
          </Pressable>;
        })}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center" }}>
        <Button variant="quiet" label={t("mobile.briefing.otherTime")} onPress={() => setOther(value => !value)} disabled={fixed} />
        {booked && <Copy variant="supporting" style={{ color: color.muted }}>{booked.zone}</Copy>}
      </View>
    {other && <><TextField label={t("mobile.briefing.enterTime")} value={custom} onChangeText={setCustom} /><NativePicker label={t("mobile.briefing.enterTime")} mode="time" date={date} time={custom} zone={zone} onChange={setCustom} />{(!customAt || customAt <= now) && <Copy>{t("mobile.briefing.invalidTime")}</Copy>}</>}
    {estimate && <Card dense><Copy>{!shareable ? t("mobile.briefing.internalQuiet", { name: data.foremanName }) : data.isLead ? t("mobile.briefing.customer", { name: data.foremanName, band: `${estimate.time} · ${estimate.zone}` }) : t("mobile.briefing.internal", { name: data.foremanName })}</Copy>{estimate.viewer && <Copy variant="supporting">{estimate.viewer}</Copy>}</Card>}
    {shareable && !sharing && <Copy variant="supporting" style={{ color: color.muted }}>{notificationsOff ? t("mobile.liveMap.shareToggleHint") : `${t("mobile.liveMap.shareToggleHint")} ${offScreenNote}`}</Copy>}
    {notificationsOff && (starts || sharing) && <Card dense>
      <Copy accessibilityRole="alert">{t("mobile.trip.notificationsOff")}</Copy>
      <Button variant="quiet" label={t("mobile.media.openSettings")} onPress={() => { void Linking.openSettings(); }} />
    </Card>}
    <View style={{ backgroundColor: color.successSoft, borderRadius: radius.input, padding: space.grid[3] }}><Copy variant="supporting" style={{ color: color.successInk }}>{t("mobile.briefing.noLocation")}</Copy></View></>}
    {unanswered && <Copy accessibilityRole="alert">{t("mobile.briefing.unanswered")}</Copy>}{departure?.state === "refused" && <Copy>{t("mobile.briefing.failed")}</Copy>}{receipt && <Copy>{t("mobile.briefing.sent", { time: format.lines(receipt.at, zone)?.site ?? "" })}</Copy>}
  </Sheet>;
}
