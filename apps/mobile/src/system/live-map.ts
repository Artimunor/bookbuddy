import { useCallback, useState } from "react";
import { useFormat, useT } from "../i18n";
import type { LiveArrivalMapCopy } from "../ui/live";
import { useOffScreenNote, useTrip } from "./trip";

/** Starts and ends the phone's one trip from a visit's map. Leaving the screen does not end it. */
export function useVisitSharing(visitId: string | undefined) {
  const t = useT();
  const { trip, start, stop } = useTrip();
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const toggle = useCallback((next: boolean) => {
    if (!visitId) return;
    setBusy(true);
    setDenied(false);
    void (next ? start({ visitId }).then((result) => { setDenied(result === "denied"); }) : stop()).finally(() => setBusy(false));
  }, [visitId, start, stop]);
  return { sharing: !!visitId && trip?.visitId === visitId, busy, error: denied ? t("mobile.liveMap.permissionError") : null, toggle };
}

export function useLiveMapCopy(siteZone: string | undefined): LiveArrivalMapCopy {
  const t = useT();
  const offScreenNote = useOffScreenNote();
  const format = useFormat();
  const clock = (at: number) => {
    const time = format.siteTime(at, siteZone);
    return time.kind === "available" ? time.site.time : "";
  };
  return {
    title: t("mobile.liveMap.title"),
    enRoute: (count) => t("mobile.liveMap.enRoute", { count }),
    you: t("shared.liveMap.you"),
    crew: t("shared.liveMap.crew"),
    worker: t("shared.liveMap.worker"),
    customer: t("shared.liveMap.customer"),
    sharePrompt: t("shared.liveMap.sharePrompt"),
    share: t("mobile.liveMap.shareAction"),
    sharing: t("mobile.liveMap.sharingLabel"),
    stop: t("mobile.liveMap.stopAction"),
    privacyNote: `${t("mobile.liveMap.privacyNote")} ${offScreenNote}`,
    zoomIn: t("mobile.media.zoomIn"),
    zoomOut: t("mobile.media.zoomOut"),
    recenter: t("shared.liveMap.recenter"),
    attribution: t("mobile.places.mapAttribution"),
    live: t("shared.liveMap.live"),
    updatedAgo: (minutes) => t("shared.liveMap.updatedAgo", { minutes }),
    noSignalSince: (at) => t("shared.liveMap.noSignalSince", { time: clock(at) }),
    notShared: t("shared.liveMap.notShared"),
    estimate: ({ startsAt, endsAt }) => t("shared.liveMap.estimate", { time: t("mobile.liveVisit.range", { start: clock(startsAt), end: clock(endsAt) }) }),
    mayArriveLater: t("shared.liveMap.mayArriveLater"),
    distance: ({ value, unit }) => unit === "km" ? t("shared.liveMap.distanceKm", { km: value }) : t("shared.liveMap.distanceMeters", { meters: value }),
  };
}
