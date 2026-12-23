import type { useT } from "../../i18n";

/** What a saved location says without its exact point. The server has already rounded a shared distance; 0 is the nearest it tells. */
export function locationFacts(t: ReturnType<typeof useT>, { distanceMeters, accuracyMeters }: { distanceMeters: number; accuracyMeters: number }, taken: string) {
  return [
    distanceMeters === 0 ? t("mobile.savedLocations.atPlace")
      : distanceMeters < 1_000 ? t("mobile.savedLocations.meters", { meters: distanceMeters })
        : t("mobile.savedLocations.kilometers", { km: Math.round(distanceMeters / 100) / 10 }),
    t("mobile.savedLocations.accuracy", { meters: Math.max(1, Math.round(accuracyMeters)) }),
    t("mobile.savedLocations.takenAt", { time: taken }),
  ];
}
