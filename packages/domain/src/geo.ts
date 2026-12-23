export interface GeoCoords {
  latitude: number;
  longitude: number;
}

export interface MapViewport {
  center: GeoCoords;
  zoom: number;
  width: number;
  height: number;
  centerWorldX: number;
  centerWorldY: number;
}

export interface SlippyTile {
  key: string;
  z: number;
  x: number;
  y: number;
  url: string;
  left: number;
  top: number;
  size: number;
}

const CARTO_TILE_TEMPLATES = {
  light: "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png",
  dark: "https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
} as const;

export function cartoBasemapTileUrls(apiKey: string | undefined): { readonly light: string; readonly dark: string } {
  const trimmed = apiKey?.trim();
  if (!trimmed) return CARTO_TILE_TEMPLATES;
  const query = `?key=${encodeURIComponent(trimmed)}`;
  return {
    light: `${CARTO_TILE_TEMPLATES.light}${query}`,
    dark: `${CARTO_TILE_TEMPLATES.dark}${query}`,
  };
}

export const EARTH_RADIUS_METERS = 6_371_000;
const MAX_MERCATOR_LAT = 85.05112878;
const TILE_SIZE = 256;

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;
const clampLat = (lat: number) => Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));

/** Great-circle distance in meters between two WGS84 points. */
export function haversineMeters(a: GeoCoords, b: GeoCoords): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface UnitSpherePoint {
  x: number;
  y: number;
  z: number;
}

// Unit vectors keep radius predicates continuous at the antimeridian and usable without SQL trig functions.
export function unitSpherePoint({ latitude, longitude }: GeoCoords): UnitSpherePoint {
  const lat = toRad(latitude);
  const lon = toRad(longitude);
  const parallel = Math.cos(lat);
  return { x: parallel * Math.cos(lon), y: parallel * Math.sin(lon), z: Math.sin(lat) };
}

export function squaredChordForMeters(meters: number): number {
  return 4 * Math.sin(meters / (2 * EARTH_RADIUS_METERS)) ** 2;
}

export function metersForSquaredChord(chordSquared: number): number {
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(chordSquared) / 2));
}

/** Compass bearing in degrees [0, 360) from start toward destination. */
export function bearingDegrees(from: GeoCoords, to: GeoCoords): number {
  const lat1 = toRad(from.latitude);
  const lat2 = toRad(to.latitude);
  const dLng = toRad(to.longitude - from.longitude);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** A straight-line distance, no finer than it deserves. Every language writes the number in its own way. */
export function roundDistance(meters: number): { value: number; unit: "m" | "km" } {
  if (meters < 975) return { value: Math.max(50, Math.round(meters / 50) * 50), unit: "m" };
  const km = meters / 1000;
  return { value: km < 9.95 ? Math.round(km * 10) / 10 : Math.round(km), unit: "km" };
}

const lateAfterMs = 90_000;
const lostAfterMs = 5 * 60_000;
const expiredAfterMs = 15 * 60_000;

/** How far a shared point can be trusted. Only a `live` one may look as if it is moving. */
export type LivePointStep = "live" | "late" | "lost" | "expired";

/** Both times are server time. */
export function livePointStep(updatedAt: number, now: number): LivePointStep {
  const age = now - updatedAt;
  return age < lateAfterMs ? "live" : age < lostAfterMs ? "late" : age < expiredAfterMs ? "lost" : "expired";
}

export function livePointMinutes(updatedAt: number, now: number): number {
  return Math.floor((now - updatedAt) / 60_000);
}

/** When the step, or the minutes shown with a late point, change next. */
export function nextLivePointChange(updatedAt: number, now: number): number | null {
  switch (livePointStep(updatedAt, now)) {
    case "live": return updatedAt + lateAfterMs;
    case "late": return updatedAt + (livePointMinutes(updatedAt, now) + 1) * 60_000;
    case "lost": return updatedAt + expiredAfterMs;
    case "expired": return null;
  }
}

/** Whether even 60 km/h in a straight line from the last point would miss the estimate. */
export function mayArriveLater(point: GeoCoords & { updatedAt: number }, destination: GeoCoords, arriveBy: number, now: number): boolean {
  const msPerMeter = 60;
  return Math.max(now, point.updatedAt + haversineMeters(point, destination) * msPerMeter) > arriveBy;
}

/** Exact Web Mercator (EPSG:3857) projection to world pixels at a given zoom level. */
export function latLngToWorldPixel(coords: GeoCoords, zoom: number, tileSize = TILE_SIZE): { x: number; y: number } {
  const scale = tileSize * 2 ** zoom;
  const latRad = toRad(clampLat(coords.latitude));
  const x = ((coords.longitude + 180) / 360) * scale;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * scale;
  return { x, y };
}

/** Fit a viewport cleanly around destination and all active travelers with padding. */
export function fitMapViewport(
  points: readonly GeoCoords[],
  width: number,
  height: number,
  options?: { padding?: number; minZoom?: number; maxZoom?: number },
): MapViewport {
  const safeW = Math.max(120, width);
  const safeH = Math.max(120, height);
  const padding = options?.padding ?? 52;
  const minZoom = options?.minZoom ?? 10;
  const maxZoom = options?.maxZoom ?? 16;

  if (points.length === 0) {
    const { center, zoom } = MAP_PICKER_WORLD_VIEW;
    const world = latLngToWorldPixel(center, zoom);
    return { center, zoom, width: safeW, height: safeH, centerWorldX: world.x, centerWorldY: world.y };
  }

  let minLat = points[0]!.latitude;
  let maxLat = points[0]!.latitude;
  let minLng = points[0]!.longitude;
  let maxLng = points[0]!.longitude;
  for (const p of points) {
    if (p.latitude < minLat) minLat = p.latitude;
    if (p.latitude > maxLat) maxLat = p.latitude;
    if (p.longitude < minLng) minLng = p.longitude;
    if (p.longitude > maxLng) maxLng = p.longitude;
  }

  const center: GeoCoords = {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
  };

  let fitZoom = maxZoom - 1;
  if (points.length > 1 && (maxLat - minLat > 1e-5 || maxLng - minLng > 1e-5)) {
    const usableW = Math.max(48, safeW - padding * 2);
    const usableH = Math.max(48, safeH - padding * 2);
    const nw = latLngToWorldPixel({ latitude: maxLat, longitude: minLng }, 0);
    const se = latLngToWorldPixel({ latitude: minLat, longitude: maxLng }, 0);
    const spanX = Math.max(1e-6, Math.abs(se.x - nw.x));
    const spanY = Math.max(1e-6, Math.abs(se.y - nw.y));
    const zoomX = Math.log2(usableW / spanX);
    const zoomY = Math.log2(usableH / spanY);
    fitZoom = Math.floor(Math.min(zoomX, zoomY));
  }

  const zoom = Math.max(minZoom, Math.min(maxZoom, fitZoom));
  const centerWorld = latLngToWorldPixel(center, zoom);
  return {
    center,
    zoom,
    width: safeW,
    height: safeH,
    centerWorldX: centerWorld.x,
    centerWorldY: centerWorld.y,
  };
}

const mapEdge = 30;

/** Keeps the map still while everything on it stays clear of the edge, and fits it again once something does not. */
export function followMapViewport(
  previous: MapViewport | null, points: readonly GeoCoords[], width: number, height: number, padding: number,
): MapViewport {
  if (previous && previous.width === width && previous.height === height && points.every((point) => {
    const { x, y } = projectToViewport(point, previous);
    return x >= mapEdge && x <= width - mapEdge && y >= mapEdge && y <= height - mapEdge;
  })) return previous;
  const next = fitMapViewport(points, width, height, { padding, minZoom: MAP_PICKER_ZOOM_RANGE.min });
  return previous && previous.zoom === next.zoom && previous.width === next.width && previous.height === next.height
    && previous.centerWorldX === next.centerWorldX && previous.centerWorldY === next.centerWorldY ? previous : next;
}

/** Project a geographic coordinate into local viewport pixel coordinates. */
export function projectToViewport(coords: GeoCoords, viewport: MapViewport): { x: number; y: number } {
  const world = latLngToWorldPixel(coords, viewport.zoom);
  return {
    x: viewport.width / 2 + (world.x - viewport.centerWorldX),
    y: viewport.height / 2 + (world.y - viewport.centerWorldY),
  };
}

/** Viewport of the given size centred on a coordinate. */
export function mapViewportAt(center: GeoCoords, zoom: number, width: number, height: number): MapViewport {
  const world = latLngToWorldPixel(center, zoom);
  return { center, zoom, width, height, centerWorldX: world.x, centerWorldY: world.y };
}

/** Inverse of `projectToViewport`. */
export function unprojectFromViewport(point: { x: number; y: number }, viewport: MapViewport): GeoCoords {
  const scale = TILE_SIZE * 2 ** viewport.zoom;
  const worldX = viewport.centerWorldX + point.x - viewport.width / 2;
  const worldY = viewport.centerWorldY + point.y - viewport.height / 2;
  const longitude = (((worldX / scale) * 360 - 180 + 540) % 360) - 180;
  const latitude = clampLat(toDeg(Math.atan(Math.sinh(Math.PI * (1 - (2 * worldY) / scale)))));
  return { latitude, longitude };
}

/** Moves the map content by (dx, dy) pixels, as a drag gesture does. */
export function panMapViewport(viewport: MapViewport, dx: number, dy: number): MapViewport {
  const center = unprojectFromViewport({ x: viewport.width / 2 - dx, y: viewport.height / 2 - dy }, viewport);
  return mapViewportAt(center, viewport.zoom, viewport.width, viewport.height);
}

/** Zooms while keeping the map point under `point` at the same screen position, as wheel, pinch and double-tap do. */
export function zoomMapViewportAround(viewport: MapViewport, zoom: number, point: { x: number; y: number }): MapViewport {
  const anchor = unprojectFromViewport(point, viewport);
  return panMapViewport(mapViewportAt(anchor, zoom, viewport.width, viewport.height), point.x - viewport.width / 2, point.y - viewport.height / 2);
}

/** Zoom range every pin picker allows: from the whole world down to a single building. */
export const MAP_PICKER_ZOOM_RANGE = { min: 2, max: 19 } as const;
/** Where a pin picker opens when the place has no pin: the whole world, no country or region favoured. */
export const MAP_PICKER_WORLD_VIEW = { center: { latitude: 20, longitude: 0 }, zoom: MAP_PICKER_ZOOM_RANGE.min } as const;

export interface MapPickerProps {
  /** The dropped pin; null until the first drop. */
  value: GeoCoords | null;
  /** The place's existing pin; null opens a fixed default view. */
  initialCenter: GeoCoords | null;
  /** Fires only on a drop gesture; the host owns the value. */
  onChange(pin: GeoCoords): void;
  disabled?: boolean;
  labels: { title: string; hint: string; zoomIn: string; zoomOut: string; dropHere: string; attribution: string };
}

/** Build the minimal set of Web Mercator raster street tiles covering the viewport. */
export function buildSlippyTileGrid(viewport: MapViewport, tileUrlTemplate: string): SlippyTile[] {
  const z = Math.max(0, Math.min(18, Math.round(viewport.zoom)));
  const scaleFactor = 2 ** (viewport.zoom - z);
  const renderedTileSize = TILE_SIZE * scaleFactor;
  const maxTileIndex = 2 ** z;

  const worldCenterAtZ = latLngToWorldPixel(viewport.center, z);
  const halfW = viewport.width / 2 / scaleFactor;
  const halfH = viewport.height / 2 / scaleFactor;

  const minTileX = Math.floor((worldCenterAtZ.x - halfW) / TILE_SIZE);
  const maxTileX = Math.floor((worldCenterAtZ.x + halfW) / TILE_SIZE);
  const minTileY = Math.max(0, Math.floor((worldCenterAtZ.y - halfH) / TILE_SIZE));
  const maxTileY = Math.min(maxTileIndex - 1, Math.floor((worldCenterAtZ.y + halfH) / TILE_SIZE));

  const tiles: SlippyTile[] = [];
  for (let ty = minTileY; ty <= maxTileY; ty++) {
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const wrappedX = ((tx % maxTileIndex) + maxTileIndex) % maxTileIndex;
      const left = viewport.width / 2 + (tx * TILE_SIZE - worldCenterAtZ.x) * scaleFactor;
      const top = viewport.height / 2 + (ty * TILE_SIZE - worldCenterAtZ.y) * scaleFactor;
      const url = tileUrlTemplate
        .replace("{z}", String(z))
        .replace("{x}", String(wrappedX))
        .replace("{y}", String(ty));
      tiles.push({
        key: `${z}/${tx}/${ty}`,
        z,
        x: wrappedX,
        y: ty,
        url,
        left,
        top,
        size: renderedTileSize,
      });
    }
  }
  return tiles;
}
