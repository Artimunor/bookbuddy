import { enabledLocales, type LocaleTag } from "@plannearby/i18n/locales";
import { createWebTranslator } from "@plannearby/i18n/web";
import { localizedPath, publicPaths, type PublicPath } from "../entry/public-paths";

export type WebLocale = (typeof enabledLocales)[number];

export const LOCALE_COOKIE_NAME = "plannearby_ui_locale";
export const PUBLIC_THEME_STORAGE_KEY = "plannearby.public-theme.v1";

/** Strip a leading `/<locale>` prefix and normalize to a known `PublicPath`. */
export function stripLocalePrefix(pathname: string): PublicPath {
  const normalized = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  for (const { tag } of enabledLocales) {
    const prefix = `/${tag}`;
    if (normalized === prefix) return "/";
    if (normalized.startsWith(`${prefix}/`)) {
      const remainder = normalized.slice(prefix.length);
      const match = publicPaths.find((entry) => entry === remainder);
      if (match) return match;
    }
  }
  return "/";
}

/** Map a current localized URL pathname to the equivalent route in `target`. */
export function switchLocalePath(pathname: string, target: LocaleTag): string {
  return localizedPath(target, stripLocalePrefix(pathname));
}

/** Persist explicit public language choice in the same cookie `redirectPublicEntry` reads. */
export function saveLocalePreference(tag: LocaleTag): void {
  if (typeof document === "undefined") return;
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LOCALE_COOKIE_NAME}=${tag}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

export function readLocaleCookie(cookieHeader: string | undefined): LocaleTag | undefined {
  if (!cookieHeader) return undefined;
  const match = /(?:^|;)\s*plannearby_ui_locale=([^;\s]*)/.exec(cookieHeader);
  const tag = match?.[1];
  return enabledLocales.find((locale) => locale.tag === tag)?.tag;
}

export type PublicTheme = "light" | "dark";

export function readInitialTheme(): PublicTheme {
  if (typeof window === "undefined") return "light";
  try {
    const saved = window.localStorage.getItem(PUBLIC_THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* Ignore storage failures in restricted contexts. */ }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyPublicTheme(theme: PublicTheme, persist = false): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  if (persist) {
    try {
      window.localStorage.setItem(PUBLIC_THEME_STORAGE_KEY, theme);
    } catch { /* Ignore storage failures. */ }
  }
}

export function publicPageMeta(tag: LocaleTag, path: PublicPath): { title: string; description: string } {
  const { t } = createWebTranslator(tag);
  const homeDesc = t("web.public.meta.homeDesc");
  switch (path) {
    case "/":
      return { title: t("web.public.meta.homeTitle"), description: homeDesc };
    case "/deck":
      return { title: t("web.public.meta.deckTitle"), description: t("web.public.meta.deckDesc") };
    case "/services":
      return { title: t("web.public.meta.servicesTitle"), description: homeDesc };
    case "/services/repairs":
      return { title: t("web.public.meta.repairsTitle"), description: homeDesc };
    case "/market":
      return { title: `${t("shared.app.name")}: ${t("shared.market.title")}`, description: t("shared.market.guestHint") };
    case "/book":
      return { title: t("web.public.meta.bookTitle"), description: homeDesc };
    case "/help":
      return { title: t("web.public.meta.helpTitle"), description: homeDesc };
    case "/privacy":
      return { title: t("web.public.meta.privacyTitle"), description: homeDesc };
    case "/terms":
      return { title: t("web.public.meta.termsTitle"), description: homeDesc };
  }
}
