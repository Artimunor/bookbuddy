import { claimRequestRoute, getJobsRoute, getOpenRequestRoute, type RouteResponse } from "@plannearby/api-contract";
import { buildSlippyTileGrid, mapViewportAt, type GeoCoords } from "@plannearby/domain";
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Image, View } from "react-native";
import { useCommand, useRemote } from "../../api";
import { useFormat, useLocale, useT } from "../../i18n";
import { useSession } from "../../session";
import { Button, Card, Dock, ListRow, Screen, StatusBanner, TwinCard } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { MAP_TILE_URLS } from "../../ui/map-tiles";
import { useOffline } from "../s-02/flow";
import { confirmAction } from "../s-17/confirmAction";
import { siteTime } from "../f-01/Screen";

type OpenRequest = RouteResponse<typeof getOpenRequestRoute.output>["job"];
type Status = "idle" | "loading" | "ready" | "error" | "offline";
// "taken": another business claimed first; "gone": withdrawn by the customer or no longer offered to this business.
export type Outcome = "taken" | "gone" | null;

export default function OpenRequestScreen() {
  const { requestId } = useLocalSearchParams<{ requestId: string }>();
  const remote = useRemote(getOpenRequestRoute, { params: { r: requestId ?? "" } }, { enabled: !!requestId });
  // Shares the incoming list's read entry, so refreshing here drops a claimed request from that list.
  const incoming = useRemote(getJobsRoute, { query: { segment: "incoming" } }, { cache: { kind: "jobs_list" }, loadOnMount: false });
  const claim = useCommand(claimRequestRoute, { resourceId: requestId });
  const router = useRouter(); const { bootstrap } = useSession(); const offline = useOffline(); const t = useT();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const job = remote.data?.job.jobId === requestId ? remote.data?.job ?? null : null;
  useFocusEffect(useCallback(() => { if (destination) { setDestination(null); router.replace(destination as Href); } }, [destination, router]));
  function confirm() {
    if (!job || offline || outcome || claim.state === "checking") return;
    const actionLabel = t("mobile.foremanHome.accept");
    confirmAction(router, { title: actionLabel, actionLabel, actionLabelKey: "mobile.foremanHome.accept", item: `${job.reference} · ${job.title ?? t("mobile.foremanHome.untitled")}`,
      actor: bootstrap?.account.displayName ?? "", role: t("mobile.foremanHome.foreman"), effects: [t("mobile.foremanHome.claimEffect")], offline,
      onReview: () => { void remote.refresh(); }, onConfirm: async () => {
        const result = await claim.run({ params: { r: job.jobId }, body: { payload: {} } });
        if (result.ok) { void incoming.refresh(); setDestination(`/f/jobs/${result.data.jobId}`); return "confirmed"; }
        if ("delivery" in result.error && result.error.delivery === "unknown") return "uncertain";
        if ("current" in result.error && result.error.current?.kind === "request_taken") { setOutcome("taken"); void incoming.refresh(); }
        else if (result.error.code === "NOT_FOUND") { setOutcome("gone"); void incoming.refresh(); }
        return "invalidated";
      } });
  }
  return <OpenRequestView job={job} status={!requestId ? "error" : remote.status} offline={offline} outcome={outcome}
    busy={claim.state === "sending" || claim.state === "checking"} checking={claim.state === "checking"} failed={claim.state === "failed" || claim.state === "conflict"}
    onBack={() => router.back()} onRetry={() => { void remote.refresh(); }} onAccept={confirm} onNavigate={path => router.push(path as Href)} />;
}

const MAP_HEIGHT = 160;
// Zoom 13 shows a few kilometres, so the ~1 km rounding of the position reads as an area, not an address.
const MAP_ZOOM = 13;

function AreaMap({ center, label }: { center: GeoCoords; label: string }) {
  const { color, radius, scheme } = useBeaconTheme();
  const [width, setWidth] = useState(0);
  const tiles = useMemo(() => width ? buildSlippyTileGrid(mapViewportAt(center, MAP_ZOOM, width, MAP_HEIGHT), MAP_TILE_URLS[scheme]) : [],
    [center, width, scheme]);
  return <View accessible accessibilityLabel={label} onLayout={event => setWidth(Math.round(event.nativeEvent.layout.width))}
    style={{ height: MAP_HEIGHT, borderRadius: radius.input, overflow: "hidden", backgroundColor: color.subtle }}>
    {tiles.map(tile => <Image key={tile.key} source={{ uri: tile.url }} style={{ position: "absolute", left: tile.left, top: tile.top, width: tile.size + 1, height: tile.size + 1 }} />)}
    <View pointerEvents="none" style={{ position: "absolute", left: width / 2 - 40, top: MAP_HEIGHT / 2 - 40, width: 80, height: 80, borderRadius: 40,
      borderWidth: 2, borderColor: color.brandInk, opacity: 0.6 }} />
    <Copy variant="supporting" style={{ position: "absolute", right: 6, bottom: 4, color: color.muted }}>© OpenStreetMap contributors · © CARTO</Copy>
  </View>;
}

export function OpenRequestView({ job, status, offline, outcome, busy, checking, failed, onBack, onRetry, onAccept, onNavigate }: {
  job: OpenRequest | null; status: Status; offline: boolean; outcome: Outcome; busy: boolean; checking: boolean; failed: boolean;
  onBack: () => void; onRetry: () => void; onAccept: () => void; onNavigate: (path: string) => void;
}) {
  const t = useT(); const format = useFormat(); const { locale } = useLocale();
  const available = !!job && !outcome && !offline && !busy;
  const dock = job && status === "ready" ? outcome
    ? <Dock primary={{ label: t("mobile.foremanHome.back"), onPress: onBack }} />
    : <Dock context={offline ? t("mobile.foremanHome.offline") : t("mobile.foremanHome.claimEffect")} primary={{ label: t("mobile.foremanHome.accept"), onPress: onAccept, disabled: !available }} />
    : undefined;
  const request = job?.request;
  const translation = request?.translation;
  const languages = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(locale, { type: "language", fallback: "none" }) : null;
  const language = (tag: string | null | undefined) => {
    try { return tag ? languages?.of(tag) : undefined; } catch { return undefined; }
  };
  const translationName = translation?.status === "ready" ? language(translation.language) : undefined;
  const unknownLanguage = t("mobile.foremanHome.unknownLanguage");
  const requestTitle = job ? t("mobile.foremanHome.requestSent", { time: siteTime(format, job.submittedAt, job.siteZone) }) : undefined;
  const original = { text: request?.originalText ?? "", label: t("mobile.foremanHome.original", { language: language(request?.originalLanguage) ?? unknownLanguage }) };
  return <Screen title={t("mobile.foremanHome.openRequest")} subtitle={job?.reference} navigation={{ kind: "back", label: t("mobile.foremanHome.back"), onPress: onBack }} dock={dock}>
    {(status === "idle" || status === "loading") && <Copy>{t("mobile.foremanHome.loading")}</Copy>}
    {status === "offline" && <Copy>{t("mobile.foremanHome.offline")}</Copy>}
    {(status === "error" || (status === "ready" && !job)) && <><Copy>{t("mobile.foremanHome.unavailable")}</Copy><Button label={t("mobile.foremanHome.retry")} onPress={onRetry} /></>}
    {job && request && status === "ready" && <>
      {offline && <StatusBanner state="offline" label={t("mobile.foremanHome.offline")} />}
      {outcome === "taken" && <StatusBanner state="not-sent" label={t("mobile.foremanHome.requestTaken")} action={{ label: t("mobile.foremanHome.back"), onPress: onBack }} />}
      {outcome === "gone" && <StatusBanner state="not-sent" label={t("mobile.foremanHome.closed")} action={{ label: t("mobile.foremanHome.back"), onPress: onBack }} />}
      {checking && <Copy accessibilityLiveRegion="polite">{t("mobile.foremanHome.checking")}</Copy>}
      {failed && !checking && !outcome && <Copy>{t("mobile.foremanHome.failed")}</Copy>}
      {job.title && <Copy variant="sectionTitle">{job.title}</Copy>}
      {request.originalText ? translation?.status === "ready" ?
        <TwinCard state="translated" title={requestTitle} original={original} translation={{ text: translation.text, label: t("mobile.foremanHome.translation", { language: translationName ?? unknownLanguage }) }} /> :
        translation ? <TwinCard state={translation.status} title={requestTitle} original={original} status={translation.status === "pending" ? t("mobile.foremanHome.pendingTranslation") : t("mobile.foremanHome.unavailableTranslation")} /> :
        <TwinCard state="original" title={requestTitle} original={original} /> : <Copy>{t("mobile.foremanHome.voiceOnly")}</Copy>}
      <AreaMap center={job.approximatePin} label={t("mobile.foremanHome.approximateArea")} />
      <Card dense>
        {request.photos.map((photo, index) => <ListRow key={photo.attachmentId} glyph="▧" label={t("mobile.foremanHome.requestPhoto", { number: index + 1, count: request.photos.length })}
          onPress={photo.availability === "available" ? () => onNavigate(`/media/${photo.attachmentId}`) : undefined} />)}
        <ListRow glyph="⌖" label={t("mobile.foremanHome.approximateArea")} description={t("mobile.foremanHome.addressHidden")} />
      </Card>
    </>}
  </Screen>;
}
