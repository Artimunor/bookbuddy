import type { ConfigContext, ExpoConfig } from "expo/config";
import { readBuildInputs } from "./config-inputs.cjs";

export default function configureApp({ projectRoot }: ConfigContext): ExpoConfig {
  const { linkHost, supportedLocales, supportsRTL } = readBuildInputs(projectRoot);
  const freeLocalSigning = process.env.BOOKBUDDY_LOCAL_FREE_SIGNING === "1";
  const skipLiveActivities = process.env.BOOKBUDDY_SKIP_LIVE_ACTIVITIES === "1";
  const identifier = process.env.BOOKBUDDY_IOS_BUNDLE_ID || "app.bookbuddy.mobile";
  const appleTeamId = process.env.BOOKBUDDY_APPLE_TEAM_ID || undefined;
  const apiBaseUrl = process.env.BOOKBUDDY_API_BASE_URL
    ?? (process.env.APP_ENV === "local" ? "http://localhost:8787/api/v1" : undefined);

  const plugins: NonNullable<ExpoConfig["plugins"]> = [
    "expo-router",
    "expo-dev-client",
    ...(!freeLocalSigning ? ["expo-notifications" as const] : []),
    ["expo-image-picker", {
      cameraPermission: "Allow BookBuddy to take photos you choose to attach.",
      photosPermission: "Allow BookBuddy to open photos you choose to attach.",
    }],
    ["expo-audio", {
      microphonePermission: "Allow BookBuddy to record a voice note when you choose to record.",
      enableBackgroundRecording: false, enableBackgroundPlayback: false,
    }],
    ["expo-location", {
      locationWhenInUsePermission: "Allow BookBuddy to share your live arrival location only while you opt in on the way.",
      locationAlwaysAndWhenInUsePermission: false,
      locationAlwaysPermission: false,
      motionUsagePermission: false,
      isIosBackgroundLocationEnabled: false,
      isAndroidBackgroundLocationEnabled: false,
      isAndroidForegroundServiceEnabled: false,
      isAndroidMotionActivityEnabled: false,
    }],
    ["expo-localization", { supportedLocales, supportsRTL }],
    ["expo-local-authentication", { faceIDPermission: "Allow BookBuddy to unlock saved work with Face ID." }],
    ["expo-sqlite", { useSQLCipher: true }],
    "./src/repository/with-ios-offline-directory.cjs",
    "./plugins/with-disable-script-sandboxing.cjs",
    ...(!skipLiveActivities ? ["./plugins/with-live-activities/index.cjs" as const] : []),
    ...(freeLocalSigning ? ["./plugins/with-free-local-signing.cjs" as const] : []),
  ];

  return {
    name: "BookBuddy",
    slug: "bookbuddy",
    scheme: "bookbuddy",
    ios: {
      bundleIdentifier: identifier,
      ...(appleTeamId && { appleTeamId }),
      ...(!freeLocalSigning && linkHost && { associatedDomains: [`applinks:${linkHost}`] }),
      ...(freeLocalSigning && {
        infoPlist: {
          NSAppTransportSecurity: {
            NSAllowsLocalNetworking: true,
          },
        },
      }),
    },
    android: {
      package: "app.bookbuddy.mobile",
      allowBackup: false,
      ...(linkHost && {
        intentFilters: [
          {
            action: "VIEW",
            autoVerify: true,
            category: ["DEFAULT", "BROWSABLE"],
            data: [{ scheme: "https", host: linkHost, pathPrefix: "/l/" }],
          },
        ],
      }),
    },
    web: { bundler: "metro", output: "single" },
    extra: { apiBaseUrl, ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}) },
    plugins,
    experiments: { typedRoutes: true },
  };
}
