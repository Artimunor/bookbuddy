import { View } from "react-native";
import type { RemoteStatus } from "../../api";
import { useT } from "../../i18n";
import { Button, Card, ListRow } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";

// Only what is shown. The response also carries a booking identifier; it identifies a participant's booking
// and is deliberately left out of this view.
export type FeedbackPage = {
  feedback: readonly { stars: number; comment: string | null; submittedAt: number }[];
  page: { cursor: string | null };
};

export type FeedbackState = {
  open: boolean; status: RemoteStatus; data: FeedbackPage | null; paged: boolean;
  onToggle: () => void; onPage: (cursor?: string) => void; onRetry: () => void;
};

export function SessionFeedback({ feedback, date }: { feedback: FeedbackState; date: (at: number) => string }) {
  const t = useT();
  const { color, space } = useBeaconTheme();
  const { open, status, data, paged } = feedback;
  const nextCursor = data?.page.cursor;
  return <Card>
    <ListRow label={t("mobile.sessionSetup.feedback")} description={t("mobile.sessionSetup.feedbackDetail")} onPress={feedback.onToggle} />
    {open && <>
      {(status === "idle" || status === "loading") && <Copy>{t("mobile.provider.loading")}</Copy>}
      {(status === "error" || status === "offline") && <>
        <Copy>{t("mobile.provider.unavailable")}</Copy>
        <Button variant="quiet" label={t("mobile.provider.retry")} onPress={feedback.onRetry} />
      </>}
      {status === "ready" && data && <>
        {!data.feedback.length && <Copy>{t("mobile.sessionSetup.noFeedback")}</Copy>}
        {data.feedback.map((item, index) => <View key={index} style={{ gap: space.grid[1], paddingTop: space.grid[3], borderTopWidth: index ? 1 : 0, borderTopColor: color.separator }}>
          <Copy variant="label" accessibilityLabel={t("mobile.aftercare.stars", { count: item.stars })}>{"★".repeat(item.stars)}{"☆".repeat(5 - item.stars)}</Copy>
          {!!item.comment && <Copy>{item.comment}</Copy>}
          <Copy variant="supporting" style={{ color: color.muted }}>{date(item.submittedAt)}</Copy>
        </View>)}
        {nextCursor && <Button variant="quiet" label={t("mobile.sessionSetup.nextPage")} onPress={() => feedback.onPage(nextCursor)} />}
        {paged && <Button variant="quiet" label={t("mobile.sessionSetup.firstPage")} onPress={() => feedback.onPage()} />}
      </>}
    </>}
  </Card>;
}
