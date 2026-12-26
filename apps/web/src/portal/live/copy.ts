import type { WebLiveArrivalMapCopy } from "../../ui";
import type { T } from "../now/common";
import { portalClock } from "../time";

export function liveMapCopy(t: T, locale: string, siteZone: string | null): WebLiveArrivalMapCopy {
  const clock = (at: number, end?: number) => portalClock(at, siteZone, locale, undefined, { end, show: "time" }).main.value;
  return {
    title: t("web.portal.map.title"),
    enRoute: (count) => t("web.portal.map.enRoute", { count }),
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
    noSignalSince: (at) => t("shared.liveMap.noSignalSince", { time: clock(at) }),
    notShared: t("shared.liveMap.notShared"),
    estimate: ({ startsAt, endsAt }) => t("shared.liveMap.estimate", { time: clock(startsAt, endsAt) }),
    mayArriveLater: t("shared.liveMap.mayArriveLater"),
    distance: ({ value, unit }) => unit === "km" ? t("shared.liveMap.distanceKm", { km: value }) : t("shared.liveMap.distanceMeters", { meters: value }),
  };
}
