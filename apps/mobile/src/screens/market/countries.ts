import { marketCountries, marketPlaceSearchKey } from "@plannearby/domain";
import type { LocaleTag } from "@plannearby/i18n/locales";
import { getRegionNames } from "../../i18n/time";

export type Country = (typeof marketCountries)[number];
export type CountryChoice = { country: Country; label: string; key: string };
const english = new Map(marketCountries.map(country => [country.countryCode, country.name]));
const labels = new Map<LocaleTag, Map<string, string>>();
let picker: { locale: LocaleTag; choices: CountryChoice[] } | undefined;

export function countryLabel(locale: LocaleTag, code: string): string {
  let names = labels.get(locale);
  if (!names) labels.set(locale, names = new Map());
  const cached = names.get(code);
  if (cached) return cached;
  const localized = getRegionNames(locale)?.of(code);
  const label = localized && localized !== code ? localized : english.get(code) ?? code;
  names.set(code, label);
  return label;
}

export function matchingCountries(locale: LocaleTag, search: string): readonly CountryChoice[] {
  if (picker?.locale !== locale) {
    const choices = marketCountries.map(country => {
      const label = countryLabel(locale, country.countryCode);
      const key = marketPlaceSearchKey(`${label}\0${country.name}\0${country.countryCode}`);
      return { country, label, key };
    });
    if (typeof Intl.Collator === "function") {
      const collator = new Intl.Collator(locale);
      choices.sort((a, b) => collator.compare(a.label, b.label));
    }
    picker = { locale, choices };
  }
  const needle = marketPlaceSearchKey(search);
  return needle ? picker.choices.filter(item => item.key.includes(needle)) : picker.choices;
}
