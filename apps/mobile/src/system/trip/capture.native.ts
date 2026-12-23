import { PermissionStatus } from "expo";
import { BackgroundSessionState, Location, LocationAccuracy, LocationProfile, PositionWatchHandle, type Position } from "expo-location/next";
import { requireOptionalNativeModule } from "expo-modules-core";
import * as Notifications from "expo-notifications";
import { AppState, Platform } from "react-native";
import type { Fix, OffScreen, TripCapture, TripNotice } from "./controller";

interface TripSessionNative {
  /** False before iOS 17, which stops positions as soon as the app leaves the screen. */
  supported: boolean;
  begin(): Promise<void>;
  end(): Promise<void>;
}
const android = Platform.OS === "android";
const tripSession = Platform.OS === "ios" ? requireOptionalNativeModule<TripSessionNative>("PlanNearbyTripSession") : null;
const secondsBetweenPositions = 5;
/** Fixed inside expo-location. */
const serviceChannel = "expo.location.next.notification.channel";

const known = (value: number | null) => value !== null && Number.isFinite(value) && value >= 0 ? value : null;
const toFix = ({ coordinates, heading, horizontalAccuracy, timestamp }: Position): Fix => ({
  ...coordinates, heading: known(heading), accuracyMeters: known(horizontalAccuracy), at: timestamp,
});

let notice: TripNotice = {};
let notifications = PermissionStatus.UNDETERMINED;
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

/** Android would run the service with its notification hidden, and nobody may be followed without seeing it. */
function offScreen(): OffScreen {
  if (!android) return tripSession?.supported === true ? "continues" : "pauses";
  if (notifications === PermissionStatus.GRANTED) return "continues";
  return notifications === PermissionStatus.DENIED ? "refused" : "asks";
}

const matchService = async () => owner && offScreen() === "continues"
  ? Location.ensureBackgroundSessionStarted({ ...notice, stopOnTaskRemoved: true }) : Location.stopBackgroundSession();

async function readNotifications() {
  const [permission, channel] = await Promise.allSettled([Location.getNotificationPermissions(), Notifications.getNotificationChannelAsync(serviceChannel)]);
  // "Turn off" on the notification itself blocks only its channel.
  if (channel.status === "fulfilled" && channel.value?.importance === Notifications.AndroidImportance.NONE) return PermissionStatus.DENIED;
  if (permission.status === "fulfilled" && (channel.status === "fulfilled" || permission.value.status !== PermissionStatus.GRANTED)) return permission.value.status;
  // A failed read says nothing new. Guessing "not allowed" would end a watch that can begin again only on screen.
  return notifications;
}

async function review() {
  if (!android) return;
  const before = notifications;
  notifications = await readNotifications();
  if (owner && notifications !== before) void inTurn(matchService);
}

function indicate(watch: object) {
  owner = watch;
  return inTurn(async () => {
    if (!android) return tripSession?.begin();
    for (let tries = 0; tries < 30 && Location.getBackgroundSessionStatus().state === BackgroundSessionState.PENDING; tries++) {
      await new Promise<void>((resolve) => { setTimeout(resolve, 100); });
    }
    return matchService();
  });
}

function stopIndicating(watch: object) {
  if (owner !== watch) return;
  owner = null;
  void inTurn(async () => android ? Location.stopBackgroundSession() : tripSession?.end());
}

export function describeTrip(next: TripNotice) {
  notice = next;
  if (android && owner) void inTurn(matchService);
}

/** Never asks for access "always": the system indicator is what keeps positions coming off screen. */
export const capture: TripCapture = {
  offScreen,
  review,
  async request() {
    const permission = await Location.requestForegroundPermissions();
    // An approximate position is kilometres wide, which no map can show as a way.
    if (!permission.granted || permission.accuracy !== LocationAccuracy.FULL) return false;
    if (android) {
      if (!await Location.enableLocationServices().catch(() => false)) return false;
      await review();
      if (offScreen() === "asks") {
        await Location.requestNotificationPermissions().catch(() => undefined);
        await review();
      }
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
    await review();
    const watch = {};
    await indicate(watch);
    try {
      const handle = new PositionWatchHandle(LocationProfile.OTHER_NAVIGATION).withInterval(secondsBetweenPositions);
      handle.restart();
      const subscription = handle.addListener((position) => {
        if (!android || AppState.currentState === "active") { onFix(toFix(position)); return; }
        // The notification can be switched off from outside the app while it is what allows this position.
        void review().then(() => { if (offScreen() === "continues") onFix(toFix(position)); else onEnd("lost"); });
      }, () => {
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
