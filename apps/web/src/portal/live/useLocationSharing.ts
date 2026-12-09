import type { ApiClient } from "@plannearby/api-client";
import { shareVisitLocationRoute, stopVisitLocationRoute } from "@plannearby/api-contract";
import { haversineMeters, type GeoCoords } from "@plannearby/domain";
import { useCallback, useEffect, useRef, useState } from "react";

const PING_INTERVAL_MS = 12_000;
const MIN_MOVE_METERS = 45;

export function useLocationSharing({
  api,
  visitId,
  serverSharing = false,
  permissionErrorText,
  onChanged,
}: {
  api: ApiClient;
  visitId: string | null;
  serverSharing?: boolean;
  permissionErrorText: string;
  onChanged?: () => void;
}) {
  const [sharing, setSharing] = useState(serverSharing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const lastPingRef = useRef<{ at: number; coords: GeoCoords } | null>(null);

  useEffect(() => {
    setSharing(serverSharing);
  }, [serverSharing]);

  const stopWatch = useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.geolocation && watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    lastPingRef.current = null;
  }, []);

  const stop = useCallback(async () => {
    stopWatch();
    setSharing(false);
    setError(null);
    if (!visitId) return;
    setBusy(true);
    try {
      await api.request(stopVisitLocationRoute, { params: { id: visitId } });
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }, [api, onChanged, stopWatch, visitId]);

  const start = useCallback(() => {
    if (!visitId) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError(permissionErrorText);
      return;
    }
    stopWatch();
    setError(null);
    setBusy(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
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
        void api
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
  }, [api, onChanged, permissionErrorText, stopWatch, visitId]);

  const toggle = useCallback(
    (next: boolean) => {
      if (next) start();
      else void stop();
    },
    [start, stop],
  );

  useEffect(() => () => { stopWatch(); }, [stopWatch]);

  return { sharing, busy, error, toggle };
}
