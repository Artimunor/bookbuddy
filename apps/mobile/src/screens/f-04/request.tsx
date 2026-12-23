import { getJobRequestRoute, type JobRequest } from "@plannearby/api-contract";
import { useState } from "react";
import { View } from "react-native";
import { useRemote } from "../../api";
import type { RemoteStatus } from "../../api/requests";
import { useFormat, useT } from "../../i18n";
import { Button, Card, Disclosure, ListRow, TwinCard } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { siteTime } from "../f-01/Screen";
import { closedRequest, toggleRequest } from "../f-03/request-twin";
import { useRequestTwin, useRereadWhilePending } from "../f-03/use-request-twin";

// After a claim the foreman has no other read of the request text. It loads on the first open only, so a screen
// that is never asked costs nothing.
export function CustomerRequest({ jobId, onNavigate }: { jobId: string; onNavigate: (path: string) => void }) {
  const [disclosure, setDisclosure] = useState(closedRequest);
  const remote = useRemote(getJobRequestRoute, { params: { j: jobId } }, { enabled: disclosure.requested });
  useRereadWhilePending(disclosure.open && remote.data?.request.translation?.status === "pending", remote.refresh);
  return <CustomerRequestView open={disclosure.open} status={remote.status} data={remote.data} onToggle={() => setDisclosure(toggleRequest)}
    onRetry={() => { void remote.refresh(); }} onNavigate={onNavigate} />;
}

export function CustomerRequestView({ open, status, data, onToggle, onRetry, onNavigate, originalOpen }: {
  open: boolean; status: RemoteStatus; data: JobRequest | null; onToggle: () => void; onRetry: () => void; onNavigate: (path: string) => void;
  originalOpen?: boolean;
}) {
  const t = useT(); const format = useFormat(); const { space } = useBeaconTheme();
  const { twin } = useRequestTwin();
  const request = data?.request;
  const card = request ? twin(request, originalOpen) : null;
  return <View style={{ gap: space.grid[3] }}>
    <Disclosure label={open ? t("mobile.requestReader.hideRequest") : t("mobile.requestReader.showRequest")} expanded={open} onPress={onToggle} />
    {open && <>
      {(status === "idle" || status === "loading") && <Copy accessibilityLiveRegion="polite">{t("mobile.foremanHome.loading")}</Copy>}
      {status === "offline" && <Copy>{t("mobile.foremanHome.offline")}</Copy>}
      {(status === "error" || (status === "ready" && !request)) && <><Copy>{t("mobile.foremanHome.unavailable")}</Copy><Button label={t("mobile.foremanHome.retry")} onPress={onRetry} /></>}
      {data && request && status === "ready" && <>
        {card ? <TwinCard {...card} title={t("mobile.foremanHome.requestSent", { time: siteTime(format, request.submitted.at, data.siteZone) })} /> : <Copy>{t("mobile.foremanHome.voiceOnly")}</Copy>}
        {!!request.photos.length && <Card dense>
          {request.photos.map((photo, index) => <ListRow key={photo.attachmentId} glyph="▧" label={t("mobile.foremanHome.requestPhoto", { number: index + 1, count: request.photos.length })}
            onPress={photo.availability === "available" ? () => onNavigate(`/media/${photo.attachmentId}`) : undefined} />)}
        </Card>}
      </>}
    </>}
  </View>;
}
