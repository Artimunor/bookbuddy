import type { ClockParts } from "@plannearby/domain";
import type { LocaleTag } from "@plannearby/i18n/locales";
import { createMobileTranslator } from "@plannearby/i18n/mobile";

const regions: Record<string, string> = {
  "Europe/Madrid": "ES", "Atlantic/Canary": "ES",
  "Europe/Lisbon": "PT", "Atlantic/Madeira": "PT", "Atlantic/Azores": "PT",
  "Europe/London": "GB",
};

const regionNames = new Map<LocaleTag, Intl.DisplayNames | null>();

export function getRegionNames(locale: LocaleTag): Intl.DisplayNames | null {
  let cached = regionNames.get(locale);
  if (cached !== undefined) return cached;
  cached = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(locale, { type: "region" }) : null;
  regionNames.set(locale, cached);
  return cached;
}

export function zoneLabel(zone: string | null | undefined, parts: ClockParts, locale: LocaleTag): string {
  const t = createMobileTranslator(locale).t;
  if (parts.zoneLabelKind === "viewer") return t("shared.time.viewerZone");
  const region = zone ? regions[zone] : undefined;
  if (region) {
    const country = getRegionNames(locale)?.of(region);
    if (country) return t("shared.time.siteZone", { country, region });
  }
  return parts.zoneName ?? zone ?? "";
}
