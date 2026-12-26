import config from "../locales.json";

export type LocaleTag = keyof typeof config.enabledLocales;
export type LocaleFlag = (typeof config.enabledLocales)[LocaleTag]["flag"];
type PseudoLocaleTag = keyof typeof config.pseudoLocales;
type Direction = "ltr" | "rtl";

export function isEnabledLocale(tag: string): tag is LocaleTag {
  return Object.hasOwn(config.enabledLocales, tag);
}

export function flagEmojiOf(flag: string): string {
  const upper = flag.toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return "";
  return String.fromCodePoint(0x1f1e6 + upper.charCodeAt(0) - 65, 0x1f1e6 + upper.charCodeAt(1) - 65);
}

export const defaultLocale: LocaleTag = (() => {
  if (!isEnabledLocale(config.defaultLocale)) throw new Error("The default locale must be enabled");
  return config.defaultLocale;
})();

export function directionOf(tag: LocaleTag | PseudoLocaleTag): Direction {
  const { dir } = isEnabledLocale(tag) ? config.enabledLocales[tag] : config.pseudoLocales[tag];
  if (dir !== "ltr" && dir !== "rtl") throw new Error(`Invalid direction for ${tag}`);
  return dir;
}

export const enabledLocales = Object.freeze((Object.keys(config.enabledLocales) as LocaleTag[]).map((tag) => {
  const entry = config.enabledLocales[tag];
  return Object.freeze({
    tag,
    autonym: entry.autonym,
    dir: directionOf(tag),
    flag: entry.flag as LocaleFlag,
    flagEmoji: flagEmojiOf(entry.flag),
  });
}));

const languageNames = new Map<string, Intl.DisplayNames>();

/** Undefined when the language cannot be named: no Intl.DisplayNames, or a tag it does not know or accept. */
export function languageName(tag: string, uiLocale: string): string | undefined {
  if (typeof Intl.DisplayNames !== "function") return;
  try {
    let names = languageNames.get(uiLocale);
    if (!names) {
      // "standard" names de-CH by language and country instead of "Swiss High German".
      names = new Intl.DisplayNames(uiLocale, { type: "language", languageDisplay: "standard", fallback: "none" });
      languageNames.set(uiLocale, names);
    }
    // European Portuguese is just "Portuguese" to readers in Europe.
    return names.of(tag.toLowerCase() === "pt-pt" ? "pt" : tag);
  } catch {
    return undefined;
  }
}

export function resolveLocale(requested: readonly string[]): LocaleTag {
  for (const request of requested) {
    let tag: string | undefined;
    try {
      [tag] = Intl.getCanonicalLocales(request.trim());
    } catch {
      continue;
    }
    if (!tag) continue;

    for (;;) {
      if (isEnabledLocale(tag)) return tag;
      const separator = tag.lastIndexOf("-");
      if (separator === -1) break;
      tag = tag.slice(0, separator);
    }

    if (Object.hasOwn(config.languageDefaults, tag)) {
      const fallback = config.languageDefaults[tag as keyof typeof config.languageDefaults];
      if (isEnabledLocale(fallback)) return fallback;
    }
  }
  return defaultLocale;
}
