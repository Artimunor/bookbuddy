import { Button, StatusBanner, TwinText, type TwinContent } from "../../ui";
import { usePortal, useTimes } from "../now/common";
import { useSession } from "../session";
import type { PendingOperationState } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import { languageLabel } from "../time";

export function useCloseout() {
  return { ...usePortal(), times: useTimes() };
}

type AuthoredValue = { original: { text: string; language: string }; reading: { status: "ready"; language: string; text: string } | { status: "pending" | "unavailable" } | null };
export function Authored({ value: { original, reading }, originalShown }: { value: AuthoredValue; originalShown?: boolean }) {
  const { t, locale } = usePortal();
  const twin: TwinContent["reading"] = !reading ? { state: "original" }
    : reading.status === "ready" ? { state: "translated", passage: { text: reading.text, lang: reading.language },
      translationLabel: t("web.portal.work.machineTranslation", { language: languageLabel(reading.language, locale) }),
      originalLabel: t("web.portal.closeout.original", { language: languageLabel(original.language, locale) }) }
    : { state: reading.status, label: reading.status === "pending" ? t("web.portal.closeout.pendingTranslation") : t("web.portal.closeout.unavailableTranslation") };
  return <div className="bb-twin-card"><TwinText original={{ text: original.text, lang: original.language }} reading={twin} originalShown={originalShown} /></div>;
}

export function CommandState({ status, check }: { status: PendingOperationState; check: () => void }) {
  const { t } = usePortal();
  if (status === "checking") return <StatusBanner tone="attention" announce="assertive" title={t("web.portal.closeout.checking")} action={<Button variant="secondary" onClick={check}>{t("web.portal.closeout.checkAgain")}</Button>} />;
  if (status === "failed") return <StatusBanner tone="critical" announce="assertive" title={t("web.portal.closeout.failed")} />;
  return <PendingReceiptNotice state={status} />;
}
export function useScopeKey() {
  const { account, activeContext } = useSession();
  return `${account?.id ?? ""}:${activeContext?.contextId ?? ""}`;
}
