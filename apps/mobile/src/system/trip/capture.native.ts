import { PermissionStatus } from "expo";
import { BackgroundSessionState, Location, LocationAccuracy, LocationProfile, PositionWatchHandle, type Position } from "expo-location/next";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import type { Fix, TripCapture, TripNotice } from "./controller";

interface TripSessionNative {
  /** False before iOS 17, which stops positions as soon as the app leaves the screen. */
  supported: boolean;
  begin(): Promise<void>;
  end(): Promise<void>;
}
const android = Platform.OS === "android";
const tripSession = Platform.OS === "ios" ? requireOptionalNativeModule<TripSessionNative>("PlanNearbyTripSession") : null;
const secondsBetweenPositions = 5;

const known = (value: number | null) => value !== null && Number.isFinite(value) && value >= 0 ? value : null;
const toFix = ({ coordinates, heading, horizontalAccuracy, timestamp }: Position): Fix => ({
  ...coordinates, heading: known(heading), accuracyMeters: known(horizontalAccuracy), at: timestamp,
});

let notice: TripNotice = {};
/** The watch the indicator stands for. A replaced watch may still be starting, and must not end its successor's. */
let owner: object | null = null;
let turn: Promise<unknown> = Promise.resolve();
/** The system indicator cannot begin again while it is still ending. */
function inTurn(step: () => Promise<unknown>) {
  turn = turn.then(step).catch(() => undefined);
  return turn;
}

// Android would bring back the notification of a process that died, with nothing being shared.
if (android) void inTurn(() => Location.stopBackgroundSession());

const showService = () => Location.ensureBackgroundSessionStarted({ ...notice, stopOnTaskRemoved: true });

function indicate(watch: object) {
  owner = watch;
  return inTurn(async () => {
    if (!android) return tripSession?.begin();
    for (let tries = 0; tries < 30 && Location.getBackgroundSessionStatus().state === BackgroundSessionState.PENDING; tries++) {
      await new Promise<void>((resolve) => { setTimeout(resolve, 100); });
    }
    return showService();
  });
}

function stopIndicating(watch: object) {
  if (owner !== watch) return;
  owner = null;
  void inTurn(async () => android ? Location.stopBackgroundSession() : tripSession?.end());
}

export function describeTrip(next: TripNotice) {
  notice = next;
  if (android && owner) void inTurn(async () => owner ? showService() : undefined);
}

/** Never asks for access "always": the system indicator is what keeps positions coming off screen. */
export const capture: TripCapture = {
  background: android || tripSession?.supported === true,
  async request() {
    const permission = await Location.requestForegroundPermissions();
    // An approximate position is kilometres wide, which no map can show as a way.
    if (!permission.granted || permission.accuracy !== LocationAccuracy.FULL) return false;
    if (android) {
      if (!await Location.enableLocationServices().catch(() => false)) return false;
      // Sharing works without it, but then the notification that says so stays hidden.
      const notifications = await Location.getNotificationPermissions().catch(() => null);
      if (notifications?.status === PermissionStatus.UNDETERMINED) await Location.requestNotificationPermissions().catch(() => undefined);
    }
    return Location.hasLocationServicesEnabled();
  },
  async access() {
    const { granted, status } = await Location.getForegroundPermissions();
    return granted ? "granted" : status === PermissionStatus.UNDETERMINED ? "undecided" : "refused";
  },
  async watch(onFix, onEnd) {
    let permission = await Location.getForegroundPermissions();
    // iOS forgets "Allow Once" and a one-time precise position after a while.
    if (permission.status === PermissionStatus.UNDETERMINED || (permission.granted && permission.accuracy === LocationAccuracy.REDUCED)) {
      permission = await Location.requestForegroundPermissions();
    }
    if (!permission.granted) return null;
    const watch = {};
    await indicate(watch);
    try {
      const handle = new PositionWatchHandle(LocationProfile.OTHER_NAVIGATION).withInterval(secondsBetweenPositions);
      handle.restart();
      const subscription = handle.addListener((position) => onFix(toFix(position)), () => {
        void Location.getForegroundPermissions().then(({ granted }) => onEnd(granted ? "lost" : "refused"), () => onEnd("lost"));
      });
      return () => {
        subscription.remove();
        handle.dispose();
        stopIndicating(watch);
      };
    } catch (error) {
      stopIndicating(watch);
      throw error;
    }
  },
};
