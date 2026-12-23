import type { ArrivalMap, LiveTravelerMarker } from "@plannearby/api-contract";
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
import { useCallback, useMemo, useState } from "react";
import { Glyph } from "./glyph";
import { MAP_TILE_URLS, useMapScheme } from "./map-tiles";

export interface WebLiveArrivalMapCopy {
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

export interface ArrivalEstimate { startsAt: number; endsAt: number }

export interface WebLiveArrivalMapProps {
  map: ArrivalMap | null | undefined;
  /** Server time: it decides how old each point is. */
  now: number;
  /** The estimates published to this viewer, by marker. */
  estimates?: Readonly<Record<string, ArrivalEstimate | undefined>>;
  tileUrlTemplate?: string;
  sharing?: boolean;
  busy?: boolean;
  error?: string | null;
  onToggleShare?: (nextSharing: boolean) => void;
  copy: WebLiveArrivalMapCopy;
}

interface PositionedTraveler {
  marker: LiveTravelerMarker;
  step: LivePointStep;
  x: number;
  y: number;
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
  now,
  estimates,
  tileUrlTemplate,
  sharing,
  busy = false,
  error = null,
  onToggleShare,
  copy,
}: WebLiveArrivalMapProps) {
  const [size, setSize] = useState({ width: 520, height: 248 });
  const [zoomDelta, setZoomDelta] = useState(0);
  const [fitted, setFitted] = useState<MapViewport | null>(null);
  const [loadedTiles, setLoadedTiles] = useState<Record<string, boolean>>({});
  const isSharing = sharing ?? map?.viewerSharing ?? false;

  // The stage mounts only once somebody shares, so it is measured when it appears.
  const stageRef = useCallback((el: HTMLDivElement | null) => {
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

  const shown = map ? map.travelers.filter(({ updatedAt }) => livePointStep(updatedAt, now) !== "expired") : [];
  const fit = map ? followMapViewport(fitted, [map.destination, ...shown], size.width, size.height, 54) : fitted;
  if (fit !== fitted) setFitted(fit);
  const viewport = useMemo(() => {
    const base = fit ?? followMapViewport(null, [], size.width, size.height, 54);
    const zoom = Math.max(MAP_PICKER_ZOOM_RANGE.min, Math.min(MAP_PICKER_ZOOM_RANGE.max, base.zoom + zoomDelta));
    return zoom === base.zoom ? base : mapViewportAt(base.center, zoom, base.width, base.height);
  }, [fit, size.width, size.height, zoomDelta]);

  const tiles = useMemo(
    () => (fit ? buildSlippyTileGrid(viewport, tileTemplate) : []),
    [fit, viewport, tileTemplate],
  );

  const anyTileLoaded = useMemo(() => tiles.some((t) => loadedTiles[t.key]), [tiles, loadedTiles]);

  const positioned = shown.map((marker): PositionedTraveler => ({
    marker,
    step: livePointStep(marker.updatedAt, now),
    ...projectToViewport(marker, viewport),
    stroke: marker.role === "crew" ? (isDark ? "#D8FA3A" : "#0F5E45") : marker.role === "customer" ? "#C8402C" : "#0E6B7D",
    glow: marker.role === "crew" ? (isDark ? "rgba(216,250,58,0.24)" : "rgba(15,94,69,0.22)")
      : marker.role === "customer" ? "rgba(200,64,44,0.22)" : "rgba(14,107,125,0.20)",
  }));

  if (!map || map.travelers.length === 0) {
    if (!onToggleShare) return null;
    return (
      <section className="bb-card bb-arrival-map" aria-label={copy.title}>
        <div className="bb-map-header">
          <span className="bb-map-beacon" aria-hidden="true"><Glyph name="pin" /></span>
          <div className="bb-map-heading">
            <h3 className="text-label text-ink">{copy.title}</h3>
            <p className="text-supporting text-muted">{copy.sharePrompt}</p>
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
            <span>{isSharing ? copy.stop : copy.share}</span>
          </button>
          <p className="text-caption text-muted">{copy.privacyNote}</p>
        </div>
        {error ? <p className="text-caption text-critical-ink" role="alert">{error}</p> : null}
      </section>
    );
  }

  const { width: w, height: h, centerWorldX, centerWorldY } = viewport;
  const destPt = projectToViewport(map.destination, viewport);
  const anyLive = positioned.some(({ step }) => step === "live");
  // A grey or silent marker is not someone known to be on the way, so only a point under five minutes old is counted.
  const withSignal = positioned.filter(({ step }) => step === "live" || step === "late").length;
  const ownLive = positioned.some(({ marker, step }) => marker.isViewer && step === "live");
  // A new view replaces its markers. Within one view a moved marker glides.
  const view = `${viewport.zoom}/${centerWorldX}/${centerWorldY}/${w}`;
  const ox = -(((centerWorldX % 72) + 72) % 72);
  const oy = -(((centerWorldY % 72) + 72) % 72);

  return (
    <section className="bb-card bb-arrival-map" aria-label={copy.title}>
      <div className="bb-map-header">
        <span className="bb-map-live-pill" data-live={anyLive} aria-hidden="true"><span className="bb-map-live-dot" /></span>
        <div className="bb-map-heading">
          <h3 className="text-label text-ink">{copy.title}</h3>
          <p className="text-caption text-muted">{map.destination.label}</p>
        </div>
        {withSignal > 0 && <span className="bb-badge bb-tone" data-tone="info">{copy.enRoute(withSignal)}</span>}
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
          <g key={view}>{positioned.map((t, idx) => {
            if (t.step !== "live") return null;
            const ctrl = bezierControlPoint({ x: t.x, y: t.y }, destPt, idx);
            const d = `M ${t.x} ${t.y} Q ${ctrl.cx} ${ctrl.cy} ${destPt.x} ${destPt.y}`;
            return (
              <g key={t.marker.id}>
                <path className="bb-map-route" d={d} fill="none" stroke={t.glow} strokeWidth="9" strokeLinecap="round" />
                <path className="bb-map-route" d={d} fill="none" stroke={t.stroke} strokeWidth="3.5" strokeLinecap="round" strokeDasharray="7 5" />
              </g>
            );
          })}</g>
        </svg>

        {/* Destination pin */}
        {(() => {
          const dx = Math.max(18, Math.min(w - 18, destPt.x));
          const dy = Math.max(18, Math.min(h - 18, destPt.y));
          const crowded = (side: 1 | -1) => positioned.some((t) => Math.abs(t.x - dx) < 72 && (t.y - dy) * side > 0 && (t.y - dy) * side < 60);
          const labelAbove = dy > 52 && (dy > h - 48 || (crowded(1) && !crowded(-1)));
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
            ? copy.you
            : t.marker.label.split(/\s+/)[0] || t.marker.initials;
          const cx = Math.max(22, Math.min(w - 22, t.x));
          const cy = Math.max(22, Math.min(h - 22, t.y));
          const tagAbove = cy >= 44 && (cy < destPt.y || cy > h - 46);
          return (
            <div
              key={`${view}/${t.marker.id}`}
              className="bb-map-traveler"
              data-role={t.marker.role}
              data-step={t.step}
              data-tag-pos={tagAbove ? "above" : "below"}
              style={{ left: `${cx}px`, top: `${cy}px` }}
            >
              <span className="bb-map-traveler-badge" aria-hidden="true">
                {t.marker.role === "crew" ? <Glyph name="van" /> : t.marker.initials}
              </span>
              <span className="bb-map-traveler-tag">{shortName}</span>
            </div>
          );
        })}

        {/* Floating zoom controls */}
        <div className="bb-map-controls">
          <button
            type="button"
            className="bb-map-ctrl"
            aria-label={copy.zoomIn}
            onClick={() => setZoomDelta((z) => Math.min(2, z + 1))}
          >
            +
          </button>
          <button
            type="button"
            className="bb-map-ctrl"
            aria-label={copy.zoomOut}
            onClick={() => setZoomDelta((z) => Math.max(-2, z - 1))}
          >
            −
          </button>
          {zoomDelta !== 0 ? (
            <button
              type="button"
              className="bb-map-ctrl bb-map-ctrl--reset"
              aria-label={copy.recenter}
              onClick={() => setZoomDelta(0)}
            >
              ◎
            </button>
          ) : null}
        </div>

        {anyTileLoaded && <span className="bb-map-attribution">{copy.attribution}</span>}
      </div>

      <ul className="bb-map-legend">
        {map.travelers.map((marker) => {
          const step = livePointStep(marker.updatedAt, now);
          const estimate = step === "expired" ? undefined : estimates?.[marker.id];
          return (
            <li key={marker.id} className="bb-map-legend-row" data-role={marker.role} data-step={step}>
              <span className="bb-map-legend-dot" aria-hidden="true" />
              <div className="bb-map-legend-copy">
                <strong className="text-supporting text-ink">{marker.label}</strong>
                <span className="text-caption text-muted">{marker.isViewer ? copy.you : copy[marker.role]}</span>
              </div>
              <span className="bb-badge bb-tone bb-tabular" data-tone={step === "live" ? "success" : step === "late" ? "attention" : "neutral"}>
                {step === "live" ? copy.live
                  : step === "late" ? copy.updatedAgo(livePointMinutes(marker.updatedAt, now))
                    : step === "lost" ? copy.noSignalSince(marker.updatedAt) : copy.notShared}
              </span>
              {(estimate || step === "live") && (
                <div className="bb-map-legend-arrival">
                  {estimate && <p className="text-label text-ink bb-tabular">{copy.estimate(estimate)}</p>}
                  {estimate && mayArriveLater(marker, map.destination, estimate.endsAt, now) && (
                    <p className="bb-map-later text-supporting">{copy.mayArriveLater}</p>
                  )}
                  {step === "live" && (
                    <p className="text-supporting text-muted bb-tabular">{copy.distance(roundDistance(haversineMeters(marker, map.destination)))}</p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {/* 2-way customer opt-in footer */}
      {onToggleShare ? (
        <div className="bb-map-footer">
          <div className="bb-map-share-row">
            {isSharing && ownLive && !error ? (
              <span className="bb-badge bb-tone" data-tone="success">{copy.sharing}</span>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => onToggleShare(!isSharing)}
              className="bb-button bb-map-share-btn"
              data-variant={isSharing ? "secondary" : "primary"}
            >
              <Glyph name={isSharing ? "cancel" : "pin"} />
              <span>{isSharing ? copy.stop : copy.share}</span>
            </button>
          </div>
          <p className="text-caption text-muted">{copy.privacyNote}</p>
          {error ? <p className="text-caption text-critical-ink" role="alert">{error}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
