import type { CompletionProjection } from "@plannearby/api-contract";
import { usePortal } from "../now/common";
import { languageLabel } from "../time";

type BusinessText = Pick<CompletionProjection["approvedScope"]["lines"][number]["label"], "original" | "reading">;

/** For a page with an UntranslatedNote, which says once what every text would otherwise repeat. */
export function translatedOnly(text: BusinessText): BusinessText {
  return text.reading?.status === "ready" ? text : { original: text.original, reading: null };
}

const base = (tag: string) => new Intl.Locale(tag).language;

/** The texts the reader cannot read here: another language, and no translation. */
export function untranslated(texts: readonly BusinessText[], locale: string) {
  return texts.filter(({ original, reading }) => reading?.status !== "ready" && base(original.language) !== base(locale));
}

/** One quiet line per page. Renders nothing when the reader can read everything. */
export function UntranslatedNote({ provider, texts }: { provider: string; texts: readonly BusinessText[] }) {
  const { t, locale } = usePortal();
  const missing = untranslated(texts, locale);
  if (!missing.length) return null;
  const languages = new Set(missing.map(({ original }) => base(original.language)));
  const [only] = languages;
  const language = languages.size === 1 && only !== "und" ? languageLabel(only, locale) : null;
  return <p className="untranslated-note text-supporting text-muted">{!language ? t("web.portal.closeout.textOwnLanguage", { provider })
    : missing.length < texts.length ? t("web.portal.closeout.textPartlyIn", { provider, language })
    : missing.every(({ reading }) => reading?.status === "pending") ? t("web.portal.closeout.textPending", { provider, language })
    : t("web.portal.closeout.textOnlyIn", { provider, language })}</p>;
}
