import { createApiClient, createLiveSubscription, type LiveCallbacks } from "@plannearby/api-client";
import type { LiveTopicKey } from "@plannearby/api-contract";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useSession } from "./index";

const liveClient = createApiClient({ baseUrl: "/api/v1", getSession: () => null, getLocale: () => "en" });

export function useLiveHints(topic: LiveTopicKey | null, callbacks: LiveCallbacks) {
  const { activeContext, bootstrap, status } = useSession();
  const sessionId = status === "authenticated" ? bootstrap?.sessionId : null;
  const contextId = activeContext?.contextId;
  const kind = topic?.kind, opaqueId = topic?.opaqueId;
  const latest = useRef({ contextId, sessionId, kind, opaqueId, callbacks });
  useLayoutEffect(() => { latest.current = { contextId, sessionId, kind, opaqueId, callbacks }; });

  useEffect(() => {
    if (!sessionId || !contextId || !kind || !opaqueId) return;
    const key = { kind, opaqueId };
    const subscription = createLiveSubscription(key,
      (signal) => liveClient.openLiveSocket(key, { signal, origin: window.location.origin, connect: (url) => new WebSocket(url) }),
      () => {
        const current = latest.current;
        return document.visibilityState === "visible" &&
          current.sessionId === sessionId && current.contextId === contextId && current.kind === kind && current.opaqueId === opaqueId;
      },
      () => latest.current.callbacks);
    // A change may have been published between the exact visit read and socket attachment.
    subscription.connect("always");
    const online = () => { subscription.connect("always"); };
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      subscription.disconnect();
    };
  }, [sessionId, contextId, kind, opaqueId]);
}
