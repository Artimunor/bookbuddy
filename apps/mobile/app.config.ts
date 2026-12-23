import type { ConfigContext, ExpoConfig } from "expo/config";
import { readBuildInputs } from "./config-inputs.cjs";

/** What iOS shows when it asks for access, in every language of the app. */
function locationPrompts(locale: string) {
  const messages: Record<string, string | undefined> = require(`../../packages/i18n/catalogs/${locale}/mobile.json`);
  const whenInUse = messages["mobile.trip.permission"];
  const precise = messages["mobile.trip.precisePermission"];
  if (!whenInUse || !precise) throw new Error(`The location prompts are missing in ${locale}`);
  return { whenInUse, precise };
}

export default function configureApp({ projectRoot }: ConfigContext): ExpoConfig {
  const { linkHost, supportedLocales, supportsRTL } = readBuildInputs(projectRoot);
  const freeLocalSigning = process.env.PLANNEARBY_LOCAL_FREE_SIGNING === "1";
  const skipLiveActivities = process.env.PLANNEARBY_SKIP_LIVE_ACTIVITIES === "1";
  const identifier = process.env.PLANNEARBY_IOS_BUNDLE_ID || "app.plannearby.mobile";
  const appleTeamId = process.env.PLANNEARBY_APPLE_TEAM_ID || undefined;
  const apiBaseUrl = process.env.PLANNEARBY_API_BASE_URL
    ?? (process.env.APP_ENV === "local" ? "http://localhost:8787/api/v1" : undefined);
  const prompts = locationPrompts("en");
  const cartoBasemapsKey = process.env.PLANNEARBY_CARTO_BASEMAPS_KEY;

  const plugins: NonNullable<ExpoConfig["plugins"]> = [
    "expo-router",
    "expo-dev-client",
    ...(!freeLocalSigning ? [[
      "expo-notifications",
      {
        icon: "./assets/icons/notification-icon.png",
        color: "#0F5E45",
      },
    ] as [string, { icon: string; color: string }]] : []),
    ["expo-image-picker", {
      cameraPermission: "Allow Plan Nearby to take photos you choose to attach.",
      photosPermission: "Allow Plan Nearby to open photos you choose to attach.",
    }],
    ["expo-audio", {
      microphonePermission: "Allow Plan Nearby to record a voice note when you choose to record.",
      enableBackgroundRecording: false, enableBackgroundPlayback: false,
    }],
    ["expo-location", {
      locationWhenInUsePermission: prompts.whenInUse,
      locationFullAccuracyPermission: prompts.precise,
      locationAlwaysAndWhenInUsePermission: false,
      locationAlwaysPermission: false,
      motionUsagePermission: false,
      // A shared trip goes on off screen under "while using", shown by the system's own indicator.
      isIosBackgroundLocationEnabled: true,
      isAndroidForegroundServiceEnabled: true,
      isAndroidBackgroundLocationEnabled: false,
      isAndroidMotionActivityEnabled: false,
    }],
    ["expo-localization", { supportedLocales, supportsRTL }],
    ["expo-local-authentication", { faceIDPermission: "Allow Plan Nearby to unlock saved work with Face ID." }],
    ["expo-sqlite", { useSQLCipher: true }],
    "./src/repository/with-ios-offline-directory.cjs",
    "./plugins/with-disable-script-sandboxing.cjs",
    ...(!skipLiveActivities ? ["./plugins/with-live-activities/index.cjs" as const] : []),
    ...(freeLocalSigning ? ["./plugins/with-free-local-signing.cjs" as const] : []),
  ];

  return {
    name: "Plan Nearby",
    slug: "plannearby",
    scheme: "plannearby",
    icon: "./assets/icons/icon.png",
    primaryColor: "#0F5E45",
    ios: {
      bundleIdentifier: identifier,
      icon: {
        light: "./assets/icons/icon.png",
        dark: "./assets/icons/ios-dark.png",
        tinted: "./assets/icons/ios-tinted.png",
      },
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
      package: "app.plannearby.mobile",
      allowBackup: false,
      icon: "./assets/icons/icon.png",
      adaptiveIcon: {
        foregroundImage: "./assets/icons/android-foreground.png",
        backgroundImage: "./assets/icons/android-background.png",
        backgroundColor: "#0F5E45",
        monochromeImage: "./assets/icons/android-monochrome.png",
      },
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
    locales: Object.fromEntries(supportedLocales.map((locale) => {
      const { whenInUse, precise } = locationPrompts(locale);
      // iOS looks up the reason for exact location by its own key, not by the dictionary that holds it.
      return [locale, { ios: { NSLocationWhenInUseUsageDescription: whenInUse, ExpoLocationFullAccuracy: precise } }];
    })),
    web: { bundler: "metro", output: "single", favicon: "./assets/icons/favicon.png" },
    extra: {
      apiBaseUrl,
      cartoBasemapsKey,
      ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}),
    },
    plugins,
    experiments: { typedRoutes: true },
  };
}
