import { listAttendanceLocationsRoute, removeAttendanceLocationRoute, shareAttendanceLocationRoute, type SavedAttendanceLocation } from "@plannearby/api-contract";
import { useRouter, type Href } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useCommand, useRemote } from "../../api";
import type { RemoteStatus } from "../../api";
import { useFormat, useT } from "../../i18n";
import { Button, Card, Dialog, EmptyState, Screen } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { locationFacts } from "./facts";

type Action = "share" | "delete";
type Question = { action: Action; location: SavedAttendanceLocation };

export default function SavedLocationsScreen() {
  const router = useRouter();
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const remote = useRemote(listAttendanceLocationsRoute, { query: { ...(cursor ? { cursor } : {}) } }, { loadOnMount: false });
  const share = useCommand(shareAttendanceLocationRoute);
  const remove = useCommand(removeAttendanceLocationRoute);
  const [question, setQuestion] = useState<Question | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const { data, refresh, seed } = remote;
  // A list kept from a moment ago would miss the check-in that brought the worker here.
  useEffect(() => { void refresh(); }, [refresh]);

  function close() {
    if (running.current) return;
    setQuestion(null);
    // An answer that got lost may still have changed something.
    if (failed) void refresh();
    setFailed(false);
  }
  async function confirm() {
    if (!question || running.current) return;
    running.current = true;
    setBusy(true);
    setFailed(false);
    const { action, location: { id } } = question;
    const input = { params: { id }, body: { payload: {} } };
    const put = (next: SavedAttendanceLocation | null, serverTime: number) => {
      if (data) seed({ ...data, locations: data.locations.flatMap((item) => item.id !== id ? [item] : next ? [next] : []) }, serverTime);
    };
    try {
      if (action === "share") {
        const result = await share.run(input);
        if (result.ok) put(result.data, result.meta.serverTime);
        // Deleted from another phone in the meantime.
        else if (result.error.code === "NOT_FOUND") void refresh();
        else { setFailed(true); return; }
      } else {
        const result = await remove.run(input);
        if (!result.ok) { setFailed(true); return; }
        put(result.data.location, result.meta.serverTime);
      }
      setQuestion(null);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return <SavedLocationsView locations={data?.locations ?? null} status={remote.status} question={question} busy={busy} failed={failed}
    onAsk={(next) => { setFailed(false); setQuestion(next); }} onConfirm={() => { void confirm(); }} onCancel={close}
    onRetry={() => { void refresh(); }} onBack={() => router.canGoBack() ? router.back() : router.replace("/live-privacy" as Href)}
    onPrevious={cursors.length ? () => setCursors((current) => current.slice(0, -1)) : undefined}
    onNext={data?.page.hasMore && data.page.cursor ? () => setCursors((current) => [...current, data.page.cursor!]) : undefined} />;
}

export function SavedLocationsView({ locations, status, question, busy, failed, onAsk, onConfirm, onCancel, onRetry, onBack, onPrevious, onNext }: {
  locations: readonly SavedAttendanceLocation[] | null; status: RemoteStatus; question: Question | null; busy: boolean; failed: boolean;
  onAsk: (question: Question) => void; onConfirm: () => void; onCancel: () => void; onRetry: () => void; onBack: () => void;
  onPrevious?: () => void; onNext?: () => void;
}) {
  const t = useT();
  const unavailable = !locations && (status === "error" || status === "offline");
  return <Screen title={t("mobile.savedLocations.title")} navigation={{ kind: "back", label: t("shared.action.back"), onPress: onBack }}
    loading={!locations && !unavailable}>
    <Copy variant="supporting">{t("mobile.savedLocations.intro")}</Copy>
    {unavailable && <EmptyState title={t("mobile.savedLocations.unavailable")} description={t("mobile.savedLocations.connect")}
      action={status === "error" ? { label: t("shared.action.retry"), onPress: onRetry } : undefined} />}
    {locations?.length === 0 && !onPrevious && !onNext && <EmptyState glyph="pin" title={t("mobile.savedLocations.empty")} description={t("mobile.savedLocations.description")} />}
    {locations?.map((location) => <LocationCard key={location.id} location={location} onAsk={onAsk} />)}
    {onPrevious && <Button variant="quiet" label={t("mobile.customerHome.previousPage")} onPress={onPrevious} />}
    {onNext && <Button variant="quiet" label={t("mobile.customerHome.nextPage")} onPress={onNext} />}
    {question && <QuestionDialog {...question} busy={busy} failed={failed} onConfirm={onConfirm} onCancel={onCancel} />}
  </Screen>;
}

function LocationCard({ location, onAsk }: { location: SavedAttendanceLocation; onAsk: (question: Question) => void }) {
  const t = useT();
  const format = useFormat();
  const { color, space } = useBeaconTheme();
  const { siteZone, point, sharedAt } = location;
  const when = (at: number) => format.lines(at, siteZone)?.site ?? "";
  const title = location.kind === "arrival" ? t("mobile.siteLog.checkedIn") : t("mobile.siteLog.checkedOut");
  const about = `${title} · ${when(location.actualAt)}`;
  return <Card dense>
    <Copy variant="label" accessibilityRole="header">{about}</Copy>
    <Copy variant="supporting" style={{ color: color.muted }}>{location.jobReference}</Copy>
    {locationFacts(t, location, when(location.fixedAt)).map((fact) => <Copy key={fact} variant="supporting">{fact}</Copy>)}
    <Copy variant="supporting">{point ? t("mobile.savedLocations.point", { point: `\u2066${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}\u2069` }) : t("mobile.savedLocations.pointDeleted")}</Copy>
    <Copy variant="supporting" style={{ color: sharedAt === null ? color.muted : color.infoInk }}>{sharedAt === null ? t("mobile.savedLocations.onlyYou") : t("mobile.savedLocations.shared", { time: when(sharedAt) })}</Copy>
    {(sharedAt === null || point) && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.grid[4] }}>
      {sharedAt === null && <Button variant="neutral" label={t("mobile.savedLocations.share")} accessibilityLabel={`${t("mobile.savedLocations.share")} · ${about}`} onPress={() => onAsk({ action: "share", location })} />}
      {point && <Button variant="destructive" label={t("mobile.savedLocations.delete")} accessibilityLabel={`${t("mobile.savedLocations.delete")} · ${about}`} onPress={() => onAsk({ action: "delete", location })} />}
    </View>}
  </Card>;
}

function QuestionDialog({ action, location, busy, failed, onConfirm, onCancel }: Question & { busy: boolean; failed: boolean; onConfirm: () => void; onCancel: () => void }) {
  const t = useT();
  const format = useFormat();
  const share = action === "share";
  const shown = { distanceMeters: location.sharedDistanceMeters, accuracyMeters: location.accuracyMeters };
  return <Dialog visible title={share ? t("mobile.savedLocations.shareTitle") : t("mobile.savedLocations.deleteTitle")} onClose={onCancel}
    cancel={{ label: t("shared.action.cancel"), disabled: busy, onPress: onCancel }}
    confirm={{ label: share ? t("mobile.savedLocations.share") : t("mobile.savedLocations.delete"), variant: share ? "primary" : "destructive", busy, onPress: onConfirm }}>
    {share ? <>
      <Copy>{t("mobile.savedLocations.shareEffect")}</Copy>
      <Card dense>{locationFacts(t, shown, format.lines(location.fixedAt, location.siteZone)?.site ?? "").map((fact) => <Copy key={fact}>{fact}</Copy>)}</Card>
      <Copy>{t("mobile.savedLocations.shareStays")}</Copy>
    </> : <Copy>{location.sharedAt === null ? t("mobile.savedLocations.deletePrivate") : t("mobile.savedLocations.deleteShared")}</Copy>}
    {failed && <Copy accessibilityRole="alert">{t("mobile.savedLocations.failed")}</Copy>}
  </Dialog>;
}
