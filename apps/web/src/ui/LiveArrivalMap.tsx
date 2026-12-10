import type { ArrivalMap, LiveTravelerMarker } from "@plannearby/api-contract";
import {
  buildSlippyTileGrid,
  estimateEtaMinutes,
  fitMapViewport,
  formatDistance,
  haversineMeters,
  projectToViewport,
} from "@plannearby/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { Glyph } from "./glyph";
import { MAP_TILE_URLS, useMapScheme } from "./map-tiles";

export interface WebLiveArrivalMapCopy {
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

export interface WebLiveArrivalMapProps {
  map: ArrivalMap | null | undefined;
  placeLabel?: string;
  tileUrlTemplate?: string;
  sharing?: boolean;
  busy?: boolean;
  error?: string | null;
  onToggleShare?: (nextSharing: boolean) => void;
  copy?: WebLiveArrivalMapCopy;
}

interface PositionedTraveler {
  marker: LiveTravelerMarker;
  x: number;
  y: number;
  distanceLabel: string;
  etaMinutes: number;
  stroke: string;
  glow: string;
}

function bezierControlPoint(from: { x: number; y: number }, to: { x: number; y: number }, index: number) {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const bend = Math.min(38, Math.max(16, len * 0.18)) * (index % 2 === 0 ? -1 : 1);
  return { cx: mx + (-dy / len) * bend, cy: my + (dx / len) * bend };
}

export function LiveArrivalMap({
  map,
  placeLabel,
  tileUrlTemplate,
  sharing,
  busy = false,
  error = null,
  onToggleShare,
  copy,
}: WebLiveArrivalMapProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 520, height: 248 });
  const [zoomDelta, setZoomDelta] = useState(0);
  const [loadedTiles, setLoadedTiles] = useState<Record<string, boolean>>({});
  const isSharing = sharing ?? map?.viewerSharing ?? false;

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0);
      if (w > 120) setSize((prev) => (Math.abs(prev.width - w) > 2 ? { width: w, height: prev.height } : prev));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const scheme = useMapScheme();
  const isDark = scheme === "dark";
  const tileTemplate = tileUrlTemplate ?? MAP_TILE_URLS[scheme];

  const points = useMemo(() => {
    if (!map) return [];
    return [
      { latitude: map.destination.latitude, longitude: map.destination.longitude },
      ...map.travelers.map((t) => ({ latitude: t.latitude, longitude: t.longitude })),
    ];
  }, [map]);

  const viewport = useMemo(
    () => fitMapViewport(points, size.width, size.height, { padding: 54, zoomDelta }),
    [points, size.width, size.height, zoomDelta],
  );

  const tiles = useMemo(
    () => (map ? buildSlippyTileGrid(viewport, tileTemplate) : []),
    [map, viewport, tileTemplate],
  );

  const anyTileLoaded = useMemo(() => tiles.some((t) => loadedTiles[t.key]), [tiles, loadedTiles]);

  const destPt = useMemo(
    () => (map ? projectToViewport(map.destination, viewport) : { x: size.width / 2, y: size.height / 2 }),
    [map, viewport, size.width, size.height],
  );

  const positioned = useMemo<PositionedTraveler[]>(() => {
    if (!map) return [];
    return map.travelers.map((marker) => {
      const pt = projectToViewport(marker, viewport);
      const meters = haversineMeters(marker, map.destination);
      const stroke =
        marker.role === "crew" ? (isDark ? "#D8FA3A" : "#0F5E45")
          : marker.role === "customer" ? "#C8402C" : "#0E6B7D";
      const glow =
        marker.role === "crew" ? (isDark ? "rgba(216,250,58,0.24)" : "rgba(15,94,69,0.22)")
          : marker.role === "customer" ? "rgba(200,64,44,0.22)" : "rgba(14,107,125,0.20)";
      return {
        marker,
        x: pt.x,
        y: pt.y,
        distanceLabel: formatDistance(meters),
        etaMinutes: estimateEtaMinutes(meters),
        stroke,
        glow,
      };
    });
  }, [map, viewport, isDark]);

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

  if (!map || map.travelers.length === 0) {
    if (!onToggleShare) return null;
    return (
      <section className="bb-card bb-arrival-map" aria-label={labels.title}>
        <div className="bb-map-header">
          <span className="bb-map-beacon" aria-hidden="true"><Glyph name="pin" /></span>
          <div className="bb-map-heading">
            <h3 className="text-label text-ink">{labels.title}</h3>
            <p className="text-supporting text-muted">{labels.sharePrompt}</p>
          </div>
        </div>
        <div className="bb-map-footer">
          <button
            type="button"
            disabled={busy}
            onClick={() => onToggleShare(!isSharing)}
            className={`bb-button bb-map-share-btn ${isSharing ? "bb-map-share-btn--stop" : ""}`}
            data-variant={isSharing ? "secondary" : "primary"}
          >
            <Glyph name={isSharing ? "cancel" : "pin"} />
            <span>{isSharing ? labels.stopAction : labels.shareAction}</span>
          </button>
          <p className="text-caption text-muted">{labels.privacyNote}</p>
        </div>
        {error ? <p className="text-caption text-critical-ink" role="alert">{error}</p> : null}
      </section>
    );
  }

  const { width: w, height: h, centerWorldX, centerWorldY } = viewport;
  const ox = -(((centerWorldX % 72) + 72) % 72);
  const oy = -(((centerWorldY % 72) + 72) % 72);

  return (
    <section className="bb-card bb-arrival-map" aria-label={labels.title}>
      <div className="bb-map-header">
        <span className="bb-map-live-pill" aria-hidden="true"><span className="bb-map-live-dot" /></span>
        <div className="bb-map-heading">
          <h3 className="text-label text-ink">{labels.title}</h3>
          <p className="text-caption text-muted">{map.destination.label}</p>
        </div>
        <span className="bb-badge bb-tone" data-tone="info">{labels.enRouteLabel(positioned.length)}</span>
      </div>

      <div ref={stageRef} className="bb-map-stage" style={{ height: `${size.height}px` }}>
        {/* Real Web Mercator OSM/CARTO street tiles */}
        <div className="bb-map-tiles" aria-hidden="true">
          {tiles.map((tile) => (
            <img
              key={tile.key}
              src={tile.url}
              alt=""
              loading="lazy"
              decoding="async"
              // Override document Referrer-Policy: same-origin so CARTO host-restricted keys receive the origin without path leakage.
              referrerPolicy="strict-origin"
              onLoad={() => setLoadedTiles((prev) => (prev[tile.key] ? prev : { ...prev, [tile.key]: true }))}
              onError={() => setLoadedTiles((prev) => (prev[tile.key] === false ? prev : { ...prev, [tile.key]: false }))}
              className="bb-map-tile"
              style={{
                left: `${tile.left}px`,
                top: `${tile.top}px`,
                width: `${tile.size + 1}px`,
                height: `${tile.size + 1}px`,
                opacity: loadedTiles[tile.key] ? 1 : 0,
              }}
            />
          ))}
        </div>

        {/* Beacon Neon Cartographic Vector Backdrop + Glowing Bezier Routes */}
        <svg className="bb-map-svg" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
          {!anyTileLoaded && (
            <g>
              <rect x="0" y="0" width={w} height={h} className="bb-map-land" />
              <path
                d={`M ${w * 0.78} 0 Q ${w * 0.72} ${h * 0.36} ${w * 0.85} ${h * 0.64} T ${w * 0.76} ${h} L ${w} ${h} L ${w} 0 Z`}
                className="bb-map-water"
              />
              <path
                d={`M ${w * 0.78} 0 Q ${w * 0.72} ${h * 0.36} ${w * 0.85} ${h * 0.64} T ${w * 0.76} ${h}`}
                fill="none"
                className="bb-map-shore"
                strokeWidth="2"
              />
              <path
                d={`M ${w * 0.06} ${h * 0.12} L ${w * 0.25} ${h * 0.08} L ${w * 0.28} ${h * 0.29} L ${w * 0.09} ${h * 0.32} Z`}
                className="bb-map-park"
              />
              <path
                d={`M ${w * 0.36} ${h * 0.68} L ${w * 0.61} ${h * 0.64} L ${w * 0.64} ${h * 0.89} L ${w * 0.38} ${h * 0.91} Z`}
                className="bb-map-park"
              />
              <rect x={w * 0.32} y={h * 0.14} width={w * 0.17} height={h * 0.16} rx="6" className="bb-map-block" />
              <rect x={w * 0.53} y={h * 0.18} width={w * 0.14} height={h * 0.18} rx="6" className="bb-map-block" />
              <rect x={w * 0.1} y={h * 0.44} width={w * 0.19} height={h * 0.22} rx="6" className="bb-map-block" />
              <rect x={w * 0.35} y={h * 0.38} width={w * 0.22} height={h * 0.18} rx="6" className="bb-map-block" />
              {Array.from({ length: Math.ceil(w / 72) + 2 }, (_, i) => (
                <line key={`vx-${i}`} x1={ox + i * 72} y1="0" x2={ox + i * 72} y2={h} className="bb-map-grid" />
              ))}
              {Array.from({ length: Math.ceil(h / 72) + 2 }, (_, i) => (
                <line key={`hy-${i}`} x1="0" y1={oy + i * 72} x2={w} y2={oy + i * 72} className="bb-map-grid" />
              ))}
              <path
                d={`M 0 ${h * 0.22} L ${w * 0.77} ${h * 0.28} M 0 ${h * 0.56} L ${w * 0.8} ${h * 0.52} M ${w * 0.27} 0 L ${w * 0.33} ${h} M ${w * 0.52} 0 L ${w * 0.48} ${h}`}
                fill="none"
                className="bb-map-minor-road"
              />
              <path
                d={`M -12 ${h * 0.78} Q ${w * 0.34} ${h * 0.62} ${w * 0.68} ${h * 0.34} T ${w * 0.84} -10`}
                fill="none"
                className="bb-map-major-casing"
              />
              <path
                d={`M -12 ${h * 0.78} Q ${w * 0.34} ${h * 0.62} ${w * 0.68} ${h * 0.34} T ${w * 0.84} -10`}
                fill="none"
                className="bb-map-major-road"
              />
              <path
                d={`M ${w * 0.12} -10 Q ${w * 0.24} ${h * 0.45} ${w * 0.64} ${h * 0.74} L ${w + 10} ${h * 0.86}`}
                fill="none"
                className="bb-map-major-casing"
              />
              <path
                d={`M ${w * 0.12} -10 Q ${w * 0.24} ${h * 0.45} ${w * 0.64} ${h * 0.74} L ${w + 10} ${h * 0.86}`}
                fill="none"
                className="bb-map-major-road"
              />
            </g>
          )}
          <circle cx={destPt.x} cy={destPt.y} r="32" className="bb-map-dest-halo-outer" />
          <circle cx={destPt.x} cy={destPt.y} r="20" className="bb-map-dest-halo-inner" />
          {positioned.map((t, idx) => {
            const ctrl = bezierControlPoint({ x: t.x, y: t.y }, destPt, idx);
            const d = `M ${t.x} ${t.y} Q ${ctrl.cx} ${ctrl.cy} ${destPt.x} ${destPt.y}`;
            return (
              <g key={t.marker.id}>
                <path d={d} fill="none" stroke={t.glow} strokeWidth="9" strokeLinecap="round" />
                <path d={d} fill="none" stroke={t.stroke} strokeWidth="3.5" strokeLinecap="round" strokeDasharray="7 5" />
              </g>
            );
          })}
        </svg>

        {/* Destination pin */}
        {(() => {
          const dx = Math.max(18, Math.min(w - 18, destPt.x));
          const dy = Math.max(18, Math.min(h - 18, destPt.y));
          const hasTravelerBelow = positioned.some((t) => t.y > dy + 6);
          const labelAbove = dy > 52 && (dy > h - 48 || hasTravelerBelow);
          return (
            <div
              className="bb-map-dest-pin"
              data-label-pos={labelAbove ? "above" : "below"}
              style={{ left: `${dx}px`, top: `${dy}px` }}
            >
              <span className="bb-map-dest-dot" aria-hidden="true"><Glyph name="pin" /></span>
              <span className="bb-map-dest-label">{map.destination.label}</span>
            </div>
          );
        })()}

        {/* Live traveler pins */}
        {positioned.map((t) => {
          const shortName = t.marker.isViewer
            ? labels.youLabel
            : t.marker.label.split(/\s+/)[0] || t.marker.initials;
          const cx = Math.max(22, Math.min(w - 22, t.x));
          const cy = Math.max(22, Math.min(h - 22, t.y));
          const tagAbove = cy >= 44 && (cy < destPt.y || cy > h - 46);
          return (
            <div
              key={t.marker.id}
              className="bb-map-traveler"
              data-role={t.marker.role}
              data-tag-pos={tagAbove ? "above" : "below"}
              style={{ left: `${cx}px`, top: `${cy}px` }}
            >
              <span className="bb-map-traveler-badge" aria-hidden="true">
                {t.marker.role === "crew" ? <Glyph name="van" /> : t.marker.initials}
              </span>
              <span className="bb-map-traveler-tag bb-tabular">
                {`${shortName} · ${t.distanceLabel}`}
              </span>
            </div>
          );
        })}

        {/* Floating zoom controls */}
        <div className="bb-map-controls" role="group" aria-label="Map zoom controls">
          <button
            type="button"
            className="bb-map-ctrl"
            aria-label={labels.zoomInLabel}
            onClick={() => setZoomDelta((z) => Math.min(2, z + 1))}
          >
            +
          </button>
          <button
            type="button"
            className="bb-map-ctrl"
            aria-label={labels.zoomOutLabel}
            onClick={() => setZoomDelta((z) => Math.max(-2, z - 1))}
          >
            −
          </button>
          {zoomDelta !== 0 ? (
            <button
              type="button"
              className="bb-map-ctrl bb-map-ctrl--reset"
              aria-label={labels.recenterLabel}
              onClick={() => setZoomDelta(0)}
            >
              ◎
            </button>
          ) : null}
        </div>

        <span className="bb-map-attribution">
          {anyTileLoaded ? labels.mapAttribution : labels.vectorAttribution}
        </span>
      </div>

      {/* Traveler ETA legend */}
      <ul className="bb-map-legend">
        {positioned.map((t) => {
          const roleLabel = t.marker.isViewer
            ? labels.youLabel
            : t.marker.role === "crew"
              ? labels.crewBadge
              : t.marker.role === "customer"
                ? labels.customerBadge
                : labels.workerBadge;
          return (
            <li key={t.marker.id} className="bb-map-legend-row" data-role={t.marker.role}>
              <span className="bb-map-legend-dot" aria-hidden="true" />
              <div className="bb-map-legend-copy">
                <strong className="text-supporting text-ink">
                  {t.marker.isViewer ? `${t.marker.label} (${labels.youLabel})` : t.marker.label}
                </strong>
                <span className="text-caption text-muted">{roleLabel}</span>
              </div>
              <span
                className="bb-badge bb-tone bb-tabular"
                data-tone={t.marker.role === "crew" ? "info" : t.marker.role === "customer" ? "critical" : "neutral"}
              >
                {`${t.distanceLabel} · ${labels.etaApprox(t.etaMinutes)}`}
              </span>
            </li>
          );
        })}
      </ul>

      {/* 2-way customer opt-in footer */}
      {onToggleShare ? (
        <div className="bb-map-footer">
          <div className="bb-map-share-row">
            {isSharing ? (
              <span className="bb-badge bb-tone" data-tone="success">{labels.sharingLabel}</span>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => onToggleShare(!isSharing)}
              className="bb-button bb-map-share-btn"
              data-variant={isSharing ? "secondary" : "primary"}
            >
              <Glyph name={isSharing ? "cancel" : "pin"} />
              <span>{isSharing ? labels.stopAction : labels.shareAction}</span>
            </button>
          </div>
          <p className="text-caption text-muted">{labels.privacyNote}</p>
          {error ? <p className="text-caption text-critical-ink" role="alert">{error}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
