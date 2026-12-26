import { createAuthClient } from "@plannearby/api-client";
import { formatMoney, formatSiteDateTime, formatSyncAge, formatTwoClock } from "@plannearby/domain";
import { defaultLocale, directionOf, enabledLocales, resolveLocale, type LocaleTag } from "@plannearby/i18n/locales";
import { createMobileTranslator } from "@plannearby/i18n/mobile";
import { uuid } from "expo";
import { useLocales } from "expo-localization";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApiAccess } from "../api/provider";
import { useRepository } from "../repository/hooks";
import { useSession } from "../session";
import { localPreferenceStorage } from "./storage";
import { zoneLabel } from "./time";

const signedOutKey = "plannearby.ui-locale.v1";
const accountKey = (id: string) => `${signedOutKey}.${id}`;

function enabled(value: unknown): value is LocaleTag {
  return enabledLocales.some(({ tag }) => tag === value);
}

function deviceMatches(tags: readonly string[]): boolean {
  // resolveLocale deliberately returns English for both a match and no match.
  return tags.some((tag) => {
    try {
      const language = new Intl.Locale(tag).language;
      return enabledLocales.some((locale) => new Intl.Locale(locale.tag).language === language);
    } catch { return false; }
  });
}

type Pending = { locale: LocaleTag; prior: string | null; revision: number | null; operationId: string };

function parsePending(json: string | null): Pending | null {
  if (!json) return null;
  try {
    const value: unknown = JSON.parse(json);
    if (value && typeof value === "object" && "locale" in value && enabled(value.locale)
      && "prior" in value && (value.prior === null || typeof value.prior === "string")
      && "revision" in value && (value.revision === null || (typeof value.revision === "number" && Number.isSafeInteger(value.revision)))
      && "operationId" in value && typeof value.operationId === "string") {
      return { locale: value.locale, prior: value.prior, revision: value.revision, operationId: value.operationId };
    }
  } catch { /* An invalid local choice is ignored. */ }
  return null;
}

type LocaleChoice = {
  locale: LocaleTag;
  deviceLanguageSupported: boolean;
  explicitChoice: LocaleTag | null;
  ready: boolean;
  pending: boolean;
  chooseLocale: (locale: LocaleTag) => Promise<void>;
};
const LocaleContext = createContext<LocaleChoice | null>(null);

type AccountPending = { key: string; value: Pending | null };

export function LocaleProvider({ children }: { children: ReactNode }) {
  const { client, isOffline, requests, setRequestLocale } = useApiAccess();
  const { session, bootstrap, preferences, expectBootstrap } = useSession();
  const scope = useRepository();
  const device = useLocales();
  const tags = useMemo(() => device.map(({ languageTag }) => languageTag), [device]);
  const supported = useMemo(() => deviceMatches(tags), [tags]);
  const deviceLocale = resolveLocale(tags);
  const [local, setLocal] = useState<LocaleTag | null | undefined>(undefined);
  const [accountPending, setAccountPending] = useState<AccountPending | null>(null);
  const writing = useRef(false);
  const key = session ? accountKey(session.accountId) : null;
  const rawSaved = preferences?.uiLocale ?? null;
  const revision = bootstrap?.preferences.revision ?? null;
  const storedPending = key && accountPending?.key === key ? accountPending.value : null;
  const pending = storedPending && rawSaved === storedPending.prior
    && (rawSaved === null || resolveLocale([rawSaved]) !== storedPending.locale) ? storedPending : null;
  const locale = pending?.locale ?? (rawSaved !== null ? resolveLocale([rawSaved]) : local ?? deviceLocale);

  useEffect(() => {
    let active = true;
    void localPreferenceStorage.read(signedOutKey).then((value) => {
      if (active) setLocal((current) => current === undefined ? enabled(value) ? value : null : current);
    }).catch(() => { if (active) setLocal((current) => current ?? null); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!key) return;
    let active = true;
    void localPreferenceStorage.read(key).then((json) => {
      if (active) setAccountPending((current) => current?.key === key ? current : { key, value: parsePending(json) });
    }).catch(() => { if (active) setAccountPending((current) => current?.key === key ? current : { key, value: null }); });
    return () => { active = false; };
  }, [key]);

  useLayoutEffect(() => { setRequestLocale(locale); }, [locale, setRequestLocale]);

  const chooseLocaleRef = useRef(async (_next: LocaleTag) => {});
  chooseLocaleRef.current = async (next: LocaleTag) => {
    if (!key) {
      if (next === local) return;
      setLocal(next);
      await localPreferenceStorage.write(signedOutKey, next).catch(() => undefined);
      return;
    }
    if (writing.current || (next === locale && !pending)) return;
    writing.current = true;
    try {
      if (rawSaved !== null && resolveLocale([rawSaved]) === next) {
        setAccountPending({ key, value: null });
        await localPreferenceStorage.remove(key).catch(() => undefined);
        return;
      }
      const previous = pending?.locale === next ? pending : null;
      const choice: Pending = {
        locale: next, prior: rawSaved, revision, operationId: previous?.revision === revision ? previous.operationId : uuid.v4(),
      };
      setAccountPending({ key, value: choice });
      await localPreferenceStorage.write(key, JSON.stringify(choice)).catch(() => undefined);
      if (revision === null || !client || !requests.active || scope?.isActive === false || isOffline()) return;
      const accept = expectBootstrap();
      const result = await createAuthClient(client).patchSettings({
        operationId: choice.operationId, expectedRevision: revision, payload: { uiLocale: next },
      });
      if (!result.ok || !requests.active || (scope && !scope.isActive)) return;
      if (!await accept(result.data)) return;
      setAccountPending((current) => current?.key === key ? { key, value: null } : current);
      await localPreferenceStorage.remove(key).catch(() => undefined);
    } catch {
      // The local choice remains marked pending until an explicit retry or newer account settings.
    } finally {
      writing.current = false;
    }
  };
  const chooseLocale = useCallback((next: LocaleTag) => chooseLocaleRef.current(next), []);
  const explicitChoice = local ?? null;
  const ready = local !== undefined && (!key || accountPending?.key === key);
  const hasPending = !!pending;
  const value = useMemo<LocaleChoice>(() => ({
    locale, explicitChoice, deviceLanguageSupported: supported, ready, pending: hasPending, chooseLocale,
  }), [locale, explicitChoice, supported, ready, hasPending, chooseLocale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

// Gallery fixtures are independent of real accounts and storage.
export function PreviewLocaleProvider({ children, initialLocale = defaultLocale, deviceLanguageSupported = true }: {
  children: ReactNode; initialLocale?: LocaleTag; deviceLanguageSupported?: boolean;
}) {
  const [locale, setLocale] = useState(initialLocale);
  const chooseLocale = useCallback(async (next: LocaleTag) => { setLocale(next); }, []);
  const value = useMemo<LocaleChoice>(() => ({
    locale, deviceLanguageSupported, explicitChoice: null, ready: true, pending: false, chooseLocale,
  }), [locale, deviceLanguageSupported, chooseLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleChoice {
  const choice = useContext(LocaleContext);
  if (!choice) throw new Error("LocaleProvider is required");
  return choice;
}

export function useT() { return createMobileTranslator(useLocale().locale).t; }
export function useDirection() { return directionOf(useLocale().locale); }

export function useFormat() {
  const { locale } = useLocale();
  return useMemo(() => ({
    money: (amount: number, currency: Parameters<typeof formatMoney>[1]) => formatMoney(amount, currency, locale),
    siteTime: (instant: number, zone: string | null | undefined) => formatSiteDateTime(instant, zone, locale),
    twoClock: (instant: number, siteZone: string | null | undefined, viewerZone: string | null | undefined) =>
      formatTwoClock(instant, siteZone, viewerZone, locale),
    zoneLabel: (zone: string | null | undefined, parts: Parameters<typeof zoneLabel>[1]) => zoneLabel(zone, parts, locale),
    lines: (instant: number, siteZone: string | null | undefined, viewerZone?: string | null) => {
      const clock = formatTwoClock(instant, siteZone, viewerZone, locale);
      if (clock.kind !== "available") return null;
      return {
        site: [clock.site.date, clock.site.time, zoneLabel(siteZone, clock.site, locale)].filter(Boolean).join(" · "),
        viewer: clock.viewer ? `${clock.viewer.date ? `${clock.viewer.date} · ` : ""}${clock.viewer.time} ${zoneLabel(viewerZone, clock.viewer, locale)}` : null,
      };
    },
    syncAge: (lastSyncedAt: number, now: number) => formatSyncAge(lastSyncedAt, now, locale),
  }), [locale]);
}
