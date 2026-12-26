import type { CompletionProjection } from "@plannearby/api-contract";
import { usePortal } from "../now/common";
import { languageLabel } from "../time";

type BusinessText = Pick<CompletionProjection["approvedScope"]["lines"][number]["label"], "original" | "reading">;

/** For a page with an UntranslatedNote, which says once what every text would otherwise repeat. */
export function translatedOnly(text: BusinessText): BusinessText {
  return text.reading?.status === "ready" ? text : { original: text.original, reading: null };
}

const base = (tag: string) => new Intl.Locale(tag).language;

/** The texts this person cannot read: neither translated nor written in a language they use here. */
export function useUntranslated() {
  const { locale, preferences } = usePortal();
  const reads = new Set([base(locale), ...(preferences?.readingLocale ? [base(preferences.readingLocale)] : [])]);
  return (texts: readonly BusinessText[]) => texts.filter(({ original, reading }) => reading?.status !== "ready" && !reads.has(base(original.language)));
}

/** One quiet line per page. Renders nothing when the reader can read everything. */
export function UntranslatedNote({ provider, texts }: { provider: string; texts: readonly BusinessText[] }) {
  const { t, locale, preferences } = usePortal();
  const missing = useUntranslated()(texts);
  if (!missing.length) return null;
  const [first, ...others] = new Set(missing.map(({ original }) => base(original.language)));
  const language = languageLabel(first, locale);
  // Someone who chose to read originals may have a translation they did not ask for, so the line does not say there is none.
  return <p className="untranslated-note text-supporting text-muted">{others.length || !preferences?.readingLocale ? t("web.portal.closeout.textOwnLanguage", { provider })
    : missing.length < texts.length ? t("web.portal.closeout.textPartlyIn", { provider, language })
    : t("web.portal.closeout.textOnlyIn", { provider, language })}</p>;
}
