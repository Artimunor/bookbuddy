import { native } from "@plannearby/design-tokens";
import { memo, type ReactNode } from "react";
import { Image, StyleSheet, Text, View, type ImageSourcePropType } from "react-native";
import { useBeaconTheme } from "../theme";
import { Glyph } from "./parts";

export type StampKind = "crew" | "attendance" | "photo" | "decision" | "system";

export type StampProps = {
  title: string;
  /** Use whole actor/role copy and format the time in the feed's zone at the call site. */
  attribution?: string;
  time: string;
  detail?: string;
  compact?: boolean;
} & (
  | { kind: Exclude<StampKind, "photo">; photo?: never; thumbnail?: never }
  | { kind: "photo"; photo?: { source: ImageSourcePropType; accessibilityLabel: string }; thumbnail?: ReactNode }
) & (
  | { state?: "confirmed"; stateLabel?: never }
  | { state: "pending" | "rejected" | "corrected" | "retracted"; stateLabel: string }
);

const metrics = native.componentMetrics.stamp;
const marks: Record<StampKind, string> = { crew: "users", attendance: "pin", photo: "photo", decision: "check", system: "van" };

export const Stamp = memo(function Stamp({ title, attribution, time, detail, kind, photo, thumbnail, compact, state = "confirmed", stateLabel }: StampProps) {
  const { color, type, space, radius, field, shadow } = useBeaconTheme();
  const pending = state === "pending";
  const negative = state === "rejected" || state === "retracted";
  const kindColors: Record<StampKind, { fill: string; ink: string }> = {
    crew: { fill: color.brandSoft, ink: color.brandInk },
    attendance: { fill: color.successSoft, ink: color.successInk },
    photo: { fill: color.personC, ink: color.brandInk },
    decision: { fill: color.successSoft, ink: color.successInk },
    system: { fill: color.infoSoft, ink: color.infoInk },
  };
  const statusInk = pending ? color.attentionInk : negative ? color.criticalInk : state === "corrected" ? color.infoInk : kindColors[kind].ink;
  const glyphFill = pending ? color.attentionSoft : negative ? color.criticalSoft : state === "corrected" ? color.infoSoft : kindColors[kind].fill;
  const mark = state === "corrected" ? "refresh" : negative ? "close" : pending ? "ellipsis" : marks[kind];
  if (compact && !photo && !thumbnail && state === "confirmed") {
    return <View style={[shadow.pill, { flexDirection: "row", alignItems: "center", alignSelf: "center", maxWidth: "100%",
      borderWidth: 1, borderColor: color.brandSoft, borderRadius: radius.pill,
      paddingHorizontal: space.grid[3], paddingVertical: 6, gap: space.grid[2], backgroundColor: color.surface }]}>
      <Glyph mark={mark} color={statusInk} size={14} />
      <Text style={[type.caption, native.tabularNumbers, { color: color.ink, flexShrink: 1 }]}>{[title, detail, attribution, time].filter(Boolean).join(" · ")}</Text>
    </View>;
  }
  return (
    <View style={[styles.stamp, shadow.card, {
      backgroundColor: color.surface, borderColor: color.separator, borderRadius: radius.card,
      gap: space.grid[3], padding: space.grid[3] + 2, minHeight: native.ergonomics[field ? "field" : "standard"].rowMinHeight,
    }]}>
      <View style={[styles.tile, {
        backgroundColor: glyphFill, borderRadius: radius.smallTile, borderColor: statusInk,
        borderWidth: pending ? 1 : 0, borderStyle: pending ? "dashed" : "solid",
      }]}><Glyph mark={mark} color={statusInk} size={18} /></View>
      <View style={[styles.body, { gap: 3 }]}>
        <View style={[styles.heading, { columnGap: space.grid[2] }]}>
          <Text style={[type.label, styles.title, { color: color.ink }]}>{title}</Text>
          <View style={{ backgroundColor: color.subtle, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 }}>
            <Text style={[type.caption, native.tabularNumbers, styles.time, { color: color.brandInk }]}>{time}</Text>
          </View>
        </View>
        {attribution && <Text style={[type.supporting, { color: color.muted }]}>{attribution}</Text>}
        {detail && <Text style={[type.supporting, { color: color.ink }]}>{detail}</Text>}
        {stateLabel && <Text style={[type.supporting, { color: statusInk, fontWeight: "600" }]}>{stateLabel}</Text>}
        {thumbnail ?? (photo && (
          <Image accessible accessibilityLabel={photo.accessibilityLabel} source={photo.source} style={[styles.photo, { borderRadius: radius.smallTile, marginTop: 4 }]} />
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  stamp: { borderWidth: 1, flexDirection: "row", alignItems: "flex-start" },
  tile: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, minWidth: 0 },
  heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline" },
  title: { flexGrow: 1, flexShrink: 1 },
  time: { flexShrink: 1, maxWidth: "100%" },
  photo: { width: metrics.photoThumbnailSize, height: metrics.photoThumbnailSize },
});
