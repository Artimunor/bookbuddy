import { native } from "@plannearby/design-tokens";
import type { ComponentRef, ReactNode, Ref } from "react";
import { ActivityIndicator, I18nManager, StyleSheet, View, useWindowDimensions } from "react-native";
import { useBeaconTheme } from "../theme";
import { BeaconIcon, GlyphIcon } from "./icons";
import { Copy, Target, controlMetrics, minTarget } from "./shared";

export type ControlAction = {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  disabled?: boolean;
  disabledReason?: string;
  busy?: boolean;
};

export type ButtonVariant = "primary" | "live" | "neutral" | "destructive" | "quiet" | "navigation";
export type ButtonProps = ControlAction & {
  variant?: ButtonVariant;
  glyph?: string;
  arrow?: "back" | "next";
  iconOnly?: boolean;
  badgeCount?: number;
  ref?: Ref<ComponentRef<typeof View>>;
};

export function Button({
  label, accessibilityLabel, onPress, disabled, disabledReason, busy,
  variant = "primary", glyph, arrow, iconOnly = false, badgeCount, ref,
}: ButtonProps) {
  const { color, field, radius, space, shadow, lighting } = useBeaconTheme();
  const metrics = controlMetrics(field);
  const inactive = disabled || !!disabledReason;
  const quiet = variant === "quiet";
  const navigation = variant === "navigation";
  const borderless = quiet || navigation;
  const live = variant === "live";
  const primary = variant === "primary";
  const destructive = variant === "destructive";
  const compactIcon = iconOnly && (navigation || variant === "neutral");

  const ink = inactive ? color.muted
    : live ? color.onLive
    : primary ? color.onBrand
    : destructive ? color.criticalInk
    : quiet ? color.brandInk
    : compactIcon && (badgeCount ?? 0) > 0 ? color.brandInk
    : color.ink;

  const boundary = borderless ? "transparent"
    : inactive ? color.separator
    : live ? color.onLive
    : primary ? color.brand
    : destructive ? color.criticalInk
    : field ? color.outline : color.separator;

  const hasArrow = !!arrow;
  const leading = (!!glyph || arrow === "back") && arrow !== "next";
  const targetSize = minTarget(field);
  const iconButtonSize = navigation && iconOnly ? targetSize : compactIcon ? Math.max(targetSize, field ? 56 : 46) : metrics.primaryActionMinHeight;

  const renderIcon = () => {
    if (glyph) return <GlyphIcon glyph={glyph} color={ink} size={iconOnly ? 20 : 18} />;
    if (hasArrow) {
      const name = arrow === "back" ? (I18nManager.isRTL ? "chevronRight" : "chevronLeft") : (I18nManager.isRTL ? "chevronLeft" : "chevronRight");
      return <BeaconIcon name={name} color={ink} size={iconOnly ? 22 : 18} />;
    }
    return null;
  };

  return (
    <View style={{ gap: space.grid[2] }}>
      <Target
        ref={ref}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={disabledReason}
        accessibilityState={{ disabled: !!inactive || !!busy, busy: !!busy }}
        aria-busy={busy}
        disabled={!!inactive || !!busy}
        onPress={onPress}
        style={({ pressed }) => [
          styles.button,
          !inactive && variant === "neutral" && shadow.pill,
          !inactive && primary && shadow.primaryGlow,
          !inactive && live && shadow.liveGlow,
          {
            minHeight: compactIcon ? iconButtonSize : quiet ? targetSize : metrics.primaryActionMinHeight,
            minWidth: compactIcon ? iconButtonSize : metrics.primaryActionMinHeight,
            width: compactIcon ? iconButtonSize : undefined,
            height: compactIcon ? iconButtonSize : undefined,
            borderRadius: radius.pill,
            borderWidth: borderless ? 0 : live ? native.componentMetrics.dock.liveBorderWidth : metrics.controlBorderWidth,
            borderColor: boundary,
            paddingHorizontal: compactIcon ? 0 : quiet ? space.grid[3] : space.grid[5],
            paddingVertical: compactIcon ? 0 : space.grid[2],
            gap: space.grid[2],
            backgroundColor: inactive ? (borderless ? "transparent" : color.subtle)
              : live ? (pressed ? color.livePressed : color.live)
              : primary ? (pressed ? color.brandPressed : color.brand)
              : destructive ? (pressed ? color.subtle : color.criticalSoft)
              : quiet ? (pressed ? color.brandSoft : "transparent")
              : navigation ? (pressed ? color.subtle : "transparent")
              : pressed ? color.subtle : color.surface,
            opacity: pressed ? 0.96 : 1,
          },
          !inactive && primary && (pressed ? lighting.primaryButtonPressed : lighting.primaryButton),
          !inactive && live && (pressed ? lighting.liveButtonPressed : lighting.liveButton),
        ]}
      >
        {leading && renderIcon()}
        {(!iconOnly || (!glyph && !hasArrow) || busy) && (
          <Copy
            variant={quiet ? "supporting" : "label"}
            style={{
              color: ink,
              flexShrink: 1,
              textAlign: "center",
              fontWeight: quiet ? "700" : undefined,
            }}
          >
            {label}
          </Copy>
        )}
        {!leading && (glyph || hasArrow) && renderIcon()}
        {busy && <ActivityIndicator color={ink} accessible={false} accessibilityElementsHidden importantForAccessibility="no" />}
        {iconOnly && badgeCount !== undefined && badgeCount > 0 && (
          <View
            aria-hidden
            pointerEvents="none"
            style={[
              styles.badgeDot,
              {
                backgroundColor: color.live,
                borderColor: color.onLive,
                borderRadius: radius.pill,
              },
            ]}
          >
            <Copy variant="caption" style={{ color: color.onLive, fontSize: 10, lineHeight: 12, fontWeight: "800" }}>
              {badgeCount > 9 ? "9+" : String(badgeCount)}
            </Copy>
          </View>
        )}
      </Target>
      {!!disabledReason && <Copy variant="supporting" style={{ color: color.muted }}>{disabledReason}</Copy>}
    </View>
  );
}

export type DockProps = {
  primary: ControlAction & { live?: boolean; destructive?: boolean; glyph?: string };
  secondary?: ControlAction & { glyph?: string; iconOnly?: boolean };
  context?: string;
  /** The context is an answer the person must notice, such as a refusal. */
  contextAlert?: boolean;
  /** A choice that changes what the primary action does, kept in view next to it. */
  option?: ReactNode;
};

// Use as Screen.dock or Sheet.dock so the footer stays outside the scrolling content.
export function Dock({ primary: { live, destructive, ...primary }, secondary, context, contextAlert, option }: DockProps) {
  const { color, field, space, shadow } = useBeaconTheme();
  const { fontScale } = useWindowDimensions();
  const iconAction = secondary?.iconOnly && fontScale < 1.5;
  const primaryButton = <Button {...primary} variant={live ? "live" : destructive ? "destructive" : "primary"} />;
  return (
    <View style={[
      shadow.sheet,
      {
        backgroundColor: color.surface,
        borderTopColor: color.separator,
        borderTopWidth: 1,
        paddingHorizontal: native.componentMetrics.dock.inset,
        paddingTop: space.grid[3],
        paddingBottom: space.grid[3],
        gap: space.grid[2],
      },
    ]}>
      {!!context && <Copy variant="supporting" accessibilityRole={contextAlert ? "alert" : undefined} style={{ color: color.muted, textAlign: "center" }}>{context}</Copy>}
      {option}
      {iconAction && secondary ? <View style={{ flexDirection: "row", alignItems: "center", gap: controlMetrics(field).controlGap }}>
        <View style={{ flex: 1, minWidth: 0 }}>{primaryButton}</View>
        <Button {...secondary} variant="neutral" />
      </View> : <>
        {primaryButton}
        {secondary && <Button {...secondary} variant="quiet" />}
      </>}
    </View>
  );
}

const styles = StyleSheet.create({
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", alignSelf: "stretch" },
  badgeDot: {
    position: "absolute",
    top: -3,
    end: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
