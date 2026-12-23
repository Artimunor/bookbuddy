import { expect, mock, test } from "bun:test";
import type { Fix } from "./controller";

const settings = { permission: "granted", importance: 3, failing: [] as ("permission" | "channel")[] };
const platform = { OS: "android" };
const appState = { currentState: "active" };
let running = false;
let emit = (_position: object) => {};

// A double keeps the export names of whichever test file replaced the module first, so the push test names the same ones.
mock.module("react-native", () => ({ Platform: platform, AppState: appState }));
mock.module("expo", () => ({ uuid: { v4: () => crypto.randomUUID() }, PermissionStatus: { GRANTED: "granted", UNDETERMINED: "undetermined", DENIED: "denied" } }));
mock.module("expo-modules-core", () => ({ requireOptionalNativeModule: () => null }));
mock.module("expo-notifications", () => ({
  requestPermissionsAsync: async () => ({ granted: true }),
  getExpoPushTokenAsync: async () => ({ data: "" }),
  AndroidImportance: { NONE: 0 },
  getNotificationChannelAsync: async () => {
    if (settings.failing.includes("channel")) throw new Error("read failed");
    return { importance: settings.importance };
  },
}));
mock.module("expo-location/next", () => ({
  BackgroundSessionState: { PENDING: "pending" },
  LocationAccuracy: { FULL: "full", REDUCED: "reduced" },
  LocationProfile: { OTHER_NAVIGATION: "otherNavigation" },
  Location: {
    getNotificationPermissions: async () => {
      if (settings.failing.includes("permission")) throw new Error("read failed");
      return { status: settings.permission };
    },
    getForegroundPermissions: async () => ({ granted: true, status: "granted", accuracy: "full" }),
    getBackgroundSessionStatus: () => ({ state: "notRunning" }),
    ensureBackgroundSessionStarted: async () => { running = true; },
    stopBackgroundSession: async () => { running = false; },
  },
  PositionWatchHandle: class {
    withInterval() { return this; }
    restart() { return true; }
    dispose() {}
    addListener(listener: typeof emit) { emit = listener; return { remove: () => { emit = () => {}; } }; }
  },
}));

// Install the native module doubles before the capture module loads.
const { capture } = await import("./capture.native");
// Later test files share these doubles.
platform.OS = "ios";

const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

test("behind another app on Android, a failed notification read keeps the watch and a real block ends it", async () => {
  const fixes: Fix[] = [];
  const ended: string[] = [];
  const stop = await capture.watch((fix) => { fixes.push(fix); }, (reason) => { ended.push(reason); });
  const position = async () => {
    emit({ coordinates: { latitude: 38.7, longitude: -9.1 }, heading: 90, horizontalAccuracy: 5, timestamp: 1 });
    await settle();
  };
  expect(capture.offScreen()).toBe("continues");
  appState.currentState = "background";
  for (const failing of [["permission"], ["channel"], ["permission", "channel"]] as const) {
    settings.failing = [...failing];
    await position();
  }
  expect(fixes).toHaveLength(3);
  expect(ended).toEqual([]);
  expect(running).toBe(true);

  // Turned off on the notification itself, while the other read fails.
  settings.failing = ["permission"];
  settings.importance = 0;
  await position();
  expect(fixes).toHaveLength(3);
  expect(ended).toEqual(["lost"]);
  expect(capture.offScreen()).toBe("refused");
  expect(running).toBe(false);

  settings.failing = ["permission", "channel"];
  await capture.review();
  expect(capture.offScreen()).toBe("refused");
  settings.importance = 3;
  settings.failing = ["channel"];
  settings.permission = "denied";
  await capture.review();
  expect(capture.offScreen()).toBe("refused");
  stop?.();
});
