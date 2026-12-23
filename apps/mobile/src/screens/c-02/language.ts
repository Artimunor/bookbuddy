import { enabledLocales } from "@plannearby/i18n/locales";

export function originalLanguageName(language: string, uiLocale: string): string | undefined {
  if (!language.trim() || typeof Intl.DisplayNames !== "function") return;
  try {
    return new Intl.DisplayNames(uiLocale, { type: "language", fallback: "none" }).of(language.trim());
  } catch {
    return undefined;
  }
}

// Reading languages the account settings offer that no UI catalog covers.
const extraLanguages = ["ar"];

/**
 * The language the request is sent with; null is "Not sure". A draft that was never given a choice
 * offers the reading language, then the app language. One saved before the picker keeps the tag typed into it.
 */
export function sourceLanguage(draft: { language: string; languageChosen?: boolean }, reading: string | null | undefined, app: string): string | null {
  const typed = draft.language.trim();
  return typed || (draft.languageChosen ? null : reading || app);
}

export function sourceLanguageOptions(uiLocale: string, selected: string | null): { tag: string; label: string }[] {
  const tags = new Set([...enabledLocales.map(item => item.tag as string), ...extraLanguages]);
  if (selected) tags.add(selected);
  const label = (tag: string) => originalLanguageName(tag, uiLocale) ?? enabledLocales.find(item => item.tag === tag)?.autonym ?? tag;
  return [...tags].map(tag => ({ tag, label: label(tag) })).sort((a, b) => a.label.localeCompare(b.label, uiLocale));
}
