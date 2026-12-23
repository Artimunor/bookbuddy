import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { AppState, View, useWindowDimensions } from "react-native";
import { useApiAccess } from "../../api/provider";
import { useT } from "../../i18n";
import { useSession } from "../../session";
import { Button, ScreenNoticeContext } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import type { TripLink } from "./controller";
import { describeTrip, sharesOffScreen, trips } from "./runtime";

export { initialShare, rememberShare, requestLocationAccess } from "./runtime";

export function useTrip() {
  const { trip, state } = useSyncExternalStore(trips.subscribe, trips.getSnapshot, trips.getSnapshot);
  return { trip, state, start: trips.start, stop: trips.stop };
}

/** Says what this device really does with a shared trip once the app leaves the screen. */
export function useOffScreenNote() {
  const t = useT();
  return sharesOffScreen ? t("mobile.trip.continuesOffScreen") : t("mobile.trip.pausesOffScreen");
}

export function TripHost({ children }: { children: ReactNode }) {
  const { holdTripRequests, requests, connection, isOffline } = useApiAccess();
  const { session } = useSession();
  const t = useT();
  const notificationTitle = t("mobile.trip.sharing");
  const notificationBody = t("mobile.trip.notificationBody");
  const accountId = session?.accountId;
  const contextId = session?.activeContext?.contextId;
  const link = useMemo<TripLink | null>(() => {
    const held = accountId && contextId ? holdTripRequests() : null;
    return held && accountId && contextId ? { ...held, accountId, contextId, offline: isOffline } : null;
    // A new request book means a new credential.
  }, [holdTripRequests, requests, isOffline, accountId, contextId]);
  // Locking must not change the notification to the language of a signed-out phone.
  useLayoutEffect(() => { if (link) describeTrip({ notificationTitle, notificationBody }); }, [link, notificationTitle, notificationBody]);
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
        {!trip ? t("mobile.trip.removing") : !sharing ? t("mobile.trip.waiting") : sharesOffScreen ? t("mobile.trip.sharing") : t("mobile.trip.sharingOnScreen")}
      </Copy>
      {trip && <Button variant="quiet" label={t("mobile.trip.stop")} accessibilityLabel={t("mobile.liveMap.stopAction")} onPress={() => { void stop(); }} />}
    </View>
  );
}

const tripBar = <TripBar />;
