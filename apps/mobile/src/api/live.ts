import { createLiveMap, createLiveSubscription, type LiveCallbacks } from "@plannearby/api-client";
import type { ArrivalMap, LiveTopicKey } from "@plannearby/api-contract";
import { nextLivePointChange, visitTripRange } from "@plannearby/domain";
import { useFocusEffect } from "expo-router";
import { useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { useRepository, useVisibilityGeneration } from "../repository/hooks";
import { useApiAccess } from "./provider";
import type { RemoteAccess } from "./remote";
import { holdRead, type HeldRead } from "./requests";

type BrowserEnvironment = {
  document?: {
    visibilityState: string;
    addEventListener(type: "visibilitychange", listener: () => void): void;
    removeEventListener(type: "visibilitychange", listener: () => void): void;
  };
  location?: { origin: string };
};

const environment = globalThis as BrowserEnvironment;
const inForeground = () => Platform.OS === "web" ? environment.document?.visibilityState === "visible" : AppState.currentState === "active";

/** Runs `begin` while this screen is focused and the app is in front, and its cleanup as soon as either ends. */
function useWhileVisible(begin: () => (() => void) | undefined) {
  useFocusEffect(useCallback(() => {
    let end: (() => void) | undefined;
    let visible = false;
    const update = (next: boolean) => {
      if (visible === next) return;
      visible = next;
      if (next) end = begin();
      else { end?.(); end = undefined; }
    };
    const page = environment.document;
    const change = () => update(inForeground());
    const listener = Platform.OS === "web" ? null : AppState.addEventListener("change", (state) => update(state === "active"));
    if (Platform.OS === "web") page?.addEventListener("visibilitychange", change);
    change();
    return () => {
      update(false);
      listener?.remove();
      if (Platform.OS === "web") page?.removeEventListener("visibilitychange", change);
    };
  }, [begin]));
}

export function useLiveHints(topic: LiveTopicKey | null, onHint: () => void, options?: Omit<LiveCallbacks, "onHint">): () => boolean {
  const { client, connection, isOffline, requests } = useApiAccess();
  const repo = useRepository();
  const visibility = useVisibilityGeneration(repo);
  const kind = topic?.kind, opaqueId = topic?.opaqueId;
  const scope = useMemo(() => ({ opened: false }), [client, kind, opaqueId, repo, requests, visibility]);
  const callbacks = useRef({ scope, onHint, ...options });
  useLayoutEffect(() => { callbacks.current = { scope, onHint, ...options }; });
  const retry = useRef<(() => boolean) | null>(null);

  useWhileVisible(useCallback(() => {
    if (!client || !kind || !opaqueId || !repo) return;
    if (connection.offline) {
      // Whatever is on the screen will be older than the next connection.
      scope.opened = true;
      return;
    }
    const key = { kind, opaqueId };
    const browser = Platform.OS === "web";
    const { location } = environment;
    if (browser && !location) return;
    const subscription = createLiveSubscription(key, (signal) => browser
      ? client.openLiveSocket(key, { signal, origin: location?.origin, connect: (url) => new WebSocket(url) })
      : client.openLiveSocket(key, { signal, connect: (url, headers) => new WebSocket(url, [], { headers: headers ?? {} }) }),
    () => inForeground() && callbacks.current.scope === scope &&
      !isOffline() && requests.allows("context", repo) && repo.visibilityGeneration === visibility,
    () => callbacks.current, scope);
    retry.current = () => subscription.connect(false);
    subscription.connect();
    return () => {
      retry.current = null;
      subscription.disconnect();
    };
    // A drop and return can arrive as one change, which only the generation shows.
  }, [client, connection.generation, connection.offline, isOffline, kind, opaqueId, repo, requests, scope, visibility]));

  return useCallback(() => retry.current?.() ?? false, []);
}

export function useHeldRead<Data>(remote: RemoteAccess<Data>): HeldRead<Data> | null {
  const visibility = useVisibilityGeneration(useRepository());
  const held = useRef<HeldRead<Data> | null>(null);
  return held.current = holdRead(held.current, remote, remote.refresh, visibility);
}

/** The arrival map of a visit, moved on by position frames, and the server time its ages and its trip are measured by. */
export function useLiveMap(visitId: string | null, visit: { arrivalMap?: ArrivalMap | null; window: { startsAt: number; endsAt: number } } | null,
  readAt: number | null, reread: () => void) {
  const map = visit?.arrivalMap ?? null;
  const booked = visit?.window;
  const latest = useRef(reread);
  useLayoutEffect(() => { latest.current = reread; });
  const live = useMemo(() => createLiveMap(visitId, { reread: () => latest.current(), nextChange: nextLivePointChange }), [visitId]);
  // While the visit is read again or cannot be read, `map` stays and `readAt` is null: there is nothing new to take over.
  useLayoutEffect(() => {
    if (readAt !== null) live.adopt(map, readAt, booked && Object.values(visitTripRange(booked)));
    else if (!map) live.clear();
  }, [live, map, booked, readAt]);
  useWhileVisible(live.run);
  const view = useSyncExternalStore(live.subscribe, live.snapshot, live.snapshot);
  return { ...view, onPosition: live.receive };
}
