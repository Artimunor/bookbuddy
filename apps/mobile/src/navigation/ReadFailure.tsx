import { useRouter, type ErrorBoundaryProps } from "expo-router";
import { useT } from "../i18n";
import { LocalReadError } from "../repository/hooks";
import { Screen, StatusBanner } from "../ui/controls";

/** Takes the place of one screen whose data on this phone could not be read. Any other error is a bug and goes on up. */
export function ReadFailure({ error, retry }: ErrorBoundaryProps) {
  if (!(error instanceof LocalReadError)) throw error;
  return <FailedScreen onRetry={() => void retry()} />;
}

function FailedScreen({ onRetry }: { onRetry: () => void }) {
  const router = useRouter();
  const t = useT();
  return <Screen title={t("shared.app.name")}
    navigation={router.canGoBack() ? { kind: "back", label: t("shared.action.back"), onPress: () => router.back() } : undefined}>
    <StatusBanner state="not-sent" label={t("mobile.customerQuote.error")} action={{ label: t("shared.action.retry"), onPress: onRetry }} />
  </Screen>;
}
