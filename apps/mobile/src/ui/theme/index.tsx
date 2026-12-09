import { native } from "@plannearby/design-tokens";
import { createContext, useContext, type ReactNode } from "react";
import { Platform, useColorScheme, type ViewStyle } from "react-native";

type Scheme = keyof typeof native.colors;
export type BeaconAppearance = "system" | Scheme;

export type BeaconElevation = {
  card: ViewStyle;
  pill: ViewStyle;
  capsule: ViewStyle;
  sheet: ViewStyle;
  primaryGlow: ViewStyle;
  liveGlow: ViewStyle;
};

export type BeaconLighting = {
  canvas: ViewStyle;
  card: ViewStyle;
  capsule: ViewStyle;
  capsuleField: ViewStyle;
  primaryButton: ViewStyle;
  primaryButtonPressed: ViewStyle;
  liveButton: ViewStyle;
  liveButtonPressed: ViewStyle;
  attentionCard: ViewStyle;
};

export type BeaconTheme = {
  scheme: Scheme;
  field: boolean;
  color: (typeof native.colors)[Scheme];
  type: typeof native.typography;
  space: typeof native.spacing;
  radius: typeof native.radii;
  motion: typeof native.motion;
  shadow: BeaconElevation;
  lighting: BeaconLighting;
};

function elevation(scheme: Scheme): BeaconElevation {
  const dark = scheme === "dark";
  if (Platform.OS === "web") {
    return {
      card: {
        boxShadow: dark
          ? "0 4px 16px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.06)"
          : "0 4px 18px rgba(9, 29, 23, 0.055), 0 1px 2px rgba(9, 29, 23, 0.035)",
      } as ViewStyle,
      pill: {
        boxShadow: dark
          ? "0 3px 12px rgba(0, 0, 0, 0.44)"
          : "0 2px 10px rgba(9, 29, 23, 0.06), 0 1px 2px rgba(9, 29, 23, 0.03)",
      } as ViewStyle,
      capsule: {
        boxShadow: dark
          ? "0 14px 36px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(216, 250, 58, 0.14)"
          : "0 14px 32px rgba(9, 29, 23, 0.22), 0 3px 8px rgba(9, 29, 23, 0.10)",
      } as ViewStyle,
      sheet: {
        boxShadow: dark
          ? "0 -14px 36px rgba(0, 0, 0, 0.68)"
          : "0 -10px 30px rgba(9, 29, 23, 0.14)",
      } as ViewStyle,
      primaryGlow: {
        boxShadow: dark
          ? "0 8px 22px rgba(94, 228, 182, 0.26)"
          : "0 6px 18px rgba(15, 94, 69, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.18)",
      } as ViewStyle,
      liveGlow: {
        boxShadow: dark
          ? "0 8px 24px rgba(216, 250, 58, 0.30)"
          : "0 8px 20px rgba(158, 198, 18, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.45)",
      } as ViewStyle,
    };
  }
  return {
    card: { shadowColor: "#091D17", shadowOpacity: dark ? 0.36 : 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 3 }, elevation: dark ? 1 : 2 },
    pill: { shadowColor: "#091D17", shadowOpacity: dark ? 0.36 : 0.06, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: dark ? 1 : 2 },
    capsule: { shadowColor: "#091D17", shadowOpacity: dark ? 0.52 : 0.22, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 7 },
    sheet: { shadowColor: "#091D17", shadowOpacity: dark ? 0.55 : 0.16, shadowRadius: 20, shadowOffset: { width: 0, height: -6 }, elevation: 12 },
    primaryGlow: { shadowColor: dark ? "#5EE4B6" : "#0F5E45", shadowOpacity: 0.28, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
    liveGlow: { shadowColor: "#BFE41D", shadowOpacity: 0.34, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  };
}

function lighting(scheme: Scheme): BeaconLighting {
  const dark = scheme === "dark";
  return {
    canvas: {
      backgroundImage: dark
        ? "radial-gradient(ellipse 88% 36% at 50% 0%, rgba(216, 250, 58, 0.13), transparent 68%), linear-gradient(180deg, #091713 0%, #060E0B 100%)"
        : "radial-gradient(ellipse 92% 34% at 50% 0%, rgba(18, 128, 92, 0.11), transparent 72%), #F3F8F5",
    } as ViewStyle,
    card: {
      backgroundImage: dark
        ? "radial-gradient(ellipse 80% 54% at 50% 0%, rgba(94, 228, 182, 0.09), transparent 72%), linear-gradient(180deg, #13251F 0%, #0D1A16 100%)"
        : "linear-gradient(180deg, #FFFFFF 0%, #F9FCFA 100%)",
    } as ViewStyle,
    capsule: {
      backgroundImage: dark
        ? "radial-gradient(ellipse 82% 58% at 50% 0%, rgba(216, 250, 58, 0.18), transparent 68%), linear-gradient(180deg, #102A21 0%, #06120E 100%)"
        : "radial-gradient(ellipse 82% 58% at 50% 0%, rgba(216, 250, 58, 0.16), transparent 68%), linear-gradient(180deg, #102D24 0%, #081914 100%)",
    } as ViewStyle,
    capsuleField: {
      backgroundImage: "linear-gradient(180deg, #E2FF5E 0%, #C6EC22 100%)",
    } as ViewStyle,
    primaryButton: {
      backgroundImage: dark
        ? "linear-gradient(180deg, #74F2C6 0%, #44CE9D 100%)"
        : "linear-gradient(180deg, #187C5C 0%, #0D543D 100%)",
    } as ViewStyle,
    primaryButtonPressed: {
      backgroundImage: dark
        ? "linear-gradient(180deg, #8CF6D0 0%, #5EE4B6 100%)"
        : "linear-gradient(180deg, #13684C 0%, #09422F 100%)",
    } as ViewStyle,
    liveButton: {
      backgroundImage: "linear-gradient(180deg, #E4FF64 0%, #C5EC22 100%)",
    } as ViewStyle,
    liveButtonPressed: {
      backgroundImage: "linear-gradient(180deg, #D5F542 0%, #B4DA14 100%)",
    } as ViewStyle,
    attentionCard: {
      backgroundImage: dark
        ? "radial-gradient(ellipse 80% 55% at 50% 0%, rgba(253, 224, 139, 0.14), transparent 72%), linear-gradient(180deg, #3E290A 0%, #2C1D07 100%)"
        : "radial-gradient(ellipse 85% 58% at 50% 0%, rgba(246, 188, 85, 0.20), transparent 72%), linear-gradient(180deg, #FFF7DE 0%, #FEF0C7 100%)",
    } as ViewStyle,
  };
}

function theme(scheme: Scheme, field: boolean): BeaconTheme {
  return {
    scheme,
    field,
    color: native.colors[scheme],
    type: native.typography,
    space: native.spacing,
    radius: native.radii,
    motion: native.motion,
    shadow: elevation(scheme),
    lighting: lighting(scheme),
  };
}

const standardThemes = { light: theme("light", false), dark: theme("dark", false) };
const fieldThemes = { light: theme("light", true), dark: theme("dark", true) };
const ThemeContext = createContext<BeaconTheme | undefined>(undefined);

export type BeaconThemeProviderProps = {
  scheme?: BeaconAppearance;
  field?: boolean;
  children: ReactNode;
};

export function BeaconThemeProvider({ scheme, field, children }: BeaconThemeProviderProps) {
  const parent = useContext(ThemeContext);
  const system = useColorScheme();
  // Nested providers (e.g. Field-mode routes) inherit the user's chosen scheme unless overridden.
  const effectiveScheme = scheme ?? parent?.scheme ?? "system";
  const effectiveField = field ?? parent?.field ?? false;
  const selected: Scheme = effectiveScheme === "system" ? (system === "dark" ? "dark" : "light") : effectiveScheme;
  return <ThemeContext.Provider value={(effectiveField ? fieldThemes : standardThemes)[selected]}>{children}</ThemeContext.Provider>;
}

export function useBeaconTheme(): BeaconTheme {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("Beacon controls require a BeaconThemeProvider");
  return value;
}
