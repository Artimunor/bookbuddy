import { formatSiteDateTime, formatZoneName, type ClockParts } from "@plannearby/domain";
import { languageName, resolveLocale } from "@plannearby/i18n/locales";
import { createWebTranslator } from "@plannearby/i18n/web";
import type { Clock, ClockReading } from "../ui";

const regions: Record<string, string> = {
  "Europe/Madrid": "ES", "Atlantic/Canary": "ES",
  "Europe/Lisbon": "PT", "Atlantic/Madeira": "PT", "Atlantic/Azores": "PT",
  "Europe/London": "GB",
};

const regionNames = new Map<string, Intl.DisplayNames | null>();

function getRegionNames(locale: string): Intl.DisplayNames | null {
  const existing = regionNames.get(locale);
  if (existing !== undefined) return existing;
  let created: Intl.DisplayNames | null = null;
  if (typeof Intl.DisplayNames === "function") {
    try { created = new Intl.DisplayNames(locale, { type: "region" }); } catch { created = null; }
  }
  regionNames.set(locale, created);
  return created;
}

export function languageLabel(tag: string | null | undefined, locale: string): string {
  if (!tag) return "";
  return languageName(tag, locale) ?? tag;
}

export function zoneLabel(zone: string | null | undefined, parts: ClockParts, locale: string): string {
  if (parts.zoneLabelKind === "viewer") return viewerZoneLabel(locale);
  return siteZoneLabel(zone, locale, parts.zoneName);
}

function viewerZoneLabel(locale: string): string {
  return createWebTranslator(resolveLocale([locale])).t("shared.time.viewerZone");
}

export function siteZoneLabel(zone: string | null | undefined, locale: string, name?: string | null): string {
  const region = zone ? regions[zone] : undefined;
  if (region) {
    const country = getRegionNames(locale)?.of(region);
    if (country) return createWebTranslator(resolveLocale([locale])).t("shared.time.siteZone", { country, region });
  }
  return (name === undefined ? formatZoneName(Date.now(), zone, locale) : name) ?? "";
}

export type TimeOptions = {
  end?: number;
  /** `time` leaves the date out when the end is on the same day; `short` is for the edge of a list row; `date` is the day of `at` alone. */
  show?: "full" | "time" | "short" | "date";
};

const dateParts = {
  day: { year: "numeric", month: "numeric", day: "numeric" },
  short: { month: "short", day: "numeric" },
  shortYear: { year: "numeric", month: "short", day: "numeric" },
  fullYear: { year: "numeric", month: "short", day: "numeric", weekday: "short" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;
const english = /^en(?:-|$)/i;
const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatter(locale: string, zone: string, style: keyof typeof dateParts): Intl.DateTimeFormat {
  const key = `${style}:${locale}:${zone}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    // Portuguese short months read as whole words, so its dates stay numeric, as in the shared clock.
    const numeric = style !== "day" && /^pt(?:-|$)/i.test(locale) ? { month: "2-digit", day: "2-digit" } as const : {};
    dateFormatters.set(key, formatter = new Intl.DateTimeFormat(english.test(locale) ? "en-GB" : locale, { ...dateParts[style], ...numeric, timeZone: zone }));
  }
  return formatter;
}

type Reading = { day: string; date: string; short: string; time: string; zoneName: string | null };

function read(at: number, zone: string, locale: string, now: number): Reading | null {
  const clock = formatSiteDateTime(at, zone, locale);
  if (clock.kind !== "available") return null;
  const day = dateFormatter("en", zone, "day");
  const thisYear = day.format(at).slice(-4) === day.format(now).slice(-4);
  return {
    day: day.format(at), time: clock.site.time, zoneName: clock.site.zoneName,
    date: thisYear ? clock.site.date : english.test(locale) ? `${clock.site.date} ${day.format(at).slice(-4)}` : dateFormatter(locale, zone, "fullYear").format(at),
    short: dateFormatter(locale, zone, thisYear ? "short" : "shortYear").format(at),
  };
}

/** Without `viewerZone` the reader has not asked for their own clock. Without a site zone the reader's clock is the only one. */
export function portalClock(at: number, zone: string | null, locale: string, viewerZone?: string, { end, show = "full" }: TimeOptions = {}): Clock {
  const now = Date.now();
  const device = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const site = zone ? read(at, zone, locale, now) : null;
  const siteZone = site ? zone! : null;
  const mainZone = siteZone ?? viewerZone ?? device();
  const main = site ?? read(at, mainZone, locale, now) ?? read(at, "UTC", locale, now)!;
  const until = end === undefined ? null : read(end, siteZone || mainZone, locale, now);
  const mainLabel = siteZone ? siteZoneLabel(siteZone, locale, main.zoneName) : viewerZoneLabel(locale);
  const dateTime = end === undefined ? new Date(at).toISOString() : undefined;
  const reading = (value: string, zoneLabel: string): ClockReading => ({ value, zoneLabel, ...(dateTime ? { dateTime } : {}) });

  function range(from: Reading, to: Reading | null, dated: boolean) {
    if (to && to.day !== from.day) return `${from.date}, ${from.time} – ${to.date}, ${to.time}`;
    // Word joiners, so a narrow line breaks after the date and never inside the two times.
    return `${dated ? `${from.date}, ` : ""}${from.time}${to ? `\u2060–\u2060${to.time}` : ""}`;
  }

  if (show === "short" || show === "date") {
    const edge = (value: Reading, last: Reading | null, today: boolean) => show === "date" ? value.date : today ? range(value, last, false) : value.short;
    const today = main.day === dateFormatter("en", mainZone, "day").format(now);
    const value = edge(main, until, today);
    const readerZone = viewerZone ?? device();
    const reader = siteZone ? read(at, readerZone, locale, now) : null;
    // The reader's clock decides whether a bare time or day could be misread, even when they have not asked to see it.
    const differs = !!reader && edge(reader, end === undefined ? null : read(end, readerZone, locale, now), today) !== value;
    return { main: reading(value, differs ? mainLabel : "") };
  }

  const clock: Clock = { main: reading(range(main, until, show === "full"), mainLabel) };
  const own = siteZone && viewerZone ? read(at, viewerZone, locale, now) : null;
  if (own) {
    const ownUntil = end === undefined ? null : read(end, viewerZone!, locale, now);
    // Two zones that read the same wall clock on the same day need only one of them.
    if (range(own, ownUntil, true) !== range(main, until, true)) clock.own = reading(range(own, ownUntil, own.day !== main.day), viewerZoneLabel(locale));
  }
  return clock;
}

export type Times = {
  clock(at: number, zone: string | null, options?: TimeOptions): Clock;
  text(at: number, zone: string | null, options?: TimeOptions): string;
};

export function createTimes(locale: string, viewerZone?: string): Times {
  const clock: Times["clock"] = (at, zone, options) => portalClock(at, zone, locale, viewerZone, options);
  return { clock, text: (at, zone, options) => clockText(clock(at, zone, options)) };
}

export function clockText({ main, own }: Clock): string {
  const text = ({ value, zoneLabel }: ClockReading) => zoneLabel ? `${value} ${zoneLabel}` : value;
  return own ? `${text(main)} · ${text(own)}` : text(main);
}
