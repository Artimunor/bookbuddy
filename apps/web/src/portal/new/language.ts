import { enabledLocales } from "@plannearby/i18n/locales";

// An empty choice means the person has not picked yet, so the form offers a default and drafts
// saved before the field existed keep working. "und" is a deliberate "Not sure": nothing is sent.
export const languageUnsure = "und";
export const languageNotChosen = "";

// Reading languages the account settings offer that no UI catalog covers.
const extraLanguages = ["ar"];

/** The language the request is sent with, or null when the author is not sure. */
export function sourceLanguage(chosen: string, reading: string | null | undefined, app: string): string | null {
  if (chosen === languageUnsure) return null;
  return chosen || reading || app;
}

export function sourceLanguageOptions(locale: string, selected: string | null): { tag: string; label: string }[] {
  const tags = new Set([...enabledLocales.map(item => item.tag as string), ...extraLanguages]);
  if (selected) tags.add(selected);
  let names: Intl.DisplayNames | null = null;
  try { names = new Intl.DisplayNames([locale], { type: "language" }); } catch { /* Labels fall back to the tag. */ }
  const label = (tag: string) => {
    try { return names?.of(tag) ?? tag; } catch { return tag; }
  };
  const collator = new Intl.Collator(locale);
  return [...tags].map(tag => ({ tag, label: label(tag) })).sort((a, b) => collator.compare(a.label, b.label));
}
