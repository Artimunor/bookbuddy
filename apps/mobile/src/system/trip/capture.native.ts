import * as Location from "expo-location";
import { Platform } from "react-native";
import type { Fix, TripCapture } from "./controller";

const known = (value: number | null) => value !== null && Number.isFinite(value) && value >= 0 ? value : null;
const toFix = ({ coords, timestamp }: Location.LocationObject): Fix => ({
  latitude: coords.latitude, longitude: coords.longitude, heading: known(coords.heading), accuracyMeters: known(coords.accuracy), at: timestamp,
});

/** Positions arrive only while the app is on screen. */
export const capture: TripCapture = {
  async request() {
    if (!(await Location.requestForegroundPermissionsAsync()).granted) return false;
    // Android offers to switch location on; declining may still leave GPS available.
    if (Platform.OS === "android") await Location.enableNetworkProviderAsync().catch(() => undefined);
    return Location.hasServicesEnabledAsync();
  },
  async watch(onFix, onEnd) {
    let permission = await Location.getForegroundPermissionsAsync();
    // iOS forgets "Allow Once" after a while in the background.
    if (permission.status === Location.PermissionStatus.UNDETERMINED) permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return null;
    const subscription = await Location.watchPositionAsync({
      accuracy: Location.Accuracy.High,
      timeInterval: 5_000,
      // A standing phone must keep reporting, or viewers would see the trip go stale.
      distanceInterval: 0,
      // The dialog pauses the app, so asking on every resume would ask again as soon as it is declined.
      mayShowUserSettingsDialog: false,
    }, (location) => onFix(toFix(location)), () => {
      void Location.getForegroundPermissionsAsync().then(({ granted }) => {
        if (!granted) onEnd("refused");
        // On iOS an error closes the stream; Android keeps the request and recovers by itself.
        else if (Platform.OS === "ios") onEnd("lost");
      }, () => onEnd("lost"));
    });
    return () => subscription.remove();
  },
};
