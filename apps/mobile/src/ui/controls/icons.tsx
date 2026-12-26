import { SymbolView } from "expo-symbols";
import { memo, type ComponentProps } from "react";
import { I18nManager, Image, Platform, Text, View } from "react-native";

export type BeaconIconName =
  | "bell"
  | "hand"
  | "handHeart"
  | "mic"
  | "camera"
  | "photo"
  | "van"
  | "pin"
  | "clock"
  | "calendar"
  | "document"
  | "mail"
  | "chat"
  | "play"
  | "swap"
  | "check"
  | "doubleCheck"
  | "close"
  | "plus"
  | "chevronLeft"
  | "chevronRight"
  | "chevronDown"
  | "arrowBack"
  | "arrowNext"
  | "info"
  | "alert"
  | "pause"
  | "working"
  | "globe"
  | "shield"
  | "help"
  | "refresh"
  | "users"
  | "briefcase"
  | "radio"
  | "star"
  | "starFilled"
  | "list"
  | "flag"
  | "edit"
  | "audio"
  | "beacon"
  | "circle"
  | "ellipsis"
  | "search"
  | "send";

const svgPaths: Record<BeaconIconName, string> = {
  bell: "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0",
  hand: "M18 11V6a2 2 0 0 0-4 0v4M14 10V4a2 2 0 0 0-4 0v6M10 10V5a2 2 0 0 0-4 0v9a6 6 0 0 0 6 6h1a7 7 0 0 0 7-7v-3a2 2 0 0 0-2-2h0a2 2 0 0 0-2 2",
  handHeart: "M15 10.5 11.7 7.2a2.25 2.25 0 0 1 3.1-3.25l.2.25.2-.25a2.25 2.25 0 0 1 3.1 3.25ZM3 13v8m0-6 2.7-1.6a4 4 0 0 1 2-.5H12a1.75 1.75 0 0 1 0 3.5H9.5M3 19.4h3l2.6 1.2a4 4 0 0 0 1.7.4H14a4 4 0 0 0 2.7-1.1l3.9-3.5a1.75 1.75 0 0 0-2.3-2.6L15 16",
  mic: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8",
  camera: "M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3ZM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  photo: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm1 11 4.5-4.5 3.5 3.5 2.5-2.5L19 16M15.5 9.5h.01",
  van: "M2 7h12v9H2V7Zm12 3h4l3 3v3h-7v-6ZM7 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm13 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  pin: "M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 1 1 16 0ZM14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
  calendar: "M4 6h16a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm-1 5h18M8 3v4m8-4v4",
  document: "M6 3h8l5 5v13H6V3Zm8 0v5h5M9 13h6M9 17h4",
  chat: "M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z",
  play: "M6 4.75 19.25 12 6 19.25V4.75Z",
  mail: "M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H8l-5 4V6a1 1 0 0 1 1-1Z",
  swap: "M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4",
  check: "M5 12.5 9.5 17 19 7",
  doubleCheck: "M2 12.5 6.5 17 16 7M8.5 17l1.5 1.5L21 7.5",
  close: "M6 6l12 12M18 6 6 18",
  plus: "M12 5v14M5 12h14",
  chevronLeft: "M15 18l-6-6 6-6",
  chevronRight: "M9 18l6-6-6-6",
  chevronDown: "M6 9l6 6 6-6",
  arrowBack: "M19 12H5m6 6-6-6 6-6",
  arrowNext: "M5 12h14m-6-6 6 6-6 6",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-8h.01",
  alert: "M12 3 2.5 19.5h19L12 3Zm0 6v4.5m0 3h.01",
  pause: "M9 5v14m6-14v14",
  working: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 2v2m0 16v2M2 12h2m16 0h2",
  globe: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
  shield: "M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3Zm-2.5 9 2 2 3.5-4",
  help: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9.5 9.5a2.5 2.5 0 0 1 5 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01",
  refresh: "M20 12a8 8 0 1 1-2.34-5.66L20 8.5M20 4v4.5h-4.5",
  users: "M16 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-3.8M12.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Zm4-2.5a3 3 0 0 1 0 6",
  briefcase: "M4 8h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Zm5-4h6v4H9V4Zm-6 8h18",
  radio: "M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm-4.95 2.95a7 7 0 0 1 0-9.9m9.9 0a7 7 0 0 1 0 9.9M4.93 19.07a10 10 0 0 1 0-14.14m14.14 0a10 10 0 0 1 0 14.14",
  star: "M12 3.5 14.8 9.2l6.2.9-4.5 4.4 1.1 6.2L12 17.7l-5.6 3 1.1-6.2L3 10.1l6.2-.9L12 3.5Z",
  starFilled: "M12 3.5 14.8 9.2l6.2.9-4.5 4.4 1.1 6.2L12 17.7l-5.6 3 1.1-6.2L3 10.1l6.2-.9L12 3.5Z",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  flag: "M5 21V4h12l-2 4.5 2 4.5H5",
  edit: "M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Zm10-12 3 3",
  audio: "M12 4v16M8 8v8M4 10v4m12-6v8m4-6v4",
  beacon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 5a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z",
  circle: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z",
  ellipsis: "M6 12h.01M12 12h.01M18 12h.01",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35",
  send: "M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z",
};

const nativeSymbols: Record<Exclude<BeaconIconName, "handHeart">, ComponentProps<typeof SymbolView>["name"]> = {
  bell: { ios: "bell", android: "notifications", web: "notifications" },
  hand: { ios: "hand.raised", android: "front_hand", web: "front_hand" },
  mic: { ios: "mic", android: "mic", web: "mic" },
  camera: { ios: "camera", android: "photo_camera", web: "photo_camera" },
  photo: { ios: "photo", android: "image", web: "image" },
  van: { ios: "car", android: "local_shipping", web: "local_shipping" },
  pin: { ios: "mappin.and.ellipse", android: "location_on", web: "location_on" },
  clock: { ios: "clock", android: "schedule", web: "schedule" },
  calendar: { ios: "calendar", android: "calendar_today", web: "calendar_today" },
  document: { ios: "doc.text", android: "description", web: "description" },
  mail: { ios: "bubble.left", android: "chat_bubble_outline", web: "chat_bubble_outline" },
  swap: { ios: "arrow.left.arrow.right", android: "swap_horiz", web: "swap_horiz" },
  check: { ios: "checkmark", android: "check", web: "check" },
  doubleCheck: { ios: "checkmark.circle", android: "done_all", web: "done_all" },
  close: { ios: "xmark", android: "close", web: "close" },
  plus: { ios: "plus", android: "add", web: "add" },
  chevronLeft: { ios: "chevron.left", android: "chevron_left", web: "chevron_left" },
  chevronRight: { ios: "chevron.right", android: "chevron_right", web: "chevron_right" },
  chevronDown: { ios: "chevron.down", android: "expand_more", web: "expand_more" },
  arrowBack: { ios: "arrow.left", android: "arrow_back", web: "arrow_back" },
  arrowNext: { ios: "arrow.right", android: "arrow_forward", web: "arrow_forward" },
  info: { ios: "info.circle", android: "info", web: "info" },
  alert: { ios: "exclamationmark.triangle", android: "warning", web: "warning" },
  pause: { ios: "pause", android: "pause", web: "pause" },
  chat: { ios: "bubble.left", android: "chat_bubble_outline", web: "chat_bubble_outline" },
  play: { ios: "play.fill", android: "play_arrow", web: "play_arrow" },
  working: { ios: "circle.inset.filled", android: "radio_button_checked", web: "radio_button_checked" },
  globe: { ios: "globe", android: "language", web: "language" },
  shield: { ios: "checkmark.shield", android: "verified_user", web: "verified_user" },
  help: { ios: "questionmark.circle", android: "help_outline", web: "help_outline" },
  refresh: { ios: "arrow.clockwise", android: "refresh", web: "refresh" },
  users: { ios: "person.2", android: "groups", web: "groups" },
  briefcase: { ios: "briefcase", android: "work", web: "work" },
  radio: { ios: "dot.radiowaves.left.and.right", android: "sensors", web: "sensors" },
  star: { ios: "star", android: "star_outline", web: "star_outline" },
  starFilled: { ios: "star.fill", android: "star", web: "star" },
  list: { ios: "list.bullet", android: "format_list_bulleted", web: "format_list_bulleted" },
  flag: { ios: "flag", android: "flag", web: "flag" },
  edit: { ios: "pencil", android: "edit", web: "edit" },
  audio: { ios: "waveform", android: "graphic_eq", web: "graphic_eq" },
  beacon: { ios: "circle.fill", android: "radio_button_checked", web: "radio_button_checked" },
  circle: { ios: "circle", android: "radio_button_unchecked", web: "radio_button_unchecked" },
  ellipsis: { ios: "ellipsis", android: "more_horiz", web: "more_horiz" },
  search: { ios: "magnifyingglass", android: "search", web: "search" },
  send: { ios: "paperplane.fill", android: "send", web: "send" },
};

const directionalIcons = new Set<BeaconIconName>(["chevronLeft", "chevronRight", "arrowBack", "arrowNext", "send"]);

const legacyGlyphMap: Record<string, BeaconIconName> = {
  "🔔": "bell",
  "🔔︎": "bell",
  "✋": "hand",
  "✋︎": "hand",
  "◉": "radio",
  "▣": "photo",
  "≋": "document",
  "▤": "document",
  "▦": "calendar",
  "✉": "mail",
  "⌖": "pin",
  "»": "van",
  "↔": "swap",
  "◷": "clock",
  "◎": "globe",
  "?": "help",
  "✓": "check",
  "✓✓": "doubleCheck",
  checkDouble: "doubleCheck",
  "▶": "play",
  "×": "close",
  "＋": "plus",
  "+": "plus",
  "ⓘ": "info",
  "!": "alert",
  "↺": "refresh",
  "Ⅱ": "pause",
  "⌄": "chevronDown",
  "‹": "chevronLeft",
  "›": "chevronRight",
  "●": "beacon",
  "○": "circle",
  "…": "ellipsis",
  "♫": "audio",
  "≡": "list",
  "✎": "edit",
  "⚑": "flag",
  "★": "starFilled",
  "☆": "star",
  "♧": "bell",
};

export function resolveIconName(glyph: string): BeaconIconName | null {
  if (Object.hasOwn(svgPaths, glyph)) return glyph as BeaconIconName;
  return legacyGlyphMap[glyph] ?? null;
}

export const BeaconIcon = memo(function BeaconIcon({
  name,
  color,
  size = 20,
  strokeWidth = 2,
}: {
  name: BeaconIconName;
  color: string;
  size?: number;
  strokeWidth?: number;
}) {
  const filled = name === "starFilled";
  const flip = I18nManager.isRTL && directionalIcons.has(name);

  if (Platform.OS === "web") {
    return (
      <View
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        aria-hidden
        pointerEvents="none"
        style={{
          width: size,
          height: size,
          alignItems: "center",
          justifyContent: "center",
          transform: flip ? [{ scaleX: -1 }] : undefined,
        }}
      >
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill={filled ? color : "none"}
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          {name === "beacon" ? (
            <>
              <circle cx="12" cy="12" r="8" strokeOpacity={0.35} />
              <circle cx="12" cy="12" r="4.5" fill={color} stroke="none" />
            </>
          ) : (
            <path d={svgPaths[name]} />
          )}
        </svg>
      </View>
    );
  }

  // SF Symbols has no giving hand, so native ships the web drawing as a template image.
  if (name === "handHeart") {
    return (
      <Image
        source={require("../../../assets/glyphs/hand-heart.png")}
        tintColor={color}
        style={{ width: size, height: size }}
        accessible={false}
        aria-hidden
      />
    );
  }

  return (
    <SymbolView
      name={nativeSymbols[name]}
      tintColor={color}
      size={size}
      accessible={false}
      aria-hidden
      fallback={
        <Text allowFontScaling={false} style={{ color, fontSize: size * 0.78, lineHeight: size, fontWeight: "700" }}>
          •
        </Text>
      }
    />
  );
});

export function GlyphIcon({
  glyph,
  color,
  size = 18,
  strokeWidth = 2,
}: {
  glyph: string;
  color: string;
  size?: number;
  strokeWidth?: number;
}) {
  const resolved = resolveIconName(glyph);
  if (resolved) return <BeaconIcon name={resolved} color={color} size={size} strokeWidth={strokeWidth} />;
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      pointerEvents="none"
      style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
    >
      <Text allowFontScaling={false} style={{ color, fontSize: size * 0.78, lineHeight: size, fontWeight: "700" }}>
        {glyph}
      </Text>
    </View>
  );
}
