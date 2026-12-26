import type { WebLiveArrivalMapCopy } from "../../ui";
import type { T } from "../now/common";
import { portalClock } from "../time";

export function liveMapCopy(t: T, locale: string, siteZone: string | null): WebLiveArrivalMapCopy {
  return {
    title: t("web.portal.map.title"),
    you: t("shared.liveMap.you"),
    crew: t("shared.liveMap.crew"),
    worker: t("shared.liveMap.worker"),
    customer: t("shared.liveMap.customer"),
    sharePrompt: t("shared.liveMap.sharePrompt"),
    share: t("web.portal.map.shareAction"),
    sharing: t("web.portal.map.sharingLabel"),
    stop: t("web.portal.map.stopAction"),
    privacyNote: t("web.portal.map.privacyNote"),
    zoomIn: t("web.portal.map.zoomIn"),
    zoomOut: t("web.portal.map.zoomOut"),
    recenter: t("shared.liveMap.recenter"),
    attribution: t("web.portal.map.attribution"),
    live: t("shared.liveMap.live"),
    updatedAgo: (minutes) => t("shared.liveMap.updatedAgo", { minutes }),
    noSignalSince: (at) => t("shared.liveMap.noSignalSince", { time: portalClock(at, siteZone, locale, undefined, { show: "time" }).main.value }),
    notShared: t("shared.liveMap.notShared"),
    mayArriveLater: t("shared.liveMap.mayArriveLater"),
    distance: ({ value, unit }) => unit === "km" ? t("shared.liveMap.distanceKm", { km: value }) : t("shared.liveMap.distanceMeters", { meters: value }),
  };
}
