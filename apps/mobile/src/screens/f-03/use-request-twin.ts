import { languageName } from "@plannearby/i18n/locales";
import { useEffect, useMemo, useRef } from "react";
import { useLocale, useT } from "../../i18n";
import { requestTwin, type RequestTwinSource } from "./request-twin";

const rereadAfter = 10_000;

export function useRequestTwin() {
  const t = useT();
  const { locale } = useLocale();
  const nameOf = useMemo(() => (tag: string) => languageName(tag, locale), [locale]);
  return {
    languageName: nameOf,
    twin: (request: RequestTwinSource, initiallyOpen?: boolean) => requestTwin(request, nameOf, {
      original: language => t("mobile.foremanHome.original", { language }),
      translation: language => t("mobile.requestReader.machineTranslation", { language }),
      pending: t("mobile.foremanHome.pendingTranslation"),
      unavailable: t("mobile.foremanHome.unavailableTranslation"),
      showOriginal: t("mobile.requestReader.showOriginal"),
      hideOriginal: t("mobile.requestReader.hideOriginal"),
      unknownLanguage: t("mobile.foremanHome.unknownLanguage"),
    }, initiallyOpen),
  };
}

// The one re-read a pending translation is allowed; later refreshes are the screen's usual ones.
export function useRereadWhilePending(pending: boolean, refresh: () => unknown) {
  const done = useRef(false);
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (!pending || done.current) return;
    const timer = setTimeout(() => { done.current = true; void latest.current(); }, rereadAfter);
    return () => clearTimeout(timer);
  }, [pending]);
}
