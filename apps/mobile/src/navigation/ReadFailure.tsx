import { useCanGoBack, useRouter, type ErrorBoundaryProps } from "expo-router";
import type { ReactNode } from "react";
import { useT } from "../i18n";
import { LocalReadError } from "../repository/hooks";
import { Screen, StatusBanner, type StatusBannerProps } from "../ui/controls";

/** Takes the place of one screen whose data on this phone could not be read. Any other error is a bug and goes on up. */
export function ReadFailure({ error, retry }: ErrorBoundaryProps) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const t = useT();
  if (!(error instanceof LocalReadError)) throw error;
  return <FailedScreen label={t("mobile.customerQuote.error")} onBack={canGoBack ? () => router.back() : undefined} onRetry={() => void retry()} />;
}

export function FailedScreen({ label, state = "not-sent", retryDisabled, onBack, onRetry, children }: {
  label: string; state?: StatusBannerProps["state"]; retryDisabled?: boolean; onBack?: () => void; onRetry: () => void; children?: ReactNode;
}) {
  const t = useT();
  return <Screen title={t("shared.app.name")}
    navigation={onBack && { kind: "back", label: t("shared.action.back"), onPress: onBack }}>
    <StatusBanner state={state} label={label} action={{ label: t("shared.action.retry"), disabled: retryDisabled, onPress: onRetry }} />
    {children}
  </Screen>;
}
