import { native } from "@plannearby/design-tokens";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useBeaconTheme } from "../theme";
import { CrewDots, type CrewDotsProps } from "./CrewDots";
import { JobLine, type JobLineProps, type JobLineStage } from "./JobLine";
import { OfferClock, type OfferClockProps } from "./OfferClock";
import { decorative, DirectedText, Glyph } from "./parts";

export type LiveCapsuleState = "crewConfirmed" | "onTheWay" | "onSite" | "working" | "coverBeingArranged" |
  "crewChanged" | "noUpdateSince" | "finished" | "quiet" | "paused" | "booked";

export type LiveCapsuleProps = {
  size?: "hero" | "card" | "pill";
  state: LiveCapsuleState;
  pulse?: boolean;
  stateLabel: string;
  source: string;
  reference?: string;
  time?: string;
  zoneLine?: string;
  estimate?: string;
  provenance: string;
  /** A single sentence with state, time and zone, and provenance. */
  accessibilityLabel: string;
  line?: JobLineStage & Pick<JobLineProps, "accessibilityLabel" | "compact" | "hideEstimateLabel" | "status">;
  /** The heading and time already state the absolute cover deadline. */
  coverClock?: Pick<Extract<OfferClockProps, { state: "running" }>, "remaining" | "fraction">;
  /** Five session stages with the same rail, semantics and motion as the visit line. */
  sessionLine?: Pick<Extract<JobLineStage, { kind: "visit" }>, "steps" | "current"> & Pick<JobLineProps, "accessibilityLabel" | "status">;
  crew?: CrewDotsProps;
  /** Glance surfaces open the live record. Omit on the live detail itself. */
  onPress?: () => void;
};

const metrics = native.componentMetrics.liveCapsule;
const marks: Record<LiveCapsuleState, string> = {
  crewConfirmed: "check", onTheWay: "van", onSite: "pin", working: "beacon", coverBeingArranged: "ellipsis",
  crewChanged: "swap", noUpdateSince: "circle", finished: "check", quiet: "circle", paused: "pause", booked: "clock",
};

export function LiveCapsule({
  size = "card", state, pulse, stateLabel, source, reference, time, zoneLine, estimate, provenance, accessibilityLabel, line, coverClock, sessionLine, crew, onPress,
}: LiveCapsuleProps) {
  const { scheme, field, color, type, space, shadow, lighting } = useBeaconTheme();
  const [focused, setFocused] = useState(false);
  const activity = state === "finished" ? "finished"
    : state === "booked" ? "upcoming"
    : state === "noUpdateSince" || state === "quiet" || state === "paused" || state === "coverBeingArranged" ? "quiet"
    : "live";
  const pill = size === "pill";
  const card = size === "card";
  const cover = line?.kind === "cover";
  // An inactive cover search is never a live signal, even in Field mode.
  const fieldPolarity = field && (!cover || activity === "live");
  const polarity = native.liveCapsule[scheme][fieldPolarity ? "field" : "standard"];
  const lineSurface = fieldPolarity ? "fieldCapsule" : "capsule";
  const accent = activity === "live" || activity === "upcoming" ? polarity.accent : polarity.text.color;
  const baseStyle = [
    polarity.surface,
    fieldPolarity ? lighting.capsuleField : lighting.capsule,
    !fieldPolarity && shadow.capsule,
    !fieldPolarity && { borderWidth: 1, borderColor: "rgba(216, 250, 58, 0.22)" },
    {
      borderRadius: pill ? metrics.pillRadius : metrics.radius,
      paddingHorizontal: metrics.padding,
      paddingVertical: pill ? space.grid[2] + 2 : metrics.padding,
      gap: pill ? space.grid[2] : space.grid[field ? 4 : 3],
      minHeight: size === "hero" ? metrics.heroMinHeight : size === "card" ? metrics.cardMinHeight
        : field ? native.ergonomics.field.primaryActionMinHeight : metrics.pillMinHeight,
      justifyContent: "center" as const,
    },
  ];

  const contents = pill ? (
    <View {...decorative} style={[styles.row, { gap: space.grid[2] }, !!zoneLine && styles.pillClockRow]}>
      <Glyph mark={marks[state]} color={accent} size={18} />
      <Text style={[type.label, polarity.text, styles.fill, !!zoneLine && styles.pillState]}>{stateLabel}</Text>
      {zoneLine ? <View style={styles.pillClocks}>
        {!!time && <DirectedText dir="ltr" style={[type.supporting, native.tabularNumbers, { color: accent, fontWeight: "700" }, styles.trailing]}>{time}</DirectedText>}
        <Text style={[type.caption, native.tabularNumbers, polarity.supportingText, styles.trailing]}>{zoneLine}</Text>
      </View> : !!time && <DirectedText dir="ltr" style={[type.supporting, native.tabularNumbers, { color: accent, fontWeight: "700" }, styles.trailing]}>{time}</DirectedText>}
      {onPress && <Glyph mark="chevronRight" color={polarity.supportingText.color} size={18} />}
    </View>
  ) : (
    <View {...decorative} style={{ gap: space.grid[field ? 4 : 3] }}>
      <View style={[styles.row, { gap: space.grid[2] }]}>
        <View style={[styles.row, styles.fill, { gap: space.grid[2] }]}>
          <Glyph mark={marks[state]} color={accent} size={18} />
          <Text style={[type.supporting, polarity.text, styles.fill, { fontWeight: "600" }]}>{source}</Text>
        </View>
        {reference && (
          <Text style={[type.caption, native.tabularNumbers, polarity.supportingText, styles.referencePill, {
            backgroundColor: fieldPolarity ? "rgba(18, 21, 26, 0.12)" : color.nightLine,
            color: fieldPolarity ? color.onLive : color.nightMuted,
          }]}>{reference}</Text>
        )}
      </View>
      {cover ? <View style={[styles.row, { gap: space.grid[3] }]}>
        <View style={[styles.fill, { gap: space.grid[1] }]}>
          <Text style={[type.label, { color: accent }]}>{stateLabel}</Text>
          {!!time && <DirectedText dir="ltr" style={[type.display, native.tabularNumbers, polarity.text, styles.leading, { letterSpacing: -1.1 }]}>{time}</DirectedText>}
          {!!zoneLine && <Text style={[type.supporting, polarity.supportingText]}>{zoneLine}</Text>}
        </View>
        {coverClock && <OfferClock state="running" embedded surface={lineSurface} {...coverClock} />}
      </View> : <View style={{ gap: space.grid[1] }}>
        <View style={[styles.row, { gap: space.grid[2] }]}>
          <Text style={[card ? type.pageTitle : time ? type.label : type.display, { color: card || !time ? polarity.text.color : accent, letterSpacing: card ? -0.6 : -0.2 }, styles.fill]}>{stateLabel}</Text>
          {card && !!time && <DirectedText dir="ltr" style={[type.label, native.tabularNumbers, { color: accent }, styles.trailing]}>{time}</DirectedText>}
          {estimate && (activity === "live" || sessionLine) && (
            <Text style={[type.caption, native.tabularNumbers, styles.estimate, {
              backgroundColor: fieldPolarity ? color.onLive : color.nightLine,
              color: fieldPolarity ? color.live : color.onNight,
              borderRadius: native.radii.pill,
            }]}>{estimate}</Text>
          )}
        </View>
        {!card && !!time && <DirectedText dir="ltr" style={[type.display, native.tabularNumbers, polarity.text, styles.leading, { letterSpacing: -1.1 }]}>{time}</DirectedText>}
        {zoneLine && <Text style={[type.supporting, native.tabularNumbers, polarity.supportingText]}>{zoneLine}</Text>}
      </View>}
      {sessionLine ? <JobLine kind="visit" {...sessionLine} pulse={pulse} surface={lineSurface} activity={activity} />
        : line && <JobLine {...line} pulse={pulse} surface={lineSurface} activity={activity} />}
      {(crew || provenance) && <View style={crew ? [styles.footer, { borderColor: fieldPolarity ? color.livePressed : color.nightLine, gap: space.grid[2] }] : undefined}>
        {crew && <CrewDots {...crew} surface={lineSurface} />}
        {!!provenance && <Text style={[type.caption, native.tabularNumbers, polarity.supportingText, { fontWeight: "500" }]}>{provenance}</Text>}
      </View>}
    </View>
  );

  const liveRegion = { accessibilityLiveRegion: "polite", "aria-live": "polite" } as const;
  if (!onPress) {
    return <View accessible role="group" accessibilityLabel={accessibilityLabel} {...liveRegion} style={baseStyle}>{contents}</View>;
  }
  return (
    <Pressable
      accessible accessibilityRole="button" accessibilityLabel={accessibilityLabel} {...liveRegion}
      onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      style={({ pressed }) => [baseStyle,
        pressed && { backgroundColor: fieldPolarity ? color.livePressed : color.nightLine },
        focused && { outlineColor: polarity.focusRing, outlineStyle: "solid", outlineWidth: native.focus.ringWidth, outlineOffset: native.focus.ringGap },
      ]}
    >
      {contents}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
  fill: { flexGrow: 1, flexShrink: 1 },
  pillClockRow: { flexWrap: "nowrap" },
  pillState: { flexBasis: 0, minWidth: 0 },
  pillClocks: { flexShrink: 1, maxWidth: "52%", minWidth: 0, alignItems: "flex-end" },
  leading: { alignSelf: "flex-start", maxWidth: "100%" },
  trailing: { flexShrink: 1, maxWidth: "100%" },
  referencePill: { flexShrink: 0, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 9999, overflow: "hidden" },
  estimate: { flexShrink: 1, paddingHorizontal: 10, paddingVertical: 4 },
  footer: { borderTopWidth: 1, paddingTop: native.spacing.grid[3] },
});
