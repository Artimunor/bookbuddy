import { shareVisitLocationRoute, stopVisitLocationRoute } from "@bookbuddy/api-contract";
import { haversineMeters, type GeoCoords } from "@bookbuddy/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApiAccess } from "./provider";

type GeolocationLike = {
  watchPosition: (
    success: (pos: { coords: { latitude: number; longitude: number; heading?: number | null; accuracy?: number | null } }) => void,
    error?: (err: { code?: number; message?: string }) => void,
    options?: { enableHighAccuracy?: boolean; maximumAge?: number; timeout?: number },
  ) => number;
  clearWatch: (id: number) => void;
};

const PING_INTERVAL_MS = 12_000;
const MIN_MOVE_METERS = 45;

function getGeolocation(): GeolocationLike | null {
  const nav = Reflect.get(globalThis, "navigator");
  if (!nav || typeof nav !== "object") return null;
  const geo = Reflect.get(nav, "geolocation");
  if (!geo || typeof geo !== "object" || typeof Reflect.get(geo, "watchPosition") !== "function") return null;
  return geo as GeolocationLike;
}

export function useLiveLocationSharing({
  visitId,
  serverSharing = false,
  permissionErrorText,
  onChanged,
}: {
  visitId: string | null | undefined;
  serverSharing?: boolean;
  permissionErrorText: string;
  onChanged?: () => void;
}) {
  const { client } = useApiAccess();
  const [sharing, setSharing] = useState(serverSharing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const lastPingRef = useRef<{ at: number; coords: GeoCoords } | null>(null);
  const activeVisitRef = useRef<string | null>(null);

  useEffect(() => {
    setSharing(serverSharing);
  }, [serverSharing]);

  const stopWatch = useCallback(() => {
    const geo = getGeolocation();
    if (geo && watchIdRef.current !== null) {
      geo.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    lastPingRef.current = null;
  }, []);

  const stop = useCallback(async () => {
    stopWatch();
    setSharing(false);
    setError(null);
    const id = visitId ?? activeVisitRef.current;
    activeVisitRef.current = null;
    if (!client || !id) return;
    setBusy(true);
    try {
      await client.request(stopVisitLocationRoute, { params: { id } });
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }, [client, onChanged, stopWatch, visitId]);

  const start = useCallback(async () => {
    if (!visitId || !client) return;
    const geo = getGeolocation();
    if (!geo) {
      setError(permissionErrorText);
      return;
    }
    stopWatch();
    setError(null);
    setBusy(true);
    activeVisitRef.current = visitId;

    watchIdRef.current = geo.watchPosition(
      (position) => {
        const coords: GeoCoords = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        const now = Date.now();
        const prev = lastPingRef.current;
        if (prev && now - prev.at < PING_INTERVAL_MS && haversineMeters(prev.coords, coords) < MIN_MOVE_METERS) {
          return;
        }
        lastPingRef.current = { at: now, coords };
        const heading =
          typeof position.coords.heading === "number" && Number.isFinite(position.coords.heading) && position.coords.heading >= 0
            ? position.coords.heading % 360
            : null;
        const accuracyMeters =
          typeof position.coords.accuracy === "number" && Number.isFinite(position.coords.accuracy) && position.coords.accuracy >= 0
            ? Math.min(5000, position.coords.accuracy)
            : null;
        void client
          .request(shareVisitLocationRoute, {
            params: { id: visitId },
            body: { latitude: coords.latitude, longitude: coords.longitude, heading, accuracyMeters },
          })
          .then((res) => {
            setBusy(false);
            if (res.ok) {
              setSharing(true);
              onChanged?.();
            } else {
              setSharing(false);
            }
          });
      },
      () => {
        stopWatch();
        setBusy(false);
        setSharing(false);
        setError(permissionErrorText);
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 },
    );
  }, [client, onChanged, permissionErrorText, stopWatch, visitId]);

  const toggle = useCallback(
    (next: boolean) => {
      if (next) void start();
      else void stop();
    },
    [start, stop],
  );

  useEffect(() => () => { stopWatch(); }, [stopWatch]);

  return { sharing, busy, error, toggle, start, stop };
}
