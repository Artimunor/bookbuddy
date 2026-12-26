import type { CompletionProjection } from "@plannearby/api-contract";
import { usePortal } from "../now/common";
import { languageLabel } from "../time";

type LineLabelProps = Pick<CompletionProjection["approvedScope"]["lines"][number]["label"], "original" | "reading">;

/** A quote or bill line's name inside a heading or row, where the two-language block would not fit. The original always stays visible. */
export function LineLabel({ original, reading }: LineLabelProps) {
  const { t, locale } = usePortal();
  if (!reading) return <bdi lang={original.language}>{original.text}</bdi>;
  const translated = reading.status === "ready";
  return <>
    <bdi lang={translated ? reading.language : original.language}>{translated ? reading.text : original.text}</bdi>
    <span className="mt-0.5 block text-supporting text-muted">{translated
      ? <>{t("web.portal.closeout.original", { language: languageLabel(original.language, locale) })}: <bdi lang={original.language}>{original.text}</bdi></>
      : reading.status === "pending" ? t("web.portal.closeout.pendingTranslation") : t("web.portal.closeout.unavailableTranslation")}</span>
  </>;
}
