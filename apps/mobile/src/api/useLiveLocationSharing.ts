import { shareVisitLocationRoute, stopVisitLocationRoute } from "@plannearby/api-contract";
import { haversineMeters, type GeoCoords } from "@plannearby/domain";
import * as Location from "expo-location";
import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { useApiAccess } from "./provider";

type GeolocationLike = {
  watchPosition: (
    success: (pos: { coords: { latitude: number; longitude: number; heading?: number | null; accuracy?: number | null } }) => void,
    error?: (err: { code?: number; message?: string }) => void,
    options?: { enableHighAccuracy?: boolean; maximumAge?: number; timeout?: number },
  ) => number;
  clearWatch: (id: number) => void;
};

type RawPosition = {
  coords: {
    latitude: number;
    longitude: number;
    heading?: number | null;
    accuracy?: number | null;
  };
};

const PING_INTERVAL_MS = 12_000;
const MIN_MOVE_METERS = 45;

function getWebGeolocation(): GeolocationLike | null {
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
  const webWatchIdRef = useRef<number | null>(null);
  const nativeSubRef = useRef<Location.LocationSubscription | null>(null);
  const runTokenRef = useRef(0);
  const lastPingRef = useRef<{ at: number; coords: GeoCoords } | null>(null);
  const activeVisitRef = useRef<string | null>(null);

  useEffect(() => {
    setSharing(serverSharing);
  }, [serverSharing]);

  const stopWatch = useCallback(() => {
    runTokenRef.current += 1;
    if (nativeSubRef.current) {
      nativeSubRef.current.remove();
      nativeSubRef.current = null;
    }
    const geo = getWebGeolocation();
    if (geo && webWatchIdRef.current !== null) {
      geo.clearWatch(webWatchIdRef.current);
      webWatchIdRef.current = null;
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

  const publishPosition = useCallback(
    (targetVisitId: string, token: number, position: RawPosition) => {
      if (!client || runTokenRef.current !== token) return;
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
          params: { id: targetVisitId },
          body: { latitude: coords.latitude, longitude: coords.longitude, heading, accuracyMeters },
        })
        .then((res) => {
          if (runTokenRef.current !== token) return;
          setBusy(false);
          if (res.ok) {
            setSharing(true);
            onChanged?.();
          } else {
            setSharing(false);
          }
        });
    },
    [client, onChanged],
  );

  const start = useCallback(async () => {
    if (!visitId || !client) return;
    stopWatch();
    const token = runTokenRef.current;
    setError(null);
    setBusy(true);
    activeVisitRef.current = visitId;

    if (Platform.OS !== "web") {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (runTokenRef.current !== token) return;
        if (!perm.granted) {
          setBusy(false);
          setSharing(false);
          setError(permissionErrorText);
          return;
        }
        const subscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.Balanced,
            timeInterval: PING_INTERVAL_MS,
            distanceInterval: MIN_MOVE_METERS,
          },
          (position) => publishPosition(visitId, token, position),
        );
        if (runTokenRef.current !== token) {
          subscription.remove();
          return;
        }
        nativeSubRef.current = subscription;
      } catch {
        if (runTokenRef.current !== token) return;
        stopWatch();
        setBusy(false);
        setSharing(false);
        setError(permissionErrorText);
      }
      return;
    }

    const geo = getWebGeolocation();
    if (!geo) {
      setBusy(false);
      setSharing(false);
      setError(permissionErrorText);
      return;
    }
    webWatchIdRef.current = geo.watchPosition(
      (position) => publishPosition(visitId, token, position),
      () => {
        if (runTokenRef.current !== token) return;
        stopWatch();
        setBusy(false);
        setSharing(false);
        setError(permissionErrorText);
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 },
    );
  }, [client, permissionErrorText, publishPosition, stopWatch, visitId]);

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
