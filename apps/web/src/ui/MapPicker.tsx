import {
  MAP_PICKER_WORLD_VIEW,
  MAP_PICKER_ZOOM_RANGE,
  buildSlippyTileGrid,
  mapViewportAt,
  panMapViewport,
  projectToViewport,
  unprojectFromViewport,
  zoomMapViewportAround as zoomAround,
  type GeoCoords,
  type MapPickerProps,
  type MapViewport,
  type SlippyTile,
} from "@plannearby/domain";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Button } from "./controls";
import { Glyph } from "./glyph";
import { MAP_TILE_URLS, useMapScheme } from "./map-tiles";

const PIN_ZOOM = 17;
// A press that travels less than this is a tap that drops the pin, not a drag.
const TAP_SLOP = 6;
const KEY_PAN = 80;

type Point = { x: number; y: number };
type Gesture = { start: Point; moved: boolean; multi: boolean; pinch: { distance: number; mid: Point } | null };

export type MapView = { center: GeoCoords; zoom: number };

type MapPickerWebProps = Omit<MapPickerProps, "labels"> & {
  labels: MapPickerProps["labels"] & { keys: string; notLoaded: string; retry: string };
  /** Where the map opens while the place has no pin; the whole world when nothing is known. */
  startView?: MapView;
  /** The written address, to compare with the map. */
  address?: string | null;
  /** What can be done next, beside dropping the pin. */
  actions?: ReactNode;
};

const clampZoom = (zoom: number) => Math.min(MAP_PICKER_ZOOM_RANGE.max, Math.max(MAP_PICKER_ZOOM_RANGE.min, zoom));

/** How much of the map the given tiles cover, from 0 to 1. */
function coverage(tiles: readonly SlippyTile[], { width, height }: MapViewport) {
  const span = (start: number, size: number, limit: number) => Math.max(0, Math.min(limit, start + size) - Math.max(0, start));
  return tiles.reduce((area, tile) => area + span(tile.left, tile.size, width) * span(tile.top, tile.size, height), 0) / (width * height);
}

export function MapPicker({ value, initialCenter, startView, address, actions, onChange, disabled = false, labels }: MapPickerWebProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const hintId = useId();
  const keysId = useId();
  const [size, setSize] = useState({ width: 520, height: 320 });
  const [view, setView] = useState<MapView>(() => {
    const center = value ?? initialCenter;
    return center ? { center, zoom: PIN_ZOOM } : startView ?? MAP_PICKER_WORLD_VIEW;
  });
  const [dragging, setDragging] = useState(false);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const viewport = useMemo(() => mapViewportAt(view.center, view.zoom, size.width, size.height), [view, size]);
  const tileUrl = MAP_TILE_URLS[useMapScheme()];
  const tiles = useMemo(() => buildSlippyTileGrid(viewport, tileUrl), [viewport, tileUrl]);
  const [tileStates, setTileStates] = useState<Record<string, "loaded" | "failed">>({});
  const settle = (url: string, state: "loaded" | "failed") => setTileStates(previous => previous[url] === state ? previous : { ...previous, [url]: state });
  // Gaps at the edge leave enough to recognise a building by; a mostly empty map does not, so it takes no pin.
  const readable = coverage(tiles.filter(tile => tileStates[tile.url] === "loaded"), viewport) >= 0.5;
  const unloadable = coverage(tiles.filter(tile => tileStates[tile.url] === "failed"), viewport) > 0.5;
  const [attempt, setAttempt] = useState(0);
  // Kept until the map shows again, so moving a failed map does not make the message blink.
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    if (readable) setBroken(false);
    else if (unloadable) setBroken(true);
  }, [readable, unloadable]);
  function retry() {
    setTileStates({});
    setBroken(false);
    setAttempt(count => count + 1);
    // The button disappears with the message.
    stageRef.current?.focus({ preventScroll: true });
  }
  const pin = value ? projectToViewport(value, viewport) : null;

  function update(change: (viewport: MapViewport) => MapViewport) {
    setView(current => {
      const next = change(mapViewportAt(current.center, current.zoom, sizeRef.current.width, sizeRef.current.height));
      return { center: next.center, zoom: next.zoom };
    });
  }

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(entries => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      const next = { width: Math.round(box.width), height: Math.round(box.height) };
      if (next.width > 120 && next.height > 120) setSize(previous =>
        Math.abs(previous.width - next.width) > 2 || Math.abs(previous.height - next.height) > 2 ? next : previous);
    });
    observer?.observe(el);
    // React registers wheel listeners as passive, and the page must not scroll while the map zooms.
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const rect = el!.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const step = event.deltaMode === 1 ? 0.05 : event.ctrlKey ? 0.01 : 0.002;
      update(viewport => zoomAround(viewport, clampZoom(viewport.zoom - event.deltaY * step), point));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { observer?.disconnect(); el.removeEventListener("wheel", wheel); };
  }, []);

  function local(event: MouseEvent<HTMLDivElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  function pinchOf(): { distance: number; mid: Point } | null {
    const [a, b] = [...pointers.current.values()];
    if (!a || !b) return null;
    return { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const point = local(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, point);
    if (pointers.current.size === 1) gesture.current = { start: point, moved: false, multi: false, pinch: null };
    else if (gesture.current) { gesture.current.multi = true; gesture.current.pinch = pinchOf(); }
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const last = pointers.current.get(event.pointerId);
    const current = gesture.current;
    if (!last || !current) return;
    const point = local(event);
    pointers.current.set(event.pointerId, point);
    if (current.multi) {
      const next = pinchOf();
      const previous = current.pinch;
      current.pinch = next;
      if (!next || !previous) return;
      update(viewport => {
        const zoomed = zoomAround(viewport, clampZoom(viewport.zoom + Math.log2(next.distance / previous.distance)), previous.mid);
        return panMapViewport(zoomed, next.mid.x - previous.mid.x, next.mid.y - previous.mid.y);
      });
      return;
    }
    if (!current.moved && Math.hypot(point.x - current.start.x, point.y - current.start.y) < TAP_SLOP) return;
    if (!current.moved) { current.moved = true; setDragging(true); }
    update(viewport => panMapViewport(viewport, point.x - last.x, point.y - last.y));
  }
  function up(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return;
    const current = gesture.current;
    if (pointers.current.size > 0) {
      if (current) current.pinch = pinchOf();
      return;
    }
    gesture.current = null;
    setDragging(false);
    if (event.type === "pointerup" && current && !current.moved && !current.multi && !disabled && readable) onChange(unprojectFromViewport(local(event), viewport));
  }
  function dropAtCentre() {
    if (!disabled && readable) onChange(unprojectFromViewport({ x: viewport.width / 2, y: viewport.height / 2 }, viewport));
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    const step = event.shiftKey ? KEY_PAN * 3 : KEY_PAN;
    switch (event.key) {
      case "ArrowLeft": update(viewport => panMapViewport(viewport, step, 0)); break;
      case "ArrowRight": update(viewport => panMapViewport(viewport, -step, 0)); break;
      case "ArrowUp": update(viewport => panMapViewport(viewport, 0, step)); break;
      case "ArrowDown": update(viewport => panMapViewport(viewport, 0, -step)); break;
      case "+": case "=": zoomBy(1); break;
      case "-": case "_": zoomBy(-1); break;
      case "Enter": case " ": dropAtCentre(); break;
      default: return;
    }
    event.preventDefault();
  }
  function zoomBy(delta: number) {
    setView(current => ({ center: current.center, zoom: clampZoom(Math.round(current.zoom) + delta) }));
  }
  // The first click of a double-click has already dropped the pin on the same spot, so zooming in keeps it in view.
  function zoomInAt(event: MouseEvent<HTMLDivElement>) {
    const point = local(event);
    update(viewport => zoomAround(viewport, clampZoom(Math.round(viewport.zoom) + 1), point));
  }

  return (
    <section className="bb-card bb-map-picker" aria-labelledby={titleId}>
      <div className="bb-map-heading">
        <h2 id={titleId} className="text-section-title">{labels.title}</h2>
        {address && <p className="bb-map-address" dir="auto">{address}</p>}
        <p id={hintId} className="text-supporting text-muted">{labels.hint}</p>
      </div>
      <div
        ref={stageRef}
        className="bb-map-stage"
        role="application"
        aria-label={labels.title}
        aria-describedby={`${hintId} ${keysId}`}
        tabIndex={0}
        data-dragging={dragging || undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={key}
        onDoubleClick={zoomInAt}
      >
        <div key={`${tileUrl}:${attempt}`} className="bb-map-tiles" aria-hidden="true">
          {tiles.map(tile => (
            <img
              key={tile.key}
              src={tile.url}
              alt=""
              decoding="async"
              // Override document Referrer-Policy: same-origin so CARTO host-restricted keys receive the origin without path leakage.
              referrerPolicy="strict-origin"
              draggable={false}
              className="bb-map-tile"
              onLoad={() => settle(tile.url, "loaded")}
              onError={() => settle(tile.url, "failed")}
              style={{ visibility: tileStates[tile.url] === "failed" ? "hidden" : undefined, left: `${tile.left}px`, top: `${tile.top}px`, width: `${tile.size + 1}px`, height: `${tile.size + 1}px` }}
            />
          ))}
        </div>
        <span className="bb-map-crosshair" aria-hidden="true" />
        {pin && (
          <div className="bb-map-dest-pin" style={{ left: `${pin.x}px`, top: `${pin.y}px` }}>
            <span className="bb-map-dest-dot" aria-hidden="true"><Glyph name="pin" /></span>
          </div>
        )}
        <div className="bb-map-controls" onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
          <button type="button" className="bb-map-ctrl" aria-label={labels.zoomIn} disabled={view.zoom >= MAP_PICKER_ZOOM_RANGE.max} onClick={() => zoomBy(1)}>+</button>
          <button type="button" className="bb-map-ctrl" aria-label={labels.zoomOut} disabled={view.zoom <= MAP_PICKER_ZOOM_RANGE.min} onClick={() => zoomBy(-1)}>−</button>
        </div>
        <span className="bb-map-attribution">{labels.attribution}</span>
        {broken && <div className="bb-map-failure" onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
          <p role="alert" className="text-label">{labels.notLoaded}</p>
          <Button variant="secondary" onClick={retry}>{labels.retry}</Button>
        </div>}
      </div>
      <p id={keysId} className="bb-map-keys text-supporting text-muted">{labels.keys}</p>
      <div className="bb-card-footer">
        <Button variant="secondary" disabled={disabled} aria-disabled={!readable} onClick={dropAtCentre}>{labels.dropHere}</Button>
        {actions}
      </div>
    </section>
  );
}
