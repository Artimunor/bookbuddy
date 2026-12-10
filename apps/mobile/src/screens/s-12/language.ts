import type { Translator } from "@plannearby/i18n";
import { enabledLocales, type LocaleTag } from "@plannearby/i18n/locales";

export const readingLanguages = [null, "en", "es", "de", "ro", "ar", "pt-PT"] as const;

type Translate = Translator<"mobile">["t"];

export function appLanguageLabel(_t: Translate, locale: LocaleTag) {
  const entry = enabledLocales.find((item) => item.tag === locale);
  return entry ? `${entry.flagEmoji} ${entry.autonym}` : locale;
}

export function readingLanguageLabel(t: Translate, tag: string | null) {
  switch (tag) {
    case null: return t("mobile.auth.setup.originals");
    case "en": return t("mobile.auth.welcome.english");
    case "es": return t("mobile.display.spanish");
    case "de": return t("mobile.display.german");
    case "ro": return t("mobile.display.romanian");
    case "ar": return t("mobile.display.arabic");
    case "pt-PT": return t("mobile.auth.welcome.portuguese");
    default: return tag;
  }
}
