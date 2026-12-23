import type { TripCapture, TripNotice } from "./controller";

type Position = { coords: { latitude: number; longitude: number; heading: number | null; accuracy: number }; timestamp: number };
type PositionError = { code: number };
interface Geolocation {
  getCurrentPosition: (success: (position: Position) => void, error: (error: PositionError) => void, options?: { timeout?: number; maximumAge?: number }) => void;
  watchPosition: (success: (position: Position) => void, error: (error: PositionError) => void, options?: { enableHighAccuracy?: boolean }) => number;
  clearWatch: (id: number) => void;
}

const permissionDenied = 1;
const browser = globalThis as typeof globalThis & { navigator?: {
  geolocation?: Geolocation;
  permissions?: { query: (descriptor: { name: "geolocation" }) => Promise<{ state: "granted" | "denied" | "prompt" }> };
} };

/** A browser shows its own indicator. */
export function describeTrip(_notice: TripNotice) {}

/** Positions arrive only while the tab is visible. */
export const capture: TripCapture = {
  offScreen: () => "pauses",
  review: async () => {},
  request: () => new Promise((resolve) => {
    const geolocation = browser.navigator?.geolocation;
    if (!geolocation) { resolve(false); return; }
    geolocation.getCurrentPosition(() => resolve(true), ({ code }) => resolve(code !== permissionDenied), { timeout: 15_000, maximumAge: 60_000 });
  }),
  async access() {
    const permission = await browser.navigator?.permissions?.query({ name: "geolocation" });
    return permission?.state === "granted" ? "granted" : permission?.state === "denied" ? "refused" : "undecided";
  },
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
