import { View } from "react-native";
import { BeaconIcon } from "../../ui/controls/icons";
import { Copy, Target, controlMetrics, minTarget } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";

export function ChoiceRadio({ label, description, marker, accessibilityLabel, selected, disabled, pill, onPress }: {
  label: string;
  description?: string;
  marker?: string;
  accessibilityLabel?: string;
  selected: boolean;
  disabled?: boolean;
  pill?: boolean;
  onPress: () => void;
}) {
  const { color, field, radius, space, lighting, shadow } = useBeaconTheme();
  const metrics = controlMetrics(field);
  const fill = pill && selected;
  return <Target
    accessibilityRole="radio" accessibilityLabel={accessibilityLabel ?? [label, description].filter(Boolean).join(", ")}
    accessibilityState={{ checked: selected, disabled }} aria-checked={selected} disabled={disabled}
    onPress={() => { if (!selected) onPress(); }}
    style={({ pressed }) => [
      {
        minHeight: pill ? minTarget(field) : metrics.rowMinHeight, maxWidth: "100%",
        flexDirection: "row", alignItems: "center", gap: pill ? space.grid[2] : space.grid[3],
        paddingHorizontal: pill ? space.grid[4] : space.grid[4], paddingVertical: pill ? space.grid[1] : space.grid[2],
        borderRadius: pill ? radius.pill : radius.card, borderWidth: metrics.controlBorderWidth,
        borderColor: selected ? color.brand : color.outline,
        backgroundColor: fill ? color.brand : selected ? color.brandSoft : pressed ? color.subtle : color.surface,
      },
      fill && shadow.primaryGlow,
      fill && lighting.primaryButton,
    ]}>
    {fill && <BeaconIcon name="check" size={14} color={color.onBrand} strokeWidth={2.5} />}
    <View style={pill ? { flexShrink: 1, minWidth: 0 } : { flex: 1, minWidth: 0 }}>
      <Copy variant={pill ? "supporting" : "label"} style={{ color: fill ? color.onBrand : color.ink, textAlign: pill ? "center" : "auto", fontWeight: "700" }}>
        {label}
      </Copy>
      {!!description && <Copy variant="supporting" style={{ color: color.muted }}>{description}</Copy>}
      {!!marker && <Copy variant="caption" style={{ color: color.muted }}>{marker}</Copy>}
    </View>
    {!pill && <View aria-hidden style={{
      borderWidth: 2, borderColor: selected ? color.brand : color.outline, borderRadius: radius.pill,
      width: 22, height: 22, justifyContent: "center", alignItems: "center",
      backgroundColor: selected ? color.brand : color.surface,
    }}>{selected && <BeaconIcon name="check" size={13} color={color.onBrand} strokeWidth={2.5} />}</View>}
  </Target>;
}
