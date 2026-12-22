import { useEffect } from "react";
import { AccessibilityInfo, Platform, View } from "react-native";
import { useT } from "../../i18n";
import { useBeaconTheme } from "../theme";
import { controlMetrics } from "./shared";

/**
 * Placeholder for a first load with nothing to show yet. It is deliberately still: a shimmer would
 * need a reduced-motion branch for no gain on a read that normally lasts a moment. Screen readers get
 * one "loading" status instead of the blocks.
 */
export function ScreenSkeleton() {
  const t = useT();
  const { color, field, radius, space } = useBeaconTheme();
  const label = t("mobile.screen.loading");
  // Android announces through the live region; iOS only reads a status when it is focused.
  useEffect(() => { if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(label); }, [label]);
  const block = { backgroundColor: color.subtle, borderRadius: radius.smallTile } as const;
  return (
    <View role="status" accessible accessibilityLabel={label} accessibilityLiveRegion="polite" style={{ gap: controlMetrics(field).controlGap }}>
      {[0, 1, 2].map((row) => (
        <View
          key={row}
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ gap: space.grid[2], padding: space.cardPadding, borderRadius: radius.card, borderWidth: 1, borderColor: color.separator, backgroundColor: color.surface }}
        >
          <View style={[block, { height: 18, width: "55%" }]} />
          <View style={[block, { height: 14, width: "85%" }]} />
          <View style={[block, { height: 14, width: "40%" }]} />
        </View>
      ))}
    </View>
  );
}
