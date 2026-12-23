import type { ApiClient } from "@plannearby/api-client";
import { shareVisitLocationRoute, stopVisitLocationRoute } from "@plannearby/api-contract";
import { haversineMeters, type GeoCoords } from "@plannearby/domain";
import { useCallback, useEffect, useRef, useState } from "react";

const sendEveryMs = 15_000;
const heartbeatMs = 60_000;
const movedMeters = 30;
const maxAccuracyMeters = 200;

/** Shares while the page is open. The viewer's own marker comes back over the live channel like everyone else's. */
export function useLocationSharing({ api, visitId, serverSharing, permissionErrorText }: {
  api: ApiClient;
  visitId: string | null;
  serverSharing: boolean;
  permissionErrorText: string;
}) {
  const [sharing, setSharing] = useState(serverSharing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watch = useRef<{ id: number; sent: { at: number; coords: GeoCoords } | null } | null>(null);
  const sending = useRef<Promise<void> | null>(null);

  useEffect(() => { setSharing(serverSharing); }, [serverSharing]);

  const endWatch = useCallback(() => {
    if (watch.current) navigator.geolocation.clearWatch(watch.current.id);
    watch.current = null;
  }, []);
  useEffect(() => endWatch, [endWatch, visitId]);

  const stop = useCallback(async () => {
    endWatch();
    setSharing(false);
    setError(null);
    if (!visitId) return;
    setBusy(true);
    // A point still on its way could reach the server after the stop and bring the marker back.
    await sending.current;
    await api.request(stopVisitLocationRoute, { params: { id: visitId } });
    setBusy(false);
  }, [api, endWatch, visitId]);

  const start = useCallback(() => {
    if (!visitId) return;
    if (!navigator.geolocation) { setError(permissionErrorText); return; }
    endWatch();
    setError(null);
    setBusy(true);
    const refused = () => {
      if (watch.current !== current) return;
      endWatch();
      setBusy(false);
      setSharing(false);
      setError(permissionErrorText);
    };
    const id = navigator.geolocation.watchPosition(({ coords: { latitude, longitude, heading, accuracy } }) => {
      if (watch.current !== current || sending.current || accuracy > maxAccuracyMeters) return;
      const coords = { latitude, longitude };
      const elapsed = current.sent ? Date.now() - current.sent.at : Infinity;
      if (elapsed < sendEveryMs || (elapsed < heartbeatMs && haversineMeters(current.sent!.coords, coords) < movedMeters)) return;
      current.sent = { at: Date.now(), coords };
      sending.current = api.request(shareVisitLocationRoute, {
        params: { id: visitId },
        body: { ...coords, heading: heading !== null && Number.isFinite(heading) ? heading % 360 : null, accuracyMeters: accuracy },
      }).then((result) => {
        sending.current = null;
        if (watch.current !== current) return;
        setBusy(false);
        if (result.ok) setSharing(true);
        else if (result.error.code === "NOT_FOUND" || result.error.code === "UNAUTHENTICATED") {
          endWatch();
          setSharing(false);
        }
      });
    }, ({ code, PERMISSION_DENIED }) => { if (code === PERMISSION_DENIED || !current.sent) refused(); },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 });
    const current: NonNullable<typeof watch.current> = { id, sent: null };
    watch.current = current;
  }, [api, endWatch, permissionErrorText, visitId]);

  const toggle = useCallback((next: boolean) => {
    if (next) start();
    else void stop();
  }, [start, stop]);

  return { sharing, busy, error, toggle };
}
