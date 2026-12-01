import type { ReactNode } from "react";
import { I18nManager, Platform, StyleSheet, View } from "react-native";
import { useBeaconTheme } from "../theme";
import { BeaconIcon, GlyphIcon, resolveIconName, type BeaconIconName } from "./icons";
import { Copy, Target, controlMetrics, useInCard } from "./shared";

type RowContent = {
  label: string;
  description?: string;
  glyph?: string;
  accessibilityLabel?: string;
};

export type ListRowProps = RowContent & {
  trailing?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  selected?: boolean;
  /** Internal prop set automatically by Card on the trailing row. */
  _isLast?: boolean;
};

export function ListRow({ label, description, glyph, accessibilityLabel, trailing, onPress, disabled, selected, _isLast }: ListRowProps) {
  const { color } = useBeaconTheme();
  const inCard = useInCard();
  const style = useRowStyle(inCard, !!_isLast);
  const details = <Details label={label} description={description} glyph={glyph} />;
  if (!onPress) return <View style={style}>{details}{trailing}</View>;
  return (
    <Target
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected }}
      {...(Platform.OS === "web" ? { "aria-pressed": selected } : undefined)}
      style={({ pressed }) => [
        style,
        { backgroundColor: pressed ? color.subtle : selected ? color.brandSoft : inCard ? "transparent" : color.surface },
      ]}
    >
      {details}
      {trailing ?? <BeaconIcon name={I18nManager.isRTL ? "chevronLeft" : "chevronRight"} color={color.muted} size={18} />}
    </Target>
  );
}
ListRow.displayName = "ListRow";

export type SettingsRowProps = Omit<ListRowProps, "trailing"> & { value?: string };

export function SettingsRow({ value, ...props }: SettingsRowProps) {
  const { color } = useBeaconTheme();
  return <ListRow {...props} trailing={value ? <Copy variant="supporting" style={{ color: color.muted, maxWidth: "40%" }}>{value}</Copy> : undefined} />;
}
SettingsRow.displayName = "SettingsRow";

export type SwitchRowProps = RowContent & {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  _isLast?: boolean;
};

export function SwitchRow({ label, description, glyph, accessibilityLabel, value, onValueChange, disabled, _isLast }: SwitchRowProps) {
  const { color, field, radius } = useBeaconTheme();
  const inCard = useInCard();
  const style = useRowStyle(inCard, !!_isLast);
  return (
    <Target
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={description}
      accessibilityState={{ checked: value, disabled }}
      aria-checked={value}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [style, { backgroundColor: pressed ? color.subtle : inCard ? "transparent" : color.surface }]}
    >
      <Details label={label} description={description} glyph={glyph} />
      <View aria-hidden pointerEvents="none" style={[
        styles.track, {
          borderRadius: radius.pill,
          borderColor: value ? color.brand : color.outline,
          borderWidth: controlMetrics(field).controlBorderWidth,
          backgroundColor: value ? color.brand : color.subtle,
          justifyContent: value ? "flex-end" : "flex-start",
        },
      ]}>
        <View style={[styles.thumb, { borderRadius: radius.pill, backgroundColor: value ? color.onBrand : color.outline }]} />
      </View>
    </Target>
  );
}
SwitchRow.displayName = "SwitchRow";

function iconPalette(name: BeaconIconName | null, color: ReturnType<typeof useBeaconTheme>["color"]) {
  switch (name) {
    case "pin":
    case "van":
    case "check":
    case "shield":
      return { fill: color.successSoft, ink: color.successInk };
    case "swap":
    case "hand":
    case "alert":
    case "clock":
      return { fill: color.attentionSoft, ink: color.attentionInk };
    case "close":
    case "flag":
      return { fill: color.criticalSoft, ink: color.criticalInk };
    case "users":
    case "photo":
    case "star":
    case "starFilled":
    case "audio":
      return { fill: color.personC, ink: color.brandInk };
    case "help":
    case "info":
    case "edit":
      return { fill: color.infoSoft, ink: color.infoInk };
    default:
      return { fill: color.brandSoft, ink: color.brandInk };
  }
}

function Details({ label, description, glyph }: RowContent) {
  const { color, radius } = useBeaconTheme();
  const palette = glyph ? iconPalette(resolveIconName(glyph), color) : null;
  return (
    <>
      {!!glyph && palette && (
        <View aria-hidden style={[styles.iconTile, { backgroundColor: palette.fill, borderRadius: radius.smallTile }]}>
          <GlyphIcon glyph={glyph} color={palette.ink} size={18} />
        </View>
      )}
      <View style={[styles.details, { gap: 2 }]}>
        <Copy variant="label">{label}</Copy>
        {!!description && <Copy variant="supporting" style={{ color: color.muted }}>{description}</Copy>}
      </View>
    </>
  );
}

function useRowStyle(inCard: boolean, isLast: boolean) {
  const { color, field, space } = useBeaconTheme();
  const metrics = controlMetrics(field);
  return [styles.row, {
    minHeight: metrics.rowMinHeight,
    gap: space.grid[3],
    paddingVertical: inCard ? space.grid[2] : space.grid[2],
    paddingHorizontal: inCard ? 0 : space.grid[4],
    borderBottomWidth: isLast ? 0 : 1,
    borderBottomColor: color.separator,
    backgroundColor: inCard ? "transparent" : color.surface,
  }];
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  iconTile: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  details: { flex: 1, minWidth: 0 },
  track: { width: 48, height: 28, padding: 3, flexDirection: "row", alignItems: "center" },
  thumb: { width: 20, height: 20 },
});
