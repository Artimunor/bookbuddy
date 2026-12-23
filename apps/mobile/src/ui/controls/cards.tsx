import { Children, Fragment, cloneElement, isValidElement, useState, type ReactElement, type ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { useBeaconTheme } from "../theme";
import { Button, type ControlAction } from "./actions";
import { BeaconIcon, GlyphIcon, type BeaconIconName } from "./icons";
import { Copy, InCardContext, Target, controlMetrics, toneColors, useInCard, type Tone } from "./shared";

export type CardProps = { children: ReactNode; dense?: boolean } & (
  | { onPress?: undefined; accessibilityLabel?: never }
  | { onPress: () => void; accessibilityLabel: string }
);

function markLastRow(children: ReactNode): ReactNode {
  const flat: ReactNode[] = [];
  function collect(node: ReactNode) {
    Children.forEach(node, (child) => {
      if (child === null || child === undefined || typeof child === "boolean") return;
      if (isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment) {
        collect(child.props.children);
      } else {
        flat.push(child);
      }
    });
  }
  collect(children);
  const lastIndex = flat.length - 1;
  if (lastIndex < 0) return children;
  const last = flat[lastIndex];
  if (isValidElement<{ _isLast?: boolean }>(last) && typeof last.type === "function") {
    const name = (last.type as { displayName?: string; name?: string }).displayName ?? last.type.name;
    if (name === "ListRow" || name === "SettingsRow" || name === "SwitchRow") {
      flat[lastIndex] = cloneElement(last as ReactElement<{ _isLast?: boolean }>, { _isLast: true });
      return flat;
    }
  }
  return children;
}

export function Card({ children, onPress, accessibilityLabel, dense = false }: CardProps) {
  const { color, field, radius, space, shadow, lighting, scheme } = useBeaconTheme();
  const inCard = useInCard();
  const metrics = controlMetrics(field);
  const style = inCard ? [
    {
      backgroundColor: "transparent",
      borderRadius: radius.input,
      padding: 0,
      gap: dense ? space.grid[field ? 3 : 2] : metrics.controlGap,
    },
  ] : [
    shadow.card,
    lighting.card,
    {
      backgroundColor: color.surface,
      borderColor: field && onPress ? color.outline : scheme === "dark" ? "rgba(255, 255, 255, 0.10)" : color.separator,
      borderWidth: field && onPress ? metrics.controlBorderWidth : 1,
      borderRadius: radius.card,
      padding: dense ? space.grid[4] : space.cardPadding,
      gap: dense ? space.grid[field ? 3 : 2] : metrics.controlGap,
    },
  ];
  const content = <InCardContext.Provider value={true}>{markLastRow(children)}</InCardContext.Provider>;
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Target
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [...style, pressed && { backgroundColor: color.subtle }]}
    >
      {content}
    </Target>
  );
}

export type BadgeProps = { label: string; tone?: Tone | "night"; glyph?: string };

const toneIcons: Record<Tone | "night", BeaconIconName> = {
  neutral: "beacon",
  info: "info",
  success: "check",
  attention: "alert",
  critical: "close",
  night: "beacon",
};

export function Badge({ label, tone = "neutral", glyph }: BadgeProps) {
  const { color, radius, space, scheme } = useBeaconTheme();
  const isNight = tone === "night";
  const { fill, ink } = isNight ? { fill: color.night, ink: color.onNight } : toneColors(color, tone);
  const iconColor = isNight ? color.live : ink;
  const ringColor = isNight
    ? "rgba(216, 250, 58, 0.42)"
    : tone === "success" ? (scheme === "dark" ? "rgba(157, 245, 200, 0.36)" : "rgba(14, 81, 50, 0.24)")
    : tone === "info" ? (scheme === "dark" ? "rgba(160, 229, 248, 0.36)" : "rgba(11, 77, 97, 0.24)")
    : tone === "attention" ? (scheme === "dark" ? "rgba(253, 224, 139, 0.36)" : "rgba(118, 60, 8, 0.26)")
    : tone === "critical" ? (scheme === "dark" ? "rgba(255, 185, 176, 0.38)" : "rgba(141, 28, 23, 0.26)")
    : (scheme === "dark" ? "rgba(255, 255, 255, 0.16)" : color.separator);
  return (
    <View accessible accessibilityLabel={label} style={[styles.badge, {
      backgroundColor: fill, borderColor: ringColor, borderWidth: 1, borderRadius: radius.pill, gap: space.grid[1],
      paddingHorizontal: 10, paddingVertical: 4,
    }]}>
      {glyph ? (
        <GlyphIcon glyph={glyph} color={iconColor} size={13} />
      ) : (
        <BeaconIcon name={toneIcons[tone]} color={iconColor} size={13} strokeWidth={2.2} />
      )}
      <Copy variant="caption" style={{ color: ink, flexShrink: 1 }}>{label}</Copy>
    </View>
  );
}

export type BookingCardProps = {
  title: string;
  place: string;
  stage: string;
  next?: string;
  tone?: Tone;
  /** Noninteractive mini job line, if there is a confirmed journey to display. */
  progress?: ReactNode;
  accessibilityLabel: string;
  onPress: () => void;
};

export function BookingCard({ title, place, stage, next, tone = "info", progress, onPress, accessibilityLabel }: BookingCardProps) {
  const { color, space, radius } = useBeaconTheme();
  return (
    <Card onPress={onPress} accessibilityLabel={accessibilityLabel}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.grid[2] }}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Copy variant="sectionTitle">{title}</Copy>
          <Copy variant="supporting" style={{ color: color.muted }}>{place}</Copy>
        </View>
        <Badge label={stage} tone={tone} />
      </View>
      {progress && <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{progress}</View>}
      {!!next && (
        <View style={{ alignSelf: "flex-start", backgroundColor: color.brandSoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
          <Copy variant="caption" style={{ color: color.brandInk, fontWeight: "700" }}>{next}</Copy>
        </View>
      )}
    </Card>
  );
}

export type NeedsYouCardProps = {
  label: string;
  title: string;
  description?: string;
  action: ControlAction;
};

export function NeedsYouCard({ label, title, description, action }: NeedsYouCardProps) {
  const { color, radius, space, field, shadow, lighting } = useBeaconTheme();
  return (
    <View style={[
      shadow.card,
      lighting.attentionCard,
      {
        backgroundColor: color.attentionSoft,
        borderColor: color.attentionInk,
        borderWidth: field ? 2 : 1,
        borderRadius: radius.card,
        padding: space.cardPadding,
        gap: controlMetrics(field).controlGap,
      },
    ]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.grid[2] }}>
        <BeaconIcon name="alert" color={color.attentionInk} size={18} />
        <Copy variant="label" style={{ color: color.attentionInk }}>{label}</Copy>
      </View>
      <Copy variant="sectionTitle" style={{ color: color.attentionInk }}>{title}</Copy>
      {!!description && <Copy style={{ color: color.attentionInk }}>{description}</Copy>}
      <Button {...action} />
    </View>
  );
}

type TwinOriginal = { text: string; direction?: "ltr" | "rtl" };

// Only a translation has anything to disclose: pending, unavailable and untranslated cards already show the original as their main text.
export type TwinDisclosure = { showLabel: string; hideLabel: string; initiallyOpen?: boolean };

export type TwinContent =
  | { state: "original"; original: TwinOriginal & { label: string } }
  | { state: "translated"; translation: { text: string; label: string; direction?: "ltr" | "rtl" }; original: TwinOriginal & { label: string }; disclosure?: TwinDisclosure }
  | { state: "pending" | "unavailable"; original: TwinOriginal & { label: string }; status: string };

export type TwinCardProps = TwinContent & { title?: string };

export type DisclosureProps = { label: string; expanded: boolean; onPress: () => void };

export function Disclosure({ label, expanded, onPress }: DisclosureProps) {
  const { color, radius, space } = useBeaconTheme();
  return (
    <Target
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded }}
      {...(Platform.OS === "web" ? { "aria-expanded": expanded } : undefined)}
      onPress={onPress}
      style={({ pressed }) => ({
        alignSelf: "flex-start",
        justifyContent: "center",
        paddingHorizontal: space.grid[3],
        borderRadius: radius.pill,
        backgroundColor: pressed ? color.brandSoft : "transparent",
      })}
    >
      <Copy variant="supporting" style={{ color: color.brandInk, fontWeight: "700" }}>{label}</Copy>
    </Target>
  );
}

export function TwinCard(props: TwinCardProps) {
  const { color, radius, field, space, shadow } = useBeaconTheme();
  const { original, title } = props;
  const translated = props.state === "translated";
  const disclosure = props.state === "translated" ? props.disclosure : undefined;
  const [open, setOpen] = useState(!!disclosure?.initiallyOpen);
  const status = props.state === "pending" || props.state === "unavailable" ? props.status : undefined;
  const hasStrip = translated || !!status;
  const padding = { padding: space.cardPadding, gap: space.grid[2] };
  function block({ label, text, direction }: TwinOriginal & { label: string }, accent?: boolean) {
    return (
      <>
        <Copy variant="caption" style={{ color: accent ? color.brandInk : color.muted }}>{label}</Copy>
        <Copy style={direction && { writingDirection: direction, textAlign: direction === "rtl" ? "right" : "left" }}>{text}</Copy>
      </>
    );
  }
  return (
    <View style={[
      shadow.card,
      {
        backgroundColor: color.surface,
        borderColor: color.separator,
        borderWidth: 1,
        borderRadius: radius.card,
        overflow: "hidden",
      },
    ]}>
      <View style={[padding, !!title && { gap: controlMetrics(field).controlGap }]}>
        {!!title && <Copy variant="sectionTitle">{title}</Copy>}
        {block(translated ? props.translation : original, translated)}
      </View>
      {hasStrip && (
        <View style={[padding, { backgroundColor: color.subtle, borderTopWidth: 1, borderTopColor: color.separator }]}>
          {translated ? (
            <>
              {disclosure && <Disclosure label={open ? disclosure.hideLabel : disclosure.showLabel} expanded={open} onPress={() => setOpen(value => !value)} />}
              {(!disclosure || open) && block(original)}
            </>
          ) : <Copy variant="supporting" accessibilityLiveRegion="polite" style={{ color: color.muted }}>{status}</Copy>}
        </View>
      )}
    </View>
  );
}

export type BannerState = "offline" | "last-confirmed" | "saved-on-device" | "not-sent";
export type StatusBannerProps = {
  state: BannerState;
  label: string;
  detail?: string;
  action?: ControlAction;
};

const bannerTones = {
  offline: "attention",
  "last-confirmed": "info",
  "saved-on-device": "attention",
  "not-sent": "critical",
} as const;

export function StatusBanner({ state, label, detail, action }: StatusBannerProps) {
  const { color, radius, field, space } = useBeaconTheme();
  const tone = bannerTones[state];
  const { fill, ink } = toneColors(color, tone);
  return (
    <View style={{
      padding: space.grid[4], gap: controlMetrics(field).controlGap, borderRadius: radius.input, backgroundColor: fill,
    }}>
      <View accessibilityLiveRegion="polite" style={[styles.bannerText, { gap: space.grid[3] }]}>
        <View style={{ paddingTop: 2 }}>
          <BeaconIcon name={toneIcons[tone]} color={ink} size={18} />
        </View>
        <View style={styles.textColumn}>
          <Copy variant="label" style={{ color: ink }}>{label}</Copy>
          {!!detail && <Copy variant="supporting" style={{ color: ink }}>{detail}</Copy>}
        </View>
      </View>
      {action && <Button {...action} variant="neutral" />}
    </View>
  );
}

export type EmptyStateProps = {
  title: string;
  description: string;
  glyph?: string;
  action?: ControlAction;
};

export function EmptyState({ title, description, glyph, action }: EmptyStateProps) {
  const { color, radius, space } = useBeaconTheme();
  return (
    <Card>
      {!!glyph && (
        <View aria-hidden style={{ width: 44, height: 44, borderRadius: radius.smallTile, backgroundColor: color.subtle, alignItems: "center", justifyContent: "center" }}>
          <GlyphIcon glyph={glyph} color={color.ink} size={22} />
        </View>
      )}
      <View style={{ gap: space.grid[1] }}>
        <Copy variant="sectionTitle" accessibilityRole="header">{title}</Copy>
        <Copy style={{ color: color.muted }}>{description}</Copy>
      </View>
      {action && <Button {...action} variant="neutral" />}
    </Card>
  );
}

const styles = StyleSheet.create({
  badge: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", maxWidth: "100%" },
  bannerText: { flexDirection: "row", alignItems: "flex-start" },
  textColumn: { flex: 1, minWidth: 0 },
});
