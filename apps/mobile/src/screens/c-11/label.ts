import { billStanding } from "@plannearby/domain";
import type { Translator } from "@plannearby/i18n";

export function billLabel(t: Translator<"mobile">["t"], bill: Parameters<typeof billStanding>[0] & { number: string }): string {
  switch (billStanding(bill)) {
    case "due": return t("mobile.aftercare.billDue");
    case "partly_held": return t("mobile.aftercare.due");
    case "held": return t("shared.notice.billCollectionDeferred");
    case "checking": return t("mobile.aftercare.recordChecking");
    case "paid": return t("mobile.aftercare.paid");
    case "replaced": return t("mobile.aftercare.replaced", { number: bill.number });
  }
}
