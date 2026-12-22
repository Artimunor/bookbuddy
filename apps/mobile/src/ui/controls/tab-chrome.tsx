import { View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBeaconTheme } from "../theme";
import { BeaconIcon, type BeaconIconName } from "./icons";
import { Copy, controlMetrics } from "./shared";

const tabIcons = {
  now: "beacon",
  bookings: "calendar",
  jobs: "briefcase",
  crew: "users",
  shifts: "clock",
  messages: "mail",
  people: "users",
} as const satisfies Record<string, BeaconIconName>;

type TabKind = keyof typeof tabIcons;

export function BeaconTabIcon({ kind, focused }: { kind: TabKind; focused: boolean }) {
  const { color, scheme, radius } = useBeaconTheme();
  const tint = focused ? color.brandInk : color.muted;
  return (
    <View
      aria-hidden
      style={{
        paddingHorizontal: 16,
        paddingVertical: 5,
        borderRadius: radius.pill,
        backgroundColor: focused ? color.brandSoft : "transparent",
        borderWidth: 1,
        borderColor: focused
          ? scheme === "dark"
            ? "rgba(94, 228, 182, 0.32)"
            : "rgba(15, 94, 69, 0.2)"
          : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <BeaconIcon name={tabIcons[kind]} color={tint} size={21} strokeWidth={focused ? 2.3 : 1.8} />
    </View>
  );
}

export function BeaconTabLabel({ label, focused }: { label: string; focused: boolean }) {
  const { color } = useBeaconTheme();
  return (
    <Copy
      variant="caption"
      style={{
        textAlign: "center",
        color: focused ? color.brandInk : color.muted,
        fontWeight: focused ? "700" : "500",
        marginBottom: 4,
      }}
    >
      {label}
    </Copy>
  );
}

/** badge.label is the spoken form of the count, since the badge itself is only a number. */
export function beaconTab(kind: TabKind, label: string, badge?: { count: number; label: string }) {
  return {
    title: label,
    tabBarAccessibilityLabel: badge ? `${label}, ${badge.label}` : label,
    tabBarBadge: badge && badge.count > 0 ? (badge.count > 9 ? "9+" : badge.count) : undefined,
    tabBarIcon: ({ focused }: { focused: boolean }) => <BeaconTabIcon kind={kind} focused={focused} />,
    tabBarLabel: ({ focused }: { focused: boolean }) => <BeaconTabLabel label={label} focused={focused} />,
  };
}

export function useBeaconTabOptions() {
  const { bottom } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const { color, field, space, type } = useBeaconTheme();
  const height = Math.max(controlMetrics(field).rowMinHeight + 8, 30 + space.grid[3] + Math.ceil(type.caption.lineHeight * fontScale * (fontScale >= 1.5 ? 2 : 1)) + 8);
  return {
    headerShown: false,
    tabBarLabelPosition: "below-icon" as const,
    tabBarStyle: {
      backgroundColor: color.surface,
      borderTopColor: color.separator,
      borderTopWidth: 1,
      height: height + bottom,
      paddingTop: 6,
    },
    tabBarBadgeStyle: { backgroundColor: color.live, color: color.onLive, fontWeight: "800" as const },
  };
}
