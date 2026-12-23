import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { AppState, View, useWindowDimensions } from "react-native";
import { useApiAccess } from "../../api/provider";
import { useT } from "../../i18n";
import { useSession } from "../../session";
import { useSync } from "../../sync";
import { Button, ScreenNoticeContext } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import type { TripLink } from "./controller";
import { describeTrip, trips } from "./runtime";

export { initialShare, rememberShare } from "./runtime";

const useSnapshot = () => useSyncExternalStore(trips.subscribe, trips.getSnapshot, trips.getSnapshot);

export function useTrip() {
  const { trip, pending, departure, state, offScreen } = useSnapshot();
  return { trip, pending, departure, state, offScreen, start: trips.start, depart: trips.depart, retryDeparture: trips.retryDeparture, dropDeparture: trips.dropDeparture, stop: trips.stop, requestAccess: trips.request };
}

/** Says what this device really does with a shared trip once the app leaves the screen. */
export function useOffScreenNote() {
  const t = useT();
  const { offScreen } = useSnapshot();
  switch (offScreen) {
    case "continues": return t("mobile.trip.continuesOffScreen");
    case "pauses": return t("mobile.trip.pausesOffScreen");
    case "asks": return t("mobile.trip.notificationsNeeded");
    case "refused": return t("mobile.trip.notificationsOff");
  }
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
  const sync = useSync();
  const refreshSync = useRef(sync.refresh);
  refreshSync.current = sync.refresh;
  const { departure } = useSnapshot();
  // The worker's own shift, and with it every Now page, learns of an accepted departure only through a sync; one per answer, also when a resend is the one answered.
  const recorded = departure?.state === "recorded" ? `${departure.assignmentId}:${departure.at}` : null;
  useEffect(() => { if (recorded) void refreshSync.current(); }, [recorded]);
  const { checkAt } = useSnapshot();
  useEffect(() => {
    if (checkAt === null) return;
    const timer = setTimeout(trips.check, Math.max(0, checkAt - Date.now()) + 100);
    return () => clearTimeout(timer);
  }, [checkAt]);
  return <ScreenNoticeContext value={tripBar}>{children}</ScreenNoticeContext>;
}

function TripBar() {
  const { state, locked, offScreen } = useSnapshot();
  const t = useT();
  const { color, space } = useBeaconTheme();
  const { fontScale } = useWindowDimensions();
  if (state === "off") return null;
  const sharing = state === "sharing";
  const running = sharing || state === "waiting";
  const stacked = running && fontScale >= 1.5;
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
        {!running ? locked ? t("mobile.trip.removingLocked") : t("mobile.trip.removing")
          : !sharing ? t("mobile.trip.waiting") : offScreen === "continues" ? t("mobile.trip.sharing") : t("mobile.trip.sharingOnScreen")}
      </Copy>
      {running && <Button variant="quiet" label={t("mobile.trip.stop")} accessibilityLabel={t("mobile.liveMap.stopAction")} onPress={() => { void trips.stop(); }} />}
    </View>
  );
}

const tripBar = <TripBar />;
