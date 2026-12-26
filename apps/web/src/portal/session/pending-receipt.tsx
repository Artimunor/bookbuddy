import { createWebTranslator } from "@plannearby/i18n/web";
import { StatusBanner } from "../../ui";
import { useSession } from "./index";
import type { PendingOperationState } from "./pending-operation";

export function PendingReceiptNotice({ state }: { state: PendingOperationState }) {
  const { locale } = useSession();
  const { t } = createWebTranslator(locale);
  if (state === "unknown") return <StatusBanner tone="attention" announce="assertive" title={t("web.portal.auth.receiptUnknown")} />;
  if (state === "committed") return <StatusBanner tone="success" announce="polite" title={t("web.portal.auth.receiptCommitted")} />;
  return null;
}
