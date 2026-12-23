import type { ArrivalMap, LivePosition } from "@plannearby/api-contract";

/** `now` is server time: the phone's own clock may be wrong, and the age of a point must not depend on it. */
export type LiveMapView = { readonly map: ArrivalMap | null; readonly now: number };

type TripWindow = { readonly opensAt: number; readonly closesAt: number };

const rereadEveryMs = 60_000;
/** Longer delays overflow and would fire at once. */
const maxTimerMs = 2 ** 31 - 1;

/**
 * One visit's arrival map: the last read, moved on by position frames.
 * `nextChange` tells when a point's shown age changes next, so that time passes on the map while no frame arrives.
 * The trip window given to `adopt` does the same for whatever else the screen decides by `now`, and no point is shown once it closes.
 */
export function createLiveMap(visitId: string | null, { reread, nextChange }: {
  reread: () => void;
  nextChange: (updatedAt: number, now: number) => number | null;
}) {
  let ahead = 0;
  let readAt = 0;
  let rereadAt = -Infinity;
  let trip: TripWindow | null = null;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const frames = new Map<string, LivePosition>();
  const listeners = new Set<() => void>();
  const serverNow = () => Date.now() + ahead;
  let view: LiveMapView = { map: null, now: serverNow() };

  function publish(map: ArrivalMap | null) {
    const now = serverNow();
    const over = trip !== null && now >= trip.closesAt;
    if (over) frames.clear();
    view = { map: over ? null : map, now };
    clearTimeout(timer);
    if (running) {
      let next = Infinity;
      for (const at of trip ? [trip.opensAt, trip.closesAt] : []) if (at > now) next = Math.min(next, at);
      for (const { updatedAt } of view.map?.travelers ?? []) next = Math.min(next, nextChange(updatedAt, now) ?? Infinity);
      if (next !== Infinity) timer = setTimeout(() => publish(view.map), Math.min(maxTimerMs, Math.max(0, next - now)));
    }
    for (const listener of listeners) listener();
  }

  function moved(map: ArrivalMap): ArrivalMap {
    if (!frames.size) return map;
    return { ...map, travelers: map.travelers.map((marker) => {
      const frame = frames.get(marker.id);
      if (!frame || frame.updatedAt <= marker.updatedAt) return marker;
      const { latitude, longitude, heading, accuracyMeters, updatedAt, expiresAt } = frame;
      return { ...marker, latitude, longitude, heading, accuracyMeters, updatedAt, expiresAt };
    }) };
  }

  return {
    /** Takes over a finished read. */
    adopt(map: ArrivalMap | null, serverTime: number, tripWindow: TripWindow | null = null) {
      trip = tripWindow;
      ahead = serverTime - Date.now();
      readAt = serverTime;
      // The read already knew these, and may have left one out because its sender has stopped.
      for (const [id, { updatedAt }] of frames) if (updatedAt <= serverTime) frames.delete(id);
      publish(map && moved(map));
    },
    receive(frame: LivePosition) {
      if (frame.visitId !== visitId || frame.updatedAt <= readAt) return;
      const { map } = view;
      const marker = map?.travelers.find(({ id }) => id === frame.travelerId);
      if (map && marker) {
        if (frame.updatedAt <= marker.updatedAt) return;
        ahead = Math.max(ahead, frame.updatedAt - Date.now());
        frames.set(frame.travelerId, frame);
        publish(moved(map));
        return;
      }
      // A frame can arrive after the news that its sender stopped, so only a read may put a marker on the map.
      if (Math.abs(Date.now() - rereadAt) >= rereadEveryMs) {
        rereadAt = Date.now();
        reread();
      }
    },
    clear() {
      frames.clear();
      readAt = 0;
      trip = null;
      if (view.map) publish(null);
    },
    /** Lets time pass while someone is looking. Returns the stop. */
    run() {
      running = true;
      publish(view.map);
      return () => {
        running = false;
        clearTimeout(timer);
      };
    },
    snapshot: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
