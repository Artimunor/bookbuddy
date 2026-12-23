import { shareVisitLocationRoute, stopVisitLocationRoute } from "@plannearby/api-contract";
import type { ApiClient, ApiResult } from "@plannearby/api-client";
import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { AppState, View, useWindowDimensions } from "react-native";
import { useApiAccess } from "../../api/provider";
import type { RequestBook } from "../../api/requests";
import { useT } from "../../i18n";
import { useSession } from "../../session";
import { Button, ScreenNoticeContext } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import type { SendOutcome, TripLink } from "./controller";
import { trips } from "./runtime";

export { requestLocationAccess } from "./runtime";

const requestLimitMs = 15_000;
const maxReportedAccuracyMeters = 5_000;

export function useTrip() {
  const { trip, state } = useSyncExternalStore(trips.subscribe, trips.getSnapshot, trips.getSnapshot);
  return { trip, state, start: trips.start, stop: trips.stop };
}

function tripRequests(client: ApiClient, requests: RequestBook): Pick<TripLink, "send" | "remove"> {
  async function deliver(call: (signal: AbortSignal) => Promise<ApiResult<unknown>>): Promise<SendOutcome> {
    if (!requests.active) return "failed";
    // The next request waits for this one, so a connection that hangs must not hold back a stop.
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), requestLimitMs);
    try {
      const result = await call(abort.signal);
      if (result.ok) return "ok";
      if ("delivery" in result.error) return result.error.delivery === "unknown" ? "uncertain" : "failed";
      if (result.error.code === "NOT_FOUND") return "not_found";
      if (result.error.code === "RATE_LIMITED") return "rate_limited";
      // A relock drops the credential before React removes this link; that refusal says nothing about the trip.
      return result.error.code === "UNAUTHENTICATED" && requests.active ? "unauthenticated" : "failed";
    } finally { clearTimeout(timeout); }
  }
  return {
    send: (id, { latitude, longitude, heading, accuracyMeters }) => deliver((signal) => client.request(shareVisitLocationRoute, {
      params: { id },
      body: { latitude, longitude, heading: heading === null ? null : heading % 360,
        accuracyMeters: accuracyMeters === null ? null : Math.min(maxReportedAccuracyMeters, accuracyMeters) },
    }, { signal })),
    remove: (id) => deliver((signal) => client.request(stopVisitLocationRoute, { params: { id } }, { signal })),
  };
}

export function TripHost({ children }: { children: ReactNode }) {
  const { client, requests, connection } = useApiAccess();
  const { session } = useSession();
  const accountId = session?.accountId;
  const contextId = session?.activeContext?.contextId;
  const link = useMemo<TripLink | null>(() => client && accountId && contextId
    ? { accountId, contextId, ...tripRequests(client, requests) } : null, [client, requests, accountId, contextId]);
  useLayoutEffect(() => { trips.setLink(link); }, [link]);
  useEffect(() => { trips.setOnline(!connection.offline); }, [connection]);
  useEffect(() => {
    // "inactive" is only a covered app, such as under a permission prompt; positions keep coming.
    const change = (state: string | null | undefined) => { if (state === "active" || state === "background") trips.setForeground(state === "active"); };
    change(AppState.currentState);
    const subscription = AppState.addEventListener("change", change);
    return () => subscription.remove();
  }, []);
  const { checkAt } = useSyncExternalStore(trips.subscribe, trips.getSnapshot, trips.getSnapshot);
  useEffect(() => {
    if (checkAt === null) return;
    const timer = setTimeout(trips.check, Math.max(0, checkAt - Date.now()) + 100);
    return () => clearTimeout(timer);
  }, [checkAt]);
  return <ScreenNoticeContext value={tripBar}>{children}</ScreenNoticeContext>;
}

function TripBar() {
  const { trip, state, stop } = useTrip();
  const t = useT();
  const { color, space } = useBeaconTheme();
  const { fontScale } = useWindowDimensions();
  if (state === "off") return null;
  const sharing = state === "sharing";
  const stacked = !!trip && fontScale >= 1.5;
  return (
    <View style={{
      flexShrink: 0,
      flexDirection: stacked ? "column" : "row",
      alignItems: stacked ? "stretch" : "center",
      columnGap: space.grid[2],
      paddingHorizontal: space.contentInset,
      paddingVertical: space.grid[1],
      backgroundColor: sharing ? color.successSoft : color.attentionSoft,
      borderColor: color.separator,
      borderTopWidth: 1,
      borderBottomWidth: 1,
    }}>
      <Copy variant="label" style={{ color: sharing ? color.successInk : color.attentionInk, ...(!stacked && { flex: 1 }) }}>
        {!trip ? t("mobile.trip.removing") : sharing ? t("mobile.trip.sharing") : t("mobile.trip.waiting")}
      </Copy>
      {trip && <Button variant="quiet" label={t("mobile.trip.stop")} accessibilityLabel={t("mobile.liveMap.stopAction")} onPress={() => { void stop(); }} />}
    </View>
  );
}

const tripBar = <TripBar />;
