import { native } from "@plannearby/design-tokens";
import { createContext, useContext, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useBeaconTheme } from "../theme";
import { Button, type ControlAction } from "./actions";
import { usePullRefresh } from "./pull-refresh";
import { Copy, Target, controlMetrics } from "./shared";
import { ScreenSkeleton } from "./skeleton";

/** Shown in the flow of every screen and sheet, so it never covers a dock, the keyboard or content. */
export const ScreenNoticeContext = createContext<ReactNode>(null);

export type ScreenHeaderProps = {
  title: string;
  subtitle?: string;
  navigation?: ControlAction & { kind: "back" | "close" };
  identity?: ReactNode;
  bell?: ReactNode;
  trailing?: ReactNode;
};

export function ScreenHeader({ title, subtitle, navigation, identity, bell, trailing }: ScreenHeaderProps) {
  const { color, field, space } = useBeaconTheme();
  const back = navigation?.kind === "back";
  const gap = controlMetrics(field).controlGap;
  const heading = (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <Copy accessibilityRole="header" variant={navigation ? "sectionTitle" : "pageTitle"}>{title}</Copy>
      {!!subtitle && <Copy variant="supporting" style={{ color: color.muted }}>{subtitle}</Copy>}
    </View>
  );
  return (
    <View style={{ paddingHorizontal: space.contentInset, paddingTop: space.grid[3], paddingBottom: space.grid[2], gap: space.grid[3] }}>
      {back ? (
        <View style={[styles.header, { gap: space.grid[2] }]}>
          <View style={{ marginStart: -space.grid[2] }}><Button {...navigation} variant="navigation" arrow="back" iconOnly /></View>
          {heading}
          {(trailing ?? bell) && <View style={styles.bell}>{trailing ?? bell}</View>}
        </View>
      ) : (
        <>
          {(navigation || identity || bell) && (
            <View style={[styles.header, { gap }]}>
              <View style={[styles.leading, { gap }]}>
                {navigation && <View style={styles.navigation}><Button {...navigation} variant="quiet" /></View>}
                {identity}
              </View>
              {bell && <View style={styles.bell}>{bell}</View>}
            </View>
          )}
          <View style={[styles.header, { gap }]}>
            {heading}
            {trailing && <View style={styles.bell}>{trailing}</View>}
          </View>
        </>
      )}
    </View>
  );
}

export type ScreenProps = ScreenHeaderProps & {
  children: ReactNode;
  dock?: ReactNode;
  /** Turn this off for a child that owns scrolling (e.g. a FlatList). */
  scroll?: boolean;
  /**
   * First load with nothing to show: a still skeleton follows the children. Callers pass this only
   * while they hold no data, so a refresh never replaces content with placeholders. A `scroll={false}`
   * child owns its scroller and renders `ScreenSkeleton` inside it.
   */
  loading?: boolean;
  /**
   * Pull-to-refresh on the built-in scroller; the screen owns the spinner and ignores a pull while one
   * runs. It must repeat only reads the screen already has enabled. A `scroll={false}` child owns its
   * scroller and attaches `usePullRefresh` itself.
   */
  onRefresh?: () => Promise<unknown>;
};

export function Screen({ children, dock, scroll = true, loading = false, onRefresh, ...header }: ScreenProps) {
  const { color, field, space, lighting } = useBeaconTheme();
  const { height, fontScale } = useWindowDimensions();
  const body = {
    paddingHorizontal: space.contentInset,
    paddingTop: space.grid[2],
    paddingBottom: dock ? space.grid[8] : space.grid[6],
    gap: controlMetrics(field).controlGap,
  };
  const notice = useContext(ScreenNoticeContext);
  const insets = useSafeAreaInsets();
  const refreshControl = usePullRefresh(scroll ? onRefresh : undefined);
  const skeleton = scroll && loading && <ScreenSkeleton />;
  const scrollDock = scroll && (height < 520 || fontScale >= 1.5);
  const footer = (
    <SafeAreaView edges={["bottom"]} style={{ backgroundColor: dock ? color.surface : "transparent" }}>
      {dock}
    </SafeAreaView>
  );
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.fill, { backgroundColor: color.canvas }, lighting.canvas]}>
      {notice}
      {/* The space for the home indicator goes behind the keyboard, which covers the indicator anyway. */}
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={-insets.bottom} style={styles.fill}>
        {scroll ? (
          <ScrollView style={styles.fill} keyboardShouldPersistTaps="handled" refreshControl={refreshControl}>
            <ScreenHeader {...header} />
            <View style={body}>{children}{skeleton}</View>
            {scrollDock && footer}
          </ScrollView>
        ) : (
          <>
            <ScreenHeader {...header} />
            <View style={styles.fill}>{children}</View>
          </>
        )}
        {!scrollDock && footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export type IdentityChipProps = {
  initials: string;
  name: string;
  context: string;
  status?: string;
  person?: "personA" | "personB" | "personC" | "personD";
  accessibilityLabel?: string;
  onPress: () => void;
};

export function IdentityChip({ initials, name, context, status, person = "personA", accessibilityLabel, onPress }: IdentityChipProps) {
  const { color, field, radius, space, shadow } = useBeaconTheme();
  const metrics = controlMetrics(field);
  const avatarSize = 36;
  return (
    <Target
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [name, context, status].filter(Boolean).join(", ")}
      onPress={onPress}
      style={({ pressed }) => [
        styles.identity,
        shadow.pill,
        {
          minHeight: field ? metrics.rowMinHeight : 50,
          paddingStart: 7,
          paddingEnd: space.grid[4],
          paddingVertical: 6,
          gap: space.grid[2] + 2,
          borderRadius: radius.pill,
          borderColor: field ? color.outline : color.separator,
          borderWidth: metrics.controlBorderWidth,
          backgroundColor: pressed ? color.subtle : color.surface,
        },
      ]}
    >
      <View style={[styles.avatar, { width: avatarSize, height: avatarSize, borderRadius: radius.pill, backgroundColor: color[person], borderWidth: 1.5, borderColor: color.brandSoft }]}>
        <Copy accessible={false} variant="caption" style={{ fontWeight: "800", color: color.ink }}>{initials}</Copy>
      </View>
      <View style={styles.leading}>
        <Copy variant="supporting" numberOfLines={1} ellipsizeMode="tail" style={{ fontWeight: "700", color: color.ink }}>{name}</Copy>
        <Copy variant="caption" numberOfLines={1} ellipsizeMode="tail" style={{ color: color.brandInk, fontWeight: "600" }}>{context}</Copy>
        {!!status && <Copy variant="caption" numberOfLines={1} ellipsizeMode="tail" style={{ color: color.attentionInk }}>{status}</Copy>}
      </View>
    </Target>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  bell: { flexShrink: 0, maxWidth: "40%" },
  leading: { flexShrink: 1, minWidth: 0 },
  navigation: { alignSelf: "flex-start", maxWidth: "100%" },
  identity: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", maxWidth: "100%" },
  avatar: { alignItems: "center", justifyContent: "center" },
});
