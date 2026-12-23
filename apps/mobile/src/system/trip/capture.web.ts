import type { TripCapture } from "./controller";

type Position = { coords: { latitude: number; longitude: number; heading: number | null; accuracy: number }; timestamp: number };
type PositionError = { code: number };
interface Geolocation {
  getCurrentPosition: (success: (position: Position) => void, error: (error: PositionError) => void, options?: { timeout?: number; maximumAge?: number }) => void;
  watchPosition: (success: (position: Position) => void, error: (error: PositionError) => void, options?: { enableHighAccuracy?: boolean }) => number;
  clearWatch: (id: number) => void;
}

const permissionDenied = 1;
const browser = globalThis as typeof globalThis & { navigator?: { geolocation?: Geolocation } };

/** Positions arrive only while the tab is visible. */
export const capture: TripCapture = {
  request: () => new Promise((resolve) => {
    const geolocation = browser.navigator?.geolocation;
    if (!geolocation) { resolve(false); return; }
    geolocation.getCurrentPosition(() => resolve(true), ({ code }) => resolve(code !== permissionDenied), { timeout: 15_000, maximumAge: 60_000 });
  }),
  async watch(onFix, onEnd) {
    const geolocation = browser.navigator?.geolocation;
    if (!geolocation) return null;
    const id = geolocation.watchPosition(({ coords, timestamp }) => onFix({
      latitude: coords.latitude, longitude: coords.longitude, accuracyMeters: coords.accuracy, at: timestamp,
      heading: coords.heading !== null && Number.isFinite(coords.heading) ? coords.heading : null,
    }), ({ code }) => { if (code === permissionDenied) onEnd("refused"); }, { enableHighAccuracy: true });
    return () => geolocation.clearWatch(id);
  },
};
