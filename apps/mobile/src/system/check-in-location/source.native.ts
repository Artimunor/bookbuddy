import { Location, LocationAccuracy, LocationProfile, PositionWatchHandle } from "expo-location/next";
import { AppState, Platform } from "react-native";
import type { PointSource } from "./point";

export const source: PointSource | null = {
  async request() {
    const permission = await Location.requestForegroundPermissions();
    // An approximate position is kilometres wide, and no record keeps one that wide.
    if (!permission.granted || permission.accuracy !== LocationAccuracy.FULL) return false;
    if (Platform.OS === "android" && !await Location.enableLocationServices().catch(() => false)) return false;
    return Location.hasLocationServicesEnabled();
  },
  async granted() {
    const { granted, accuracy } = await Location.getForegroundPermissions();
    return granted && accuracy === LocationAccuracy.FULL;
  },
  watch(onFix, onEnd) {
    const handle = new PositionWatchHandle(LocationProfile.OTHER_NAVIGATION);
    handle.addListener(({ coordinates, horizontalAccuracy, timestamp, mocked }) => {
      onFix({ ...coordinates, accuracyMeters: horizontalAccuracy, at: timestamp, mocked });
    }, onEnd);
    return () => handle.dispose();
  },
  onLeave(leave) {
    const subscription = AppState.addEventListener("change", (state) => { if (state !== "active") leave(); });
    if (AppState.currentState !== "active") leave();
    return () => subscription.remove();
  },
};
