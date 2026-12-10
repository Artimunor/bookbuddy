import {
  MAP_PICKER_WORLD_VIEW, MAP_PICKER_ZOOM_RANGE, buildSlippyTileGrid, mapViewportAt, panMapViewport,
  projectToViewport, unprojectFromViewport, zoomMapViewportAround, type MapPickerProps, type MapViewport,
} from "@plannearby/domain";
import { useMemo, useRef, useState } from "react";
import { Image, PanResponder, StyleSheet, View } from "react-native";
import { useBeaconTheme } from "../theme";
import { MAP_TILE_URLS } from "../map-tiles";
import { Button } from "./actions";
import { Copy } from "./shared";

// Without a pin the picker opens on the shared world view; no device location is used because the
// location permission promises arrival sharing only.
const PIN_ZOOM = 16;
const HEIGHT = 280;
const TAP_SLOP = 8;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP = 24;

type Point = { x: number; y: number };
type Gesture = Point & {
  originX: number; originY: number; dx: number; dy: number; moved: boolean; multi: boolean;
  pinch: (Point & { distance: number }) | null;
};

const clampZoom = (zoom: number) => Math.min(MAP_PICKER_ZOOM_RANGE.max, Math.max(MAP_PICKER_ZOOM_RANGE.min, zoom));

export function MapPicker({ value, initialCenter, onChange, disabled = false, labels }: MapPickerProps) {
  const { color, radius, scheme, space } = useBeaconTheme();
  const [viewport, setViewport] = useState<MapViewport | null>(null);
  const live = useRef({ viewport, disabled, onChange });
  live.current = { viewport, disabled, onChange };
  const gesture = useRef<Gesture | null>(null);
  const lastTap = useRef<Point & { at: number } | null>(null);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !!live.current.viewport,
    onMoveShouldSetPanResponder: () => !!live.current.viewport,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (event) => {
      const { locationX, locationY, pageX, pageY } = event.nativeEvent;
      gesture.current = {
        x: locationX, y: locationY, originX: pageX - locationX, originY: pageY - locationY,
        dx: 0, dy: 0, moved: false, multi: false, pinch: null,
      };
    },
    onPanResponderMove: (event, state) => {
      const current = gesture.current;
      if (!current) return;
      const [a, b] = event.nativeEvent.touches;
      if (a && b) {
        // Page coordinates stay valid for both fingers; location coordinates are relative to whichever view each touch hit.
        const next = {
          distance: Math.max(1, Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY)),
          x: (a.pageX + b.pageX) / 2 - current.originX, y: (a.pageY + b.pageY) / 2 - current.originY,
        };
        const previous = current.pinch;
        current.pinch = next;
        current.multi = true;
        current.moved = true;
        if (previous) setViewport(view => view && panMapViewport(
          zoomMapViewportAround(view, clampZoom(view.zoom + Math.log2(next.distance / previous.distance)), previous),
          next.x - previous.x, next.y - previous.y,
        ));
        return;
      }
      // After a pinch the remaining finger's centroid jumps, so the gesture ends as a pinch.
      if (current.multi) return;
      if (!current.moved && Math.hypot(state.dx, state.dy) < TAP_SLOP) return;
      current.moved = true;
      const dx = state.dx - current.dx;
      const dy = state.dy - current.dy;
      current.dx = state.dx;
      current.dy = state.dy;
      setViewport(view => view && panMapViewport(view, dx, dy));
    },
    onPanResponderRelease: () => {
      const current = gesture.current;
      gesture.current = null;
      if (!current || current.moved) return;
      const now = Date.now();
      const previous = lastTap.current;
      if (previous && now - previous.at < DOUBLE_TAP_MS && Math.hypot(current.x - previous.x, current.y - previous.y) < DOUBLE_TAP_SLOP) {
        // The first tap already dropped the pin here, so zooming in keeps it in view.
        lastTap.current = null;
        setViewport(view => view && zoomMapViewportAround(view, clampZoom(Math.round(view.zoom) + 1), current));
        return;
      }
      lastTap.current = { at: now, x: current.x, y: current.y };
      const view = live.current.viewport;
      if (view && !live.current.disabled) live.current.onChange(unprojectFromViewport(current, view));
    },
    onPanResponderTerminate: () => { gesture.current = null; },
  }), []);
  const tiles = useMemo(() => viewport ? buildSlippyTileGrid(viewport, MAP_TILE_URLS[scheme]) : [], [viewport, scheme]);
  const pin = viewport && value ? projectToViewport(value, viewport) : null;
  const zoom = (delta: number) => {
    if (!viewport) return;
    setViewport(mapViewportAt(viewport.center, clampZoom(Math.round(viewport.zoom) + delta), viewport.width, viewport.height));
  };
  return <View style={{ gap: space.grid[2] }}>
    <Copy variant="sectionTitle" accessibilityRole="header">{labels.title}</Copy>
    <Copy variant="supporting" style={{ color: color.muted }}>{labels.hint}</Copy>
    <View accessibilityLabel={labels.hint}
      onLayout={(event) => {
        const width = Math.round(event.nativeEvent.layout.width);
        if (width <= 0 || viewport?.width === width) return;
        setViewport(viewport ? mapViewportAt(viewport.center, viewport.zoom, width, HEIGHT)
          : initialCenter ? mapViewportAt(initialCenter, PIN_ZOOM, width, HEIGHT)
          : mapViewportAt(MAP_PICKER_WORLD_VIEW.center, MAP_PICKER_WORLD_VIEW.zoom, width, HEIGHT));
      }}
      style={{ height: HEIGHT, overflow: "hidden", borderRadius: radius.input, borderWidth: 1, borderColor: color.separator, backgroundColor: color.subtle }}
      {...responder.panHandlers}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {tiles.map(tile => <Image key={tile.key} source={{ uri: tile.url }}
          style={{ position: "absolute", left: tile.left, top: tile.top, width: tile.size + 1, height: tile.size + 1 }} />)}
        {pin && <View style={{ position: "absolute", left: pin.x - 9, top: pin.y - 9, width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: color.surface, backgroundColor: color.brandInk }} />}
        <View style={{ position: "absolute", right: 4, bottom: 4, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: color.surface }}>
          <Copy variant="caption" style={{ color: color.muted }}>{labels.attribution}</Copy>
        </View>
      </View>
    </View>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.grid[2] }}>
      <Button variant="neutral" glyph="+" label={labels.zoomIn} onPress={() => zoom(1)} disabled={!viewport || viewport.zoom >= MAP_PICKER_ZOOM_RANGE.max} />
      <Button variant="neutral" glyph="−" label={labels.zoomOut} onPress={() => zoom(-1)} disabled={!viewport || viewport.zoom <= MAP_PICKER_ZOOM_RANGE.min} />
      <Button variant="quiet" label={labels.dropHere} disabled={!viewport || disabled} onPress={() => { if (viewport) onChange(viewport.center); }} />
    </View>
  </View>;
}
