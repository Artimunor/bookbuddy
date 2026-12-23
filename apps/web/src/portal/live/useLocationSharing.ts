import type { ApiClient } from "@plannearby/api-client";
import { shareVisitLocationRoute, stopVisitLocationRoute } from "@plannearby/api-contract";
import { haversineMeters, type GeoCoords } from "@plannearby/domain";
import { useEffect, useMemo, useSyncExternalStore } from "react";

const sendEveryMs = 15_000;
const heartbeatMs = 60_000;
const movedMeters = 30;
const maxAccuracyMeters = 200;
const requestLimitMs = 15_000;

type Watch = { id: number; sent: { at: number; coords: GeoCoords } | null };
/** `sharing` lasts until the server has removed the point, so that Stop stays within reach. */
type Sharing = { sharing: boolean; busy: boolean; problem: "refused" | "not_removed" | null };

const idle: Sharing = { sharing: false, busy: false, problem: null };

export function createLocationSharing(api: ApiClient, visitId: string | null, { geolocation, connection }: {
  geolocation: Pick<Geolocation, "watchPosition" | "clearWatch"> | undefined;
  connection: Pick<EventTarget, "addEventListener" | "removeEventListener">;
}) {
  let state = idle;
  let watch: Watch | null = null;
  let sending: Promise<void> | null = null;
  let stopping = false;
  const listeners = new Set<() => void>();

  function publish(changes: Partial<Sharing>) {
    state = { ...state, ...changes };
    for (const listener of listeners) listener();
  }

  function endWatch() {
    if (watch) geolocation?.clearWatch(watch.id);
    watch = null;
  }

  async function stop(retry = true) {
    connection.removeEventListener("online", retryOnce);
    endWatch();
    if (!visitId || stopping) return;
    stopping = true;
    publish({ busy: true, problem: null });
    // A point still on its way could reach the server after the stop and bring the marker back.
    await sending;
    const result = await api.request(stopVisitLocationRoute, { params: { id: visitId } }, { signal: AbortSignal.timeout(requestLimitMs) });
    stopping = false;
    if (result.ok) { publish(idle); return; }
    publish({ sharing: true, busy: false, problem: "not_removed" });
    if (retry) connection.addEventListener("online", retryOnce, { once: true });
  }

  function retryOnce() { void stop(false); }

  function start() {
    if (!visitId || stopping) return;
    if (!geolocation) { publish({ problem: "refused" }); return; }
    connection.removeEventListener("online", retryOnce);
    endWatch();
    publish({ busy: true, problem: null });
    const id = geolocation.watchPosition(({ coords: { latitude, longitude, heading, accuracy } }) => {
      if (watch !== current || sending || accuracy > maxAccuracyMeters) return;
      const coords = { latitude, longitude };
      const elapsed = current.sent ? Date.now() - current.sent.at : Infinity;
      if (elapsed < sendEveryMs || (elapsed < heartbeatMs && haversineMeters(current.sent!.coords, coords) < movedMeters)) return;
      current.sent = { at: Date.now(), coords };
      sending = api.request(shareVisitLocationRoute, {
        params: { id: visitId },
        body: { ...coords, heading: heading !== null && Number.isFinite(heading) ? heading % 360 : null, accuracyMeters: accuracy },
      }, { signal: AbortSignal.timeout(requestLimitMs) }).then((result) => {
        sending = null;
        if (watch !== current) return;
        if (!result.ok && (result.error.code === "NOT_FOUND" || result.error.code === "UNAUTHENTICATED")) {
          endWatch();
          publish(idle);
        } else {
          // An unanswered point may have arrived, so it has to be stoppable too.
          publish({ sharing: true, busy: false });
        }
      });
    }, ({ code, PERMISSION_DENIED }) => {
      if (watch !== current || (code !== PERMISSION_DENIED && current.sent)) return;
      // Whatever was sent before the permission went away still has to be removed.
      if (current.sent) { void stop(); return; }
      endWatch();
      publish({ ...idle, problem: "refused" });
    }, { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 });
    const current: Watch = { id, sent: null };
    watch = current;
  }

  return {
    toggle(next: boolean) {
      if (next) start();
      else void stop();
    },
    /** What the last read said; null while there is none. */
    adopt(serverSharing: boolean | null) {
      if (serverSharing === null || watch || stopping || serverSharing === state.sharing) return;
      connection.removeEventListener("online", retryOnce);
      publish({ ...idle, sharing: serverSharing });
    },
    dispose() {
      connection.removeEventListener("online", retryOnce);
      endWatch();
    },
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** Shares while the page is open. The viewer's own marker comes back over the live channel like everyone else's. */
export function useLocationSharing({ api, visitId, serverSharing, refusedText, notRemovedText }: {
  api: ApiClient;
  visitId: string | null;
  serverSharing: boolean | null;
  refusedText: string;
  notRemovedText: string;
}) {
  const share = useMemo(() => createLocationSharing(api, visitId, { geolocation: navigator.geolocation, connection: window }), [api, visitId]);
  const { sharing, busy, problem } = useSyncExternalStore(share.subscribe, share.snapshot, share.snapshot);
  useEffect(() => { share.adopt(serverSharing); }, [share, serverSharing]);
  useEffect(() => share.dispose, [share]);
  return { sharing, busy, error: problem === "refused" ? refusedText : problem === "not_removed" ? notRemovedText : null, toggle: share.toggle };
}
