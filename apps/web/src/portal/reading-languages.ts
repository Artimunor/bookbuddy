import { appLanguages, type LanguageOption } from "../public/LocaleDropdown";

export const readingLanguages = ["en", "es", "de", "ro", "ar", "pt-PT"] as const;

export function languageFlag(tag: string) {
  return appLanguages.find((language) => language.value === tag)?.flag;
}

/** The empty value keeps messages in the language they were written in. */
export function readingLanguageOptions(locale: string, originalName: string): LanguageOption[] {
  const names = new Intl.DisplayNames([locale], { type: "language" });
  return [{ value: "", name: originalName },
    ...readingLanguages.map((tag) => ({ value: tag, name: names.of(tag) ?? tag, flag: languageFlag(tag) }))];
}
