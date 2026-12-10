import type { ArrivalMap, LiveTravelerMarker } from "@plannearby/api-contract";
import { native } from "@plannearby/design-tokens";
import {
  buildSlippyTileGrid,
  estimateEtaMinutes,
  fitMapViewport,
  formatDistance,
  haversineMeters,
  projectToViewport,
  type MapViewport,
} from "@plannearby/domain";
import { memo, useMemo, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useBeaconTheme } from "../theme";
import { MAP_TILE_URLS } from "../map-tiles";
import { decorative, Glyph } from "./parts";

export interface LiveArrivalMapCopy {
  title?: string;
  enRouteLabel?: (count: number) => string;
  youLabel?: string;
  crewBadge?: string;
  workerBadge?: string;
  customerBadge?: string;
  sharePrompt?: string;
  shareAction?: string;
  sharingLabel?: string;
  stopAction?: string;
  privacyNote?: string;
  zoomInLabel?: string;
  zoomOutLabel?: string;
  recenterLabel?: string;
  mapAttribution?: string;
  vectorAttribution?: string;
  etaApprox?: (minutes: number) => string;
}

export interface LiveArrivalMapProps {
  map: ArrivalMap | null | undefined;
  /** Optional site title when no one is sharing yet and we show the opt-in card. */
  placeLabel?: string;
  /** Render a slimmer map height (e.g. on overview cards). */
  compact?: boolean;
  /** Override tile server URL (e.g. self-hosted Cloudflare R2 tiles). */
  tileUrlTemplate?: string;
  /** Controlled sharing state when viewer triggers 2-way sharing locally. */
  sharing?: boolean;
  /** Loading / acquiring GPS fix indicator. */
  busy?: boolean;
  /** Optional geolocation error message. */
  error?: string | null;
  /** Provide to show the 2-way opt-in toggle ("Share my location" / "Stop"). */
  onToggleShare?: (nextSharing: boolean) => void;
  copy?: LiveArrivalMapCopy;
}

interface PositionedTraveler {
  marker: LiveTravelerMarker;
  x: number;
  y: number;
  meters: number;
  distanceLabel: string;
  etaMinutes: number;
  stroke: string;
  glow: string;
  badgeBg: string;
  badgeRing: string;
  badgeFg: string;
  dotColor: string;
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

export const LiveArrivalMap = memo(function LiveArrivalMap({
  map,
  placeLabel,
  compact = false,
  tileUrlTemplate,
  sharing,
  busy = false,
  error = null,
  onToggleShare,
  copy,
}: LiveArrivalMapProps) {
  const { scheme, color, type, space, radius, shadow, lighting } = useBeaconTheme();
  const [canvasWidth, setCanvasWidth] = useState(332);
  const [zoomDelta, setZoomDelta] = useState(0);
  const [loadedTiles, setLoadedTiles] = useState<Record<string, boolean>>({});
  const canvasHeight = compact ? 186 : 236;

  const isSharing = sharing ?? map?.viewerSharing ?? false;
  const activeTileTemplate = tileUrlTemplate ?? MAP_TILE_URLS[scheme];

  const allPoints = useMemo(() => {
    if (!map) return [];
    return [
      { latitude: map.destination.latitude, longitude: map.destination.longitude },
      ...map.travelers.map((t) => ({ latitude: t.latitude, longitude: t.longitude })),
    ];
  }, [map]);

  const viewport = useMemo(
    () => fitMapViewport(allPoints, canvasWidth, canvasHeight, { padding: compact ? 42 : 52, zoomDelta }),
    [allPoints, canvasWidth, canvasHeight, compact, zoomDelta],
  );

  const tiles = useMemo(
    () => (map ? buildSlippyTileGrid(viewport, activeTileTemplate) : []),
    [map, viewport, activeTileTemplate],
  );

  const anyTileLoaded = useMemo(
    () => tiles.some((tile) => loadedTiles[tile.key]),
    [tiles, loadedTiles],
  );

  const destPt = useMemo(
    () => (map ? projectToViewport(map.destination, viewport) : { x: canvasWidth / 2, y: canvasHeight / 2 }),
    [map, viewport, canvasWidth, canvasHeight],
  );

  const positionedTravelers = useMemo<PositionedTraveler[]>(() => {
    if (!map) return [];
    return map.travelers.map((marker) => {
      const pt = projectToViewport(marker, viewport);
      const meters = haversineMeters(marker, map.destination);
      const distanceLabel = formatDistance(meters);
      const etaMinutes = estimateEtaMinutes(meters);

      if (marker.role === "crew") {
        return {
          marker,
          x: pt.x,
          y: pt.y,
          meters,
          distanceLabel,
          etaMinutes,
          stroke: scheme === "dark" ? "#D8FA3A" : "#0F5E45",
          glow: scheme === "dark" ? "rgba(216,250,58,0.24)" : "rgba(15,94,69,0.22)",
          badgeBg: "#091D17",
          badgeRing: "#D8FA3A",
          badgeFg: "#FFFFFF",
          dotColor: "#0F5E45",
        };
      }
      if (marker.role === "customer") {
        return {
          marker,
          x: pt.x,
          y: pt.y,
          meters,
          distanceLabel,
          etaMinutes,
          stroke: "#C8402C",
          glow: "rgba(200,64,44,0.22)",
          badgeBg: "#C8402C",
          badgeRing: "#FFFFFF",
          badgeFg: "#FFFFFF",
          dotColor: "#C8402C",
        };
      }
      return {
        marker,
        x: pt.x,
        y: pt.y,
        meters,
        distanceLabel,
        etaMinutes,
        stroke: "#0E6B7D",
        glow: "rgba(14,107,125,0.20)",
        badgeBg: "#0E6B7D",
        badgeRing: "#FFFFFF",
        badgeFg: "#FFFFFF",
        dotColor: "#0E6B7D",
      };
    });
  }, [map, viewport, scheme]);

  const labels = {
    title: copy?.title ?? "Live arrival map",
    enRouteLabel: copy?.enRouteLabel ?? ((n: number) => `${n} en route`),
    youLabel: copy?.youLabel ?? "You",
    crewBadge: copy?.crewBadge ?? "Crew",
    workerBadge: copy?.workerBadge ?? "Worker",
    customerBadge: copy?.customerBadge ?? "Customer",
    sharePrompt: copy?.sharePrompt ?? `Heading to ${placeLabel ?? map?.destination.label ?? "the site"}? Share your live arrival location.`,
    shareAction: copy?.shareAction ?? "Share my location",
    sharingLabel: copy?.sharingLabel ?? "Sharing live",
    stopAction: copy?.stopAction ?? "Stop",
    privacyNote: copy?.privacyNote ?? "Opt-in only · Auto-stops on arrival · No route history saved",
    zoomInLabel: copy?.zoomInLabel ?? "Zoom in",
    zoomOutLabel: copy?.zoomOutLabel ?? "Zoom out",
    recenterLabel: copy?.recenterLabel ?? "Recenter map",
    mapAttribution: copy?.mapAttribution ?? "© OpenStreetMap contributors · © CARTO",
    vectorAttribution: copy?.vectorAttribution ?? "Beacon live map",
    etaApprox: copy?.etaApprox ?? ((m: number) => `~${m} min`),
  };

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
            <Text style={[type.label, { color: color.ink }]}>{labels.title}</Text>
            <Text style={[type.supporting, { color: color.muted }]}>{labels.sharePrompt}</Text>
          </View>
        </View>
        <View style={styles.shareBar}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => onToggleShare(!isSharing)}
            style={({ pressed }) => [
              styles.shareButton,
              {
                backgroundColor: isSharing ? color.criticalSoft : pressed ? color.brandPressed : color.brand,
                borderRadius: radius.pill,
                opacity: busy ? 0.65 : 1,
              },
            ]}
          >
            <Glyph mark={isSharing ? "close" : "radio"} size={15} color={isSharing ? color.criticalInk : color.onBrand} />
            <Text style={[type.label, { color: isSharing ? color.criticalInk : color.onBrand }]}>
              {isSharing ? labels.stopAction : labels.shareAction}
            </Text>
          </Pressable>
          <Text style={[type.caption, { color: color.muted, flex: 1 }]}>{labels.privacyNote}</Text>
        </View>
        {error ? <Text style={[type.caption, { color: color.criticalInk }]}>{error}</Text> : null}
      </View>
    );
  }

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
          <View style={[styles.liveDot, { backgroundColor: color.live }]} />
        </View>
        <View style={styles.headerCopy}>
          <Text style={[type.label, { color: color.ink }]}>{labels.title}</Text>
          <Text style={[type.caption, { color: color.muted }]} numberOfLines={1}>
            {map.destination.label}
          </Text>
        </View>
        <View style={[styles.countPill, { backgroundColor: color.brandSoft, borderRadius: radius.pill }]}>
          <Text style={[type.caption, native.tabularNumbers, { color: color.brandInk, fontWeight: "700" }]}>
            {labels.enRouteLabel(positionedTravelers.length)}
          </Text>
        </View>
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
            travelers={positionedTravelers}
            tilesVisible={anyTileLoaded}
          />
        ) : (
          <NativeRouteLayer destination={destPt} travelers={positionedTravelers} scheme={scheme} />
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

        {/* Layer 4: Live Opted-In Traveler Markers */}
        {positionedTravelers.map((t) => {
          const pinSize = t.marker.role === "crew" ? 36 : 32;
          const clampedX = Math.max(20, Math.min(canvasWidth - 20, t.x));
          const clampedY = Math.max(20, Math.min(canvasHeight - 20, t.y));
          const shortName = t.marker.isViewer
            ? labels.youLabel
            : t.marker.label.split(/\s+/)[0] || t.marker.initials;
          const tagTop = clampedY < 46 ? clampedY + pinSize / 2 + 4 : clampedY - pinSize / 2 - 24;
          const tagLeft = Math.max(8, Math.min(canvasWidth - 144, clampedX - 58));

          return (
            <View key={t.marker.id} pointerEvents="none" style={StyleSheet.absoluteFill}>
              <View
                style={[
                  styles.travelerPin,
                  {
                    left: clampedX - pinSize / 2,
                    top: clampedY - pinSize / 2,
                    width: pinSize,
                    height: pinSize,
                    borderRadius: pinSize / 2,
                    backgroundColor: t.badgeBg,
                    borderColor: t.badgeRing,
                    borderWidth: t.marker.role === "crew" ? 2.5 : 2,
                  },
                ]}
              >
                {t.marker.role === "crew" ? (
                  <Glyph mark="van" size={16} color={t.badgeFg} />
                ) : (
                  <Text style={[styles.initialsText, { color: t.badgeFg }]}>{t.marker.initials}</Text>
                )}
              </View>
              <View
                style={[
                  styles.travelerTag,
                  {
                    left: tagLeft,
                    top: Math.max(6, Math.min(canvasHeight - 26, tagTop)),
                    backgroundColor: t.marker.role === "crew" ? "#091D17" : color.surface,
                    borderColor: t.marker.role === "crew" ? "#D8FA3A" : t.stroke,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.pinLabelText,
                    native.tabularNumbers,
                    { color: t.marker.role === "crew" ? "#FFFFFF" : color.ink },
                  ]}
                  numberOfLines={1}
                >
                  {`${shortName} · ${t.distanceLabel}`}
                </Text>
              </View>
            </View>
          );
        })}

        {/* Layer 5: Floating Zoom / Recenter Controls */}
        <View style={styles.controlsStack}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={labels.zoomInLabel}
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
            accessibilityLabel={labels.zoomOutLabel}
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
              accessibilityLabel={labels.recenterLabel}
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
        <View
          pointerEvents="none"
          style={[
            styles.attributionPill,
            {
              backgroundColor: scheme === "dark" ? "rgba(11,19,40,0.82)" : "rgba(255,255,255,0.86)",
            },
          ]}
        >
          <Text style={[styles.attributionText, { color: color.muted }]}>
            {anyTileLoaded ? labels.mapAttribution : labels.vectorAttribution}
          </Text>
        </View>
      </View>

      {/* Traveler distance & ETA strip */}
      <View style={[styles.legendList, { gap: space.grid[2] }]}>
        {positionedTravelers.map((t) => {
          const roleText = t.marker.isViewer
            ? labels.youLabel
            : t.marker.role === "crew"
              ? labels.crewBadge
              : t.marker.role === "customer"
                ? labels.customerBadge
                : labels.workerBadge;
          return (
            <View
              key={t.marker.id}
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
              <View style={[styles.legendDot, { backgroundColor: t.badgeBg, borderColor: t.badgeRing }]} />
              <View style={styles.legendCopy}>
                <Text style={[type.supporting, { color: color.ink, fontWeight: "600" }]} numberOfLines={1}>
                  {t.marker.isViewer ? `${t.marker.label} (${labels.youLabel})` : t.marker.label}
                </Text>
                <Text style={[type.caption, { color: color.muted }]}>{roleText}</Text>
              </View>
              <View
                style={[
                  styles.etaChip,
                  {
                    backgroundColor: t.marker.role === "crew" ? color.brandSoft : t.marker.role === "customer" ? color.criticalSoft : color.infoSoft,
                    borderRadius: radius.pill,
                  },
                ]}
              >
                <Text
                  style={[
                    type.caption,
                    native.tabularNumbers,
                    {
                      color: t.marker.role === "crew" ? color.brandInk : t.marker.role === "customer" ? color.criticalInk : color.infoInk,
                      fontWeight: "700",
                    },
                  ]}
                >
                  {`${t.distanceLabel} · ${labels.etaApprox(t.etaMinutes)}`}
                </Text>
              </View>
            </View>
          );
        })}
      </View>

      {/* 2-Way Opt-In Footer */}
      {onToggleShare ? (
        <View style={[styles.footerSection, { borderTopColor: color.separator, paddingTop: space.grid[3], gap: space.grid[2] }]}>
          <View style={styles.shareBar}>
            {isSharing ? (
              <View style={[styles.sharingStatusPill, { backgroundColor: color.successSoft, borderRadius: radius.pill }]}>
                <View style={[styles.statusDot, { backgroundColor: color.successInk }]} />
                <Text style={[type.caption, { color: color.successInk, fontWeight: "700" }]}>{labels.sharingLabel}</Text>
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
                {isSharing ? labels.stopAction : labels.shareAction}
              </Text>
            </Pressable>
          </View>
          <Text style={[type.caption, { color: color.muted }]}>{labels.privacyNote}</Text>
          {error ? <Text style={[type.caption, { color: color.criticalInk }]}>{error}</Text> : null}
        </View>
      ) : null}
    </View>
  );
});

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
    alignItems: "center",
    gap: 10,
  },
  legendDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  legendCopy: {
    flex: 1,
    minWidth: 0,
  },
  etaChip: {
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
