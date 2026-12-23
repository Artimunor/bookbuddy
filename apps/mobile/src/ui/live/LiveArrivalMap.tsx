import type { ArrivalMap, LiveTravelerMarker } from "@plannearby/api-contract";
import { native } from "@plannearby/design-tokens";
import {
  buildSlippyTileGrid,
  followMapViewport,
  haversineMeters,
  livePointMinutes,
  livePointStep,
  MAP_PICKER_ZOOM_RANGE,
  mapViewportAt,
  mayArriveLater,
  projectToViewport,
  roundDistance,
  type LivePointStep,
  type MapViewport,
} from "@plannearby/domain";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, Easing, Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useBeaconTheme } from "../theme";
import { MAP_TILE_URLS } from "../map-tiles";
import { decorative, Glyph, motionNativeDriver, useReducedMotion } from "./parts";

export interface ArrivalEstimate { startsAt: number; endsAt: number }

export interface LiveArrivalMapCopy {
  title: string;
  enRoute: (count: number) => string;
  you: string;
  crew: string;
  worker: string;
  customer: string;
  sharePrompt: string;
  share: string;
  sharing: string;
  stop: string;
  privacyNote: string;
  zoomIn: string;
  zoomOut: string;
  recenter: string;
  attribution: string;
  live: string;
  updatedAgo: (minutes: number) => string;
  noSignalSince: (at: number) => string;
  notShared: string;
  estimate: (band: ArrivalEstimate) => string;
  mayArriveLater: string;
  distance: (distance: ReturnType<typeof roundDistance>) => string;
}

export interface LiveArrivalMapProps {
  map: ArrivalMap | null | undefined;
  /** Server time: it decides how old each point is. */
  now: number;
  /** The estimates published to this viewer, by marker. */
  estimates?: Readonly<Record<string, ArrivalEstimate | undefined>>;
  /** Render a slimmer map height (e.g. on overview cards). */
  compact?: boolean;
  /** Override tile server URL (e.g. self-hosted Cloudflare R2 tiles). */
  tileUrlTemplate?: string;
  /** Whether this device is sharing the viewer's own location. */
  sharing?: boolean;
  /** Loading / acquiring GPS fix indicator. */
  busy?: boolean;
  /** Optional geolocation error message. */
  error?: string | null;
  /** Provide to show the 2-way opt-in toggle ("Share my location" / "Stop"). */
  onToggleShare?: (nextSharing: boolean) => void;
  copy: LiveArrivalMapCopy;
}

const staleBadge = "#66736D";

interface PositionedTraveler {
  marker: LiveTravelerMarker;
  step: LivePointStep;
  x: number;
  y: number;
  stroke: string;
  glow: string;
  badgeBg: string;
  badgeRing: string;
}

function travelerColors(role: LiveTravelerMarker["role"], step: LivePointStep, dark: boolean) {
  const colors = role === "crew"
    ? { stroke: dark ? "#D8FA3A" : "#0F5E45", glow: dark ? "rgba(216,250,58,0.24)" : "rgba(15,94,69,0.22)", badgeBg: "#091D17", badgeRing: "#D8FA3A" }
    : role === "customer"
      ? { stroke: "#C8402C", glow: "rgba(200,64,44,0.22)", badgeBg: "#C8402C", badgeRing: "#FFFFFF" }
      : { stroke: "#0E6B7D", glow: "rgba(14,107,125,0.20)", badgeBg: "#0E6B7D", badgeRing: "#FFFFFF" };
  if (step === "live") return colors;
  return { ...colors, badgeRing: "#FFFFFF", ...(step !== "late" && { badgeBg: staleBadge }) };
}

/** Carries a moved marker to its new place. Give it a new key when the map itself moves. */
function Glide({ x, y, reduced, children }: { x: number; y: number; reduced: boolean; children: ReactNode }) {
  const place = useRef(new Animated.ValueXY({ x, y })).current;
  useEffect(() => {
    if (reduced) { place.setValue({ x, y }); return; }
    const motion = Animated.timing(place, { toValue: { x, y }, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: motionNativeDriver });
    motion.start();
    return () => motion.stop();
  }, [place, reduced, x, y]);
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { transform: place.getTranslateTransform() }]}>{children}</Animated.View>;
}

function bezierControlPoint(
  from: { x: number; y: number },
  to: { x: number; y: number },
  index: number,
): { cx: number; cy: number } {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const sign = index % 2 === 0 ? -1 : 1;
  const bend = Math.min(34, Math.max(14, len * 0.18)) * sign;
  return {
    cx: mx + (-dy / len) * bend,
    cy: my + (dx / len) * bend,
  };
}

function sampleQuadratic(
  p0: { x: number; y: number },
  c: { cx: number; cy: number },
  p1: { x: number; y: number },
  t: number,
) {
  const inv = 1 - t;
  return {
    x: inv * inv * p0.x + 2 * inv * t * c.cx + t * t * p1.x,
    y: inv * inv * p0.y + 2 * inv * t * c.cy + t * t * p1.y,
  };
}

/**
 * Rich cartographic vector backdrop rendered underneath real OSM/CARTO raster tiles.
 * When online, real street tiles fade cleanly over it; when offline or in headless exports,
 * this Beacon Neon Mediterranean cartographic canvas renders crisp roads, coastline, parks,
 * and glowing Bezier routes with zero blank boxes or broken images.
 */
function CartographicSvgLayer({
  viewport,
  scheme,
  destination,
  travelers,
  tilesVisible,
}: {
  viewport: MapViewport;
  scheme: "light" | "dark";
  destination: { x: number; y: number };
  travelers: readonly PositionedTraveler[];
  tilesVisible: boolean;
}) {
  const { width: w, height: h, centerWorldX, centerWorldY } = viewport;
  const dark = scheme === "dark";

  // Subtle deterministic shift tied to viewport center so zooming/recentering shifts roads organically.
  const ox = -(((centerWorldX % 72) + 72) % 72);
  const oy = -(((centerWorldY % 72) + 72) % 72);

  const land = dark ? "#0A1B15" : "#ECF4F0";
  const water = dark ? "#06141A" : "#C8E5F4";
  const shoreline = dark ? "#184C42" : "#91C6E4";
  const park = dark ? "#112E22" : "#D1EDDF";
  const block = dark ? "#0F251D" : "#F6FBF8";
  const minorRoad = dark ? "#17352B" : "#D8E8E0";
  const majorRoad = dark ? "#224B3D" : "#FFFFFF";
  const majorCasing = dark ? "#112A21" : "#C3DAD0";
  const gridStroke = dark ? "rgba(94,228,182,0.08)" : "rgba(15,94,69,0.06)";

  return (
    <View {...decorative} pointerEvents="none" style={StyleSheet.absoluteFill}>
      <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
        {!tilesVisible && (
          <g>
            {/* Base landmass */}
            <rect x="0" y="0" width={w} height={h} fill={land} />

            {/* Subtle Mediterranean cove / water bay along the eastern edge */}
            <path
              d={`M ${w * 0.78} 0 Q ${w * 0.72} ${h * 0.36} ${w * 0.85} ${h * 0.64} T ${w * 0.76} ${h} L ${w} ${h} L ${w} 0 Z`}
              fill={water}
            />
            <path
              d={`M ${w * 0.78} 0 Q ${w * 0.72} ${h * 0.36} ${w * 0.85} ${h * 0.64} T ${w * 0.76} ${h}`}
              fill="none"
              stroke={shoreline}
              strokeWidth="2"
            />

            {/* Soft green park zones */}
            <path
              d={`M ${w * 0.06} ${h * 0.12} L ${w * 0.25} ${h * 0.08} L ${w * 0.28} ${h * 0.29} L ${w * 0.09} ${h * 0.32} Z`}
              fill={park}
            />
            <path
              d={`M ${w * 0.36} ${h * 0.68} L ${w * 0.61} ${h * 0.64} L ${w * 0.64} ${h * 0.89} L ${w * 0.38} ${h * 0.91} Z`}
              fill={park}
            />

            {/* Subtle urban blocks */}
            <rect x={w * 0.32} y={h * 0.14} width={w * 0.17} height={h * 0.16} rx="6" fill={block} />
            <rect x={w * 0.53} y={h * 0.18} width={w * 0.14} height={h * 0.18} rx="6" fill={block} />
            <rect x={w * 0.1} y={h * 0.44} width={w * 0.19} height={h * 0.22} rx="6" fill={block} />
            <rect x={w * 0.35} y={h * 0.38} width={w * 0.22} height={h * 0.18} rx="6" fill={block} />

            {/* Subtle coordinate graticule */}
            {Array.from({ length: Math.ceil(w / 72) + 2 }, (_, i) => {
              const gx = ox + i * 72;
              return <line key={`vx-${i}`} x1={gx} y1="0" x2={gx} y2={h} stroke={gridStroke} strokeWidth="1" />;
            })}
            {Array.from({ length: Math.ceil(h / 72) + 2 }, (_, i) => {
              const gy = oy + i * 72;
              return <line key={`hy-${i}`} x1="0" y1={gy} x2={w} y2={gy} stroke={gridStroke} strokeWidth="1" />;
            })}

            {/* Secondary street network */}
            <path
              d={`M 0 ${h * 0.22} L ${w * 0.77} ${h * 0.28} M 0 ${h * 0.56} L ${w * 0.8} ${h * 0.52} M ${w * 0.27} 0 L ${w * 0.33} ${h} M ${w * 0.52} 0 L ${w * 0.48} ${h}`}
              fill="none"
              stroke={minorRoad}
              strokeWidth="3.5"
              strokeLinecap="round"
            />

            {/* Primary coastal boulevard + crosstown arterial (casing + core) */}
            <g fill="none" strokeLinecap="round">
              <path
                d={`M -12 ${h * 0.78} Q ${w * 0.34} ${h * 0.62} ${w * 0.68} ${h * 0.34} T ${w * 0.84} -10`}
                stroke={majorCasing}
                strokeWidth="9"
              />
              <path
                d={`M -12 ${h * 0.78} Q ${w * 0.34} ${h * 0.62} ${w * 0.68} ${h * 0.34} T ${w * 0.84} -10`}
                stroke={majorRoad}
                strokeWidth="6"
              />
              <path
                d={`M ${w * 0.12} -10 Q ${w * 0.24} ${h * 0.45} ${w * 0.64} ${h * 0.74} L ${w + 10} ${h * 0.86}`}
                stroke={majorCasing}
                strokeWidth="7"
              />
              <path
                d={`M ${w * 0.12} -10 Q ${w * 0.24} ${h * 0.45} ${w * 0.64} ${h * 0.74} L ${w + 10} ${h * 0.86}`}
                stroke={majorRoad}
                strokeWidth="4.5"
              />
            </g>
          </g>
        )}

        {/* Destination concentric pulse halo */}
        <circle cx={destination.x} cy={destination.y} r="32" fill={dark ? "rgba(94,228,182,0.16)" : "rgba(15,94,69,0.12)"} />
        <circle
          cx={destination.x}
          cy={destination.y}
          r="20"
          fill={dark ? "rgba(216,250,58,0.16)" : "rgba(15,94,69,0.20)"}
          stroke={dark ? "rgba(94,228,182,0.50)" : "rgba(15,94,69,0.36)"}
          strokeWidth="1.25"
        />

        {/* Glowing curved Uber-style approach routes from every active traveler */}
        {travelers.map((t, idx) => {
          const ctrl = bezierControlPoint({ x: t.x, y: t.y }, destination, idx);
          const d = `M ${t.x} ${t.y} Q ${ctrl.cx} ${ctrl.cy} ${destination.x} ${destination.y}`;
          return (
            <g key={t.marker.id}>
              <path d={d} fill="none" stroke={t.glow} strokeWidth="9" strokeLinecap="round" />
              <path d={d} fill="none" stroke={t.stroke} strokeWidth="3.5" strokeLinecap="round" strokeDasharray="7 5" />
            </g>
          );
        })}
      </svg>
    </View>
  );
}

/** Pure React Native fallback geometry for iOS/Android where inline SVG is unavailable. */
function NativeRouteLayer({
  destination,
  travelers,
  scheme,
}: {
  destination: { x: number; y: number };
  travelers: readonly PositionedTraveler[];
  scheme: "light" | "dark";
}) {
  const dark = scheme === "dark";
  return (
    <View {...decorative} pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View
        style={{
          position: "absolute",
          left: destination.x - 28,
          top: destination.y - 28,
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: dark ? "rgba(130,168,255,0.16)" : "rgba(26,62,200,0.14)",
        }}
      />
      {travelers.map((t, idx) => {
        const ctrl = bezierControlPoint({ x: t.x, y: t.y }, destination, idx);
        const steps = 11;
        return Array.from({ length: steps }, (_, i) => {
          const pt = sampleQuadratic({ x: t.x, y: t.y }, ctrl, destination, (i + 1) / (steps + 1));
          return (
            <View
              key={`${t.marker.id}-dot-${i}`}
              style={{
                position: "absolute",
                left: pt.x - 3,
                top: pt.y - 3,
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: t.stroke,
                opacity: 0.9,
              }}
            />
          );
        });
      })}
    </View>
  );
}

export function LiveArrivalMap({
  map,
  now,
  estimates,
  compact = false,
  tileUrlTemplate,
  sharing,
  busy = false,
  error = null,
  onToggleShare,
  copy,
}: LiveArrivalMapProps) {
  const { scheme, color, type, space, radius, shadow, lighting } = useBeaconTheme();
  const reducedMotion = useReducedMotion(!!map);
  const [canvasWidth, setCanvasWidth] = useState(332);
  const [zoomDelta, setZoomDelta] = useState(0);
  const [fitted, setFitted] = useState<MapViewport | null>(null);
  const [loadedTiles, setLoadedTiles] = useState<Record<string, boolean>>({});
  const canvasHeight = compact ? 186 : 236;

  const isSharing = sharing ?? map?.viewerSharing ?? false;
  const activeTileTemplate = tileUrlTemplate ?? MAP_TILE_URLS[scheme];

  const padding = compact ? 42 : 52;
  const shown = map ? map.travelers.filter(({ updatedAt }) => livePointStep(updatedAt, now) !== "expired") : [];
  const fit = map ? followMapViewport(fitted, [map.destination, ...shown], canvasWidth, canvasHeight, padding) : fitted;
  if (fit !== fitted) setFitted(fit);
  const viewport = useMemo(() => {
    const base = fit ?? followMapViewport(null, [], canvasWidth, canvasHeight, padding);
    const zoom = Math.max(MAP_PICKER_ZOOM_RANGE.min, Math.min(MAP_PICKER_ZOOM_RANGE.max, base.zoom + zoomDelta));
    return zoom === base.zoom ? base : mapViewportAt(base.center, zoom, base.width, base.height);
  }, [fit, canvasWidth, canvasHeight, padding, zoomDelta]);

  const tiles = useMemo(
    () => (fit ? buildSlippyTileGrid(viewport, activeTileTemplate) : []),
    [fit, viewport, activeTileTemplate],
  );

  const anyTileLoaded = useMemo(
    () => tiles.some((tile) => loadedTiles[tile.key]),
    [tiles, loadedTiles],
  );

  const positionedTravelers = shown.map((marker): PositionedTraveler => {
    const step = livePointStep(marker.updatedAt, now);
    return { marker, step, ...projectToViewport(marker, viewport), ...travelerColors(marker.role, step, scheme === "dark") };
  });

  // Compact opt-in invite card when nobody is sharing yet.
  if (!map || map.travelers.length === 0) {
    if (!onToggleShare) return null;
    return (
      <View
        style={[
          styles.card,
          {
            backgroundColor: color.surface,
            borderColor: color.separator,
            borderRadius: radius.card,
            padding: space.grid[4],
            gap: space.grid[3],
          },
        ]}
      >
        <View style={styles.headerRow}>
          <View style={[styles.iconTile, { backgroundColor: color.brandSoft }]}>
            <Glyph mark="pin" size={18} color={color.brandInk} />
          </View>
          <View style={styles.headerCopy}>
            <Text style={[type.label, { color: color.ink }]}>{copy.title}</Text>
            <Text style={[type.supporting, { color: color.muted }]}>{copy.sharePrompt}</Text>
          </View>
        </View>
        <View style={[styles.inviteBar, { gap: space.grid[2] }]}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => onToggleShare(!isSharing)}
            style={({ pressed }) => [
              styles.shareButton,
              styles.inviteButton,
              {
                backgroundColor: isSharing ? color.criticalSoft : pressed ? color.brandPressed : color.brand,
                borderRadius: radius.pill,
                opacity: busy ? 0.65 : 1,
              },
            ]}
          >
            <Glyph mark={isSharing ? "close" : "radio"} size={15} color={isSharing ? color.criticalInk : color.onBrand} />
            <Text style={[type.label, { color: isSharing ? color.criticalInk : color.onBrand }]}>
              {isSharing ? copy.stop : copy.share}
            </Text>
          </Pressable>
          <Text style={[type.caption, { color: color.muted }]}>{copy.privacyNote}</Text>
        </View>
        {error ? <Text style={[type.caption, { color: color.criticalInk }]}>{error}</Text> : null}
      </View>
    );
  }

  const destPt = projectToViewport(map.destination, viewport);
  const live = positionedTravelers.filter(({ step }) => step === "live");
  // A grey or silent marker is not someone known to be on the way, so only a point under five minutes old is counted.
  const withSignal = positionedTravelers.filter(({ step }) => step === "live" || step === "late").length;
  // A new view replaces its markers. Within one view a moved marker glides.
  const view = `${viewport.zoom}/${viewport.centerWorldX}/${viewport.centerWorldY}`;

  return (
    <View
      style={[
        styles.card,
        shadow.card,
        lighting.card,
        {
          backgroundColor: color.surface,
          borderColor: scheme === "dark" ? "rgba(255, 255, 255, 0.10)" : color.separator,
          borderRadius: radius.card,
          padding: space.grid[3],
          gap: space.grid[3],
        },
      ]}
    >
      {/* Header strip */}
      <View style={styles.headerRow}>
        <View style={[styles.liveBeaconBadge, { backgroundColor: color.night }]}>
          <View style={[styles.liveDot, { backgroundColor: live.length ? color.live : color.muted }]} />
        </View>
        <View style={styles.headerCopy}>
          <Text style={[type.label, { color: color.ink }]}>{copy.title}</Text>
          <Text style={[type.caption, { color: color.muted }]} numberOfLines={1}>
            {map.destination.label}
          </Text>
        </View>
        {withSignal > 0 && <View style={[styles.countPill, { backgroundColor: color.brandSoft, borderRadius: radius.pill }]}>
          <Text style={[type.caption, native.tabularNumbers, { color: color.brandInk, fontWeight: "700" }]}>
            {copy.enRoute(withSignal)}
          </Text>
        </View>}
      </View>

      {/* Interactive map canvas */}
      <View
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          if (w > 120 && Math.abs(w - canvasWidth) > 2) setCanvasWidth(w);
        }}
        style={[
          styles.mapViewport,
          {
            height: canvasHeight,
            borderRadius: radius.input,
            borderColor: color.separator,
            backgroundColor: scheme === "dark" ? "#0A1B15" : "#ECF4F0",
          },
        ]}
      >
        {/* Layer 1: Real Web Mercator OSM/CARTO street tiles (smoothly fade in when online) */}
        <View {...decorative} pointerEvents="none" style={StyleSheet.absoluteFill}>
          {tiles.map((tile) => (
            <Image
              key={tile.key}
              source={{ uri: tile.url }}
              onLoad={() => setLoadedTiles((prev) => (prev[tile.key] ? prev : { ...prev, [tile.key]: true }))}
              onError={() => setLoadedTiles((prev) => (prev[tile.key] === false ? prev : { ...prev, [tile.key]: false }))}
              style={{
                position: "absolute",
                left: tile.left,
                top: tile.top,
                width: tile.size + 1,
                height: tile.size + 1,
                opacity: loadedTiles[tile.key] ? 1 : 0,
              }}
            />
          ))}
        </View>

        {/* Layer 2: Beacon Neon Cartographic Vector Base (under tiles when offline) + Glowing Route Arcs */}
        {Platform.OS === "web" ? (
          <CartographicSvgLayer
            viewport={viewport}
            scheme={scheme}
            destination={destPt}
            travelers={live}
            tilesVisible={anyTileLoaded}
          />
        ) : (
          <NativeRouteLayer destination={destPt} travelers={live} scheme={scheme} />
        )}

        {/* Layer 3: Destination Job Site Pin */}
        {(() => {
          const destX = Math.max(18, Math.min(canvasWidth - 18, destPt.x));
          const destY = Math.max(18, Math.min(canvasHeight - 18, destPt.y));
          const hasTravelerBelow = positionedTravelers.some((t) => t.y > destY + 6);
          const placeAbove = destY > 52 && (destY > canvasHeight - 48 || hasTravelerBelow);
          const aboveLeftCrowded = placeAbove && positionedTravelers.some((t) => t.y < destY && t.x < destX + 12 && Math.abs(t.y - (destY - 34)) < 38);
          const labelLeft = Math.max(8, Math.min(canvasWidth - 108, destX - (aboveLeftCrowded ? 16 : 42)));
          const labelTop = placeAbove ? destY - 44 : destY + 20;
          return (
            <>
              <View style={[styles.markerAnchor, { left: destX - 17, top: destY - 17 }]}>
                <View style={[styles.destPin, { backgroundColor: color.brand, borderColor: "#FFFFFF" }]}>
                  <Glyph mark="pin" size={16} color="#FFFFFF" />
                </View>
              </View>
              <View
                pointerEvents="none"
                style={[
                  styles.pinLabelPill,
                  {
                    left: labelLeft,
                    top: labelTop,
                    backgroundColor: color.surface,
                    borderColor: color.brand,
                  },
                ]}
              >
                <Text style={[styles.pinLabelText, { color: color.brandInk }]} numberOfLines={1}>
                  {map.destination.label}
                </Text>
              </View>
            </>
          );
        })()}

        {/* Layer 4: Traveler Markers */}
        {positionedTravelers.map((t) => {
          const crew = t.marker.role === "crew";
          const dimmed = t.step === "lost";
          const pinSize = crew ? 36 : 32;
          const x = Math.max(20, Math.min(canvasWidth - 20, t.x));
          const y = Math.max(20, Math.min(canvasHeight - 20, t.y));
          const shortName = t.marker.isViewer ? copy.you : t.marker.label.split(/\s+/)[0] || t.marker.initials;
          const tagTop = Math.max(6, Math.min(canvasHeight - 26, y < 46 ? y + pinSize / 2 + 4 : y - pinSize / 2 - 24));
          const tagLeft = Math.max(8, Math.min(canvasWidth - 144, x - 58));

          return (
            <Glide key={`${view}/${t.marker.id}`} x={x} y={y} reduced={reducedMotion}>
              <View
                style={[
                  styles.travelerPin,
                  {
                    left: -pinSize / 2,
                    top: -pinSize / 2,
                    width: pinSize,
                    height: pinSize,
                    borderRadius: pinSize / 2,
                    backgroundColor: t.badgeBg,
                    borderColor: t.badgeRing,
                    borderWidth: crew ? 2.5 : 2,
                  },
                ]}
              >
                {crew ? <Glyph mark="van" size={16} color="#FFFFFF" /> : <Text style={[styles.initialsText, { color: "#FFFFFF" }]}>{t.marker.initials}</Text>}
              </View>
              <View
                style={[
                  styles.travelerTag,
                  {
                    left: tagLeft - x,
                    top: tagTop - y,
                    backgroundColor: crew && !dimmed ? "#091D17" : color.surface,
                    borderColor: t.step !== "live" ? color.separator : crew ? "#D8FA3A" : t.stroke,
                  },
                ]}
              >
                <Text style={[styles.pinLabelText, { color: dimmed ? color.muted : crew ? "#FFFFFF" : color.ink }]} numberOfLines={1}>
                  {shortName}
                </Text>
              </View>
            </Glide>
          );
        })}

        {/* Layer 5: Floating Zoom / Recenter Controls */}
        <View style={styles.controlsStack}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.zoomIn}
            hitSlop={6}
            onPress={() => setZoomDelta((z) => Math.min(2, z + 1))}
            style={({ pressed }) => [
              styles.mapCtrlBtn,
              {
                backgroundColor: pressed ? color.brandSoft : color.surface,
                borderColor: color.separator,
              },
            ]}
          >
            <Text style={[styles.ctrlSymbol, { color: color.ink }]}>+</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.zoomOut}
            hitSlop={6}
            onPress={() => setZoomDelta((z) => Math.max(-2, z - 1))}
            style={({ pressed }) => [
              styles.mapCtrlBtn,
              {
                backgroundColor: pressed ? color.brandSoft : color.surface,
                borderColor: color.separator,
              },
            ]}
          >
            <Text style={[styles.ctrlSymbol, { color: color.ink }]}>−</Text>
          </Pressable>
          {zoomDelta !== 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copy.recenter}
              hitSlop={6}
              onPress={() => setZoomDelta(0)}
              style={({ pressed }) => [
                styles.mapCtrlBtn,
                {
                  backgroundColor: pressed ? color.brandSoft : color.brand,
                  borderColor: color.brand,
                },
              ]}
            >
              <Glyph mark="refresh" size={14} color={color.onBrand} />
            </Pressable>
          )}
        </View>

        {/* Attribution micro-pill */}
        {anyTileLoaded && <View
          pointerEvents="none"
          style={[
            styles.attributionPill,
            {
              backgroundColor: scheme === "dark" ? "rgba(11,19,40,0.82)" : "rgba(255,255,255,0.86)",
            },
          ]}
        >
          <Text style={[styles.attributionText, { color: color.muted }]}>{copy.attribution}</Text>
        </View>}
      </View>

      {/* Traveler estimate, age and distance */}
      <View style={[styles.legendList, { gap: space.grid[2] }]}>
        {map.travelers.map((marker) => {
          const step = livePointStep(marker.updatedAt, now);
          const estimate = step === "expired" ? undefined : estimates?.[marker.id];
          const dot = travelerColors(marker.role, step, scheme === "dark");
          return (
            <View
              key={marker.id}
              style={[
                styles.legendRow,
                {
                  backgroundColor: color.subtle,
                  borderRadius: radius.input,
                  paddingHorizontal: space.grid[3],
                  paddingVertical: space.grid[2],
                },
              ]}
            >
              <View style={[styles.legendDot, { backgroundColor: dot.badgeBg, borderColor: dot.badgeRing }]} />
              <View style={styles.legendCopy}>
                <Text style={[type.supporting, { color: color.ink, fontWeight: "600" }]}>{marker.label}</Text>
                <Text style={[type.caption, { color: color.muted }]}>{marker.isViewer ? copy.you : copy[marker.role]}</Text>
              </View>
              <View
                style={[
                  styles.ageChip,
                  {
                    backgroundColor: step === "live" ? color.successSoft : step === "late" ? color.attentionSoft : color.surface,
                    borderRadius: radius.pill,
                  },
                ]}
              >
                <Text
                  style={[
                    type.caption,
                    native.tabularNumbers,
                    { color: step === "live" ? color.successInk : step === "late" ? color.attentionInk : color.ink, fontWeight: "700" },
                  ]}
                >
                  {step === "live" ? copy.live
                    : step === "late" ? copy.updatedAgo(livePointMinutes(marker.updatedAt, now))
                      : step === "lost" ? copy.noSignalSince(marker.updatedAt) : copy.notShared}
                </Text>
              </View>
              {(estimate || step === "live") && (
                <View style={styles.legendArrival}>
                  {estimate && <Text style={[type.label, native.tabularNumbers, { color: color.ink }]}>{copy.estimate(estimate)}</Text>}
                  {estimate && mayArriveLater(marker, map.destination, estimate.endsAt, now) && (
                    <Text style={[type.supporting, { color: color.attentionInk, fontWeight: "600" }]}>{copy.mayArriveLater}</Text>
                  )}
                  {step === "live" && (
                    <Text style={[type.supporting, native.tabularNumbers, { color: color.muted }]}>
                      {copy.distance(roundDistance(haversineMeters(marker, map.destination)))}
                    </Text>
                  )}
                </View>
              )}
            </View>
          );
        })}
      </View>

      {/* 2-Way Opt-In Footer */}
      {onToggleShare ? (
        <View style={[styles.footerSection, { borderTopColor: color.separator, paddingTop: space.grid[3], gap: space.grid[2] }]}>
          <View style={styles.shareBar}>
            {isSharing && live.some(({ marker }) => marker.isViewer) ? (
              <View style={[styles.sharingStatusPill, { backgroundColor: color.successSoft, borderRadius: radius.pill }]}>
                <View style={[styles.statusDot, { backgroundColor: color.successInk }]} />
                <Text style={[type.caption, { color: color.successInk, fontWeight: "700" }]}>{copy.sharing}</Text>
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => onToggleShare(!isSharing)}
              style={({ pressed }) => [
                styles.shareButton,
                {
                  backgroundColor: isSharing
                    ? pressed
                      ? color.separator
                      : color.criticalSoft
                    : pressed
                      ? color.brandPressed
                      : color.brand,
                  borderRadius: radius.pill,
                  opacity: busy ? 0.65 : 1,
                },
              ]}
            >
              <Glyph mark={isSharing ? "close" : "radio"} size={14} color={isSharing ? color.criticalInk : color.onBrand} />
              <Text style={[type.caption, { color: isSharing ? color.criticalInk : color.onBrand, fontWeight: "700" }]}>
                {isSharing ? copy.stop : copy.share}
              </Text>
            </Pressable>
          </View>
          <Text style={[type.caption, { color: color.muted }]}>{copy.privacyNote}</Text>
          {error ? <Text style={[type.caption, { color: color.criticalInk }]}>{error}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    boxShadow: "0 6px 20px rgba(9, 29, 23, 0.06)",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  liveBeaconBadge: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  liveDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  mapViewport: {
    position: "relative",
    overflow: "hidden",
    borderWidth: 1,
  },
  markerAnchor: {
    position: "absolute",
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  destPin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2.5,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 4px 12px rgba(15, 94, 69, 0.36)",
  },
  pinLabelPill: {
    position: "absolute",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 104,
    boxShadow: "0 2px 6px rgba(9, 29, 23, 0.12)",
  },
  pinLabelText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "700",
  },
  travelerPin: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 4px 12px rgba(9, 29, 23, 0.34)",
  },
  initialsText: {
    fontSize: 11,
    lineHeight: 13,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  travelerTag: {
    position: "absolute",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 146,
    boxShadow: "0 3px 8px rgba(9, 29, 23, 0.20)",
  },
  controlsStack: {
    position: "absolute",
    top: 10,
    end: 10,
    gap: 6,
  },
  mapCtrlBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 2px 6px rgba(9, 29, 23, 0.14)",
  },
  ctrlSymbol: {
    fontSize: 17,
    lineHeight: 19,
    fontWeight: "700",
  },
  attributionPill: {
    position: "absolute",
    bottom: 8,
    start: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  attributionText: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: "500",
  },
  legendList: {
    flexDirection: "column",
  },
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 10,
    rowGap: 6,
  },
  legendDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  legendCopy: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 110,
    minWidth: 0,
  },
  legendArrival: {
    flexBasis: "100%",
    gap: 2,
  },
  ageChip: {
    flexShrink: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  footerSection: {
    borderTopWidth: 1,
  },
  shareBar: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  // The privacy note is a paragraph, so it sits under the action at full card width instead of beside it.
  inviteBar: {
    alignItems: "stretch",
  },
  inviteButton: {
    alignSelf: "flex-start",
    flexShrink: 0,
    maxWidth: "100%",
  },
  sharingStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  shareButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 36,
  },
});
