import { createLiveMap, isUnreachable, type ApiClient } from "@plannearby/api-client";
import { getVisitLiveRoute, type CustomerLiveVisit } from "@plannearby/api-contract";
import { nextLivePointChange, visitTripRange } from "@plannearby/domain";
import { useLayoutEffect, useMemo, useSyncExternalStore } from "react";

/** `unreachable` says nothing about the visit; `denied` means this viewer may no longer see it. */
type LiveVisitRead = { visit: CustomerLiveVisit; serverTime: number } | { visit: null; reason: "denied" | "unreachable" };

export async function readCustomerLiveVisit(
  api: ApiClient, jobId: string, visitId: string, signal: AbortSignal, cursor?: string,
): Promise<LiveVisitRead> {
  const result = await api.request(getVisitLiveRoute, { params: { id: visitId }, query: { ...(cursor ? { cursor } : {}), include: "actions" } }, { signal });
  if (!result.ok) return { visit: null, reason: isUnreachable(result.error) ? "unreachable" : "denied" };
  return "moments" in result.data && result.data.visitId === visitId && result.data.job.id === jobId
    ? { visit: result.data, serverTime: result.meta.serverTime } : { visit: null, reason: "denied" };
}

type LiveReadState = {
  visit: CustomerLiveVisit | null;
  failed: boolean;
  loading: boolean;
  canSubscribe: boolean;
  /** How far the server's clock is ahead of the device's, as of the read that brought `visit`. */
  serverAhead?: number;
};

const empty: LiveReadState = { visit: null, failed: false, loading: false, canSubscribe: false };

function reconcileHead(head: CustomerLiveVisit, previous: CustomerLiveVisit): CustomerLiveVisit {
  const boundary = head.moments.at(-1);
  if (!head.page.hasMore || !boundary) return head;
  // An overlapping ID proves the refreshed head meets the loaded history. Otherwise
  // page from the new boundary so moments between the two reads are not skipped.
  const seen = new Set(head.moments.map(({ id }) => id));
  if (!previous.moments.some(({ id }) => seen.has(id))) return head;
  const older = previous.moments.filter(({ id, recordedAt }) => !seen.has(id) &&
    (recordedAt < boundary.recordedAt || (recordedAt === boundary.recordedAt && id < boundary.id)));
  return older.length ? { ...head, moments: [...head.moments, ...older], page: previous.page } : head;
}

export function createLiveVisitRead(api: ApiClient, jobId: string, visitId: string | null) {
  let state = empty;
  let active: { controller: AbortController; authorization: boolean } | null = null;
  let reconcile = false;
  let headSize = 0;
  const listeners = new Set<() => void>();
  const live = createLiveMap(visitId, { reread: hint, nextChange: nextLivePointChange });

  function publish(next: LiveReadState) {
    if (state === next) return;
    state = next;
    for (const listener of listeners) listener();
  }

  async function load(cursor?: string, authorization = false) {
    if (!visitId || active) return;
    const request = active = { controller: new AbortController(), authorization };
    publish({ ...state, visit: authorization ? null : state.visit, failed: false, loading: true });
    const read = await readCustomerLiveVisit(api, jobId, visitId, request.controller.signal, cursor);
    if (active !== request) return;
    active = null;
    const queued = reconcile;
    reconcile = false;
    if (!read.visit && read.reason === "unreachable" && state.visit) {
      publish({ ...state, failed: true, loading: false });
      return;
    }
    const page = read.visit;
    // A page's summary is also current, even though its moments precede the cursor.
    const previous = state.visit;
    const visit = !page || !previous ? page
      : cursor ? { ...page, moments: [...previous.moments, ...page.moments] }
      : previous.moments.length > headSize ? reconcileHead(page, previous) : page;
    if (!cursor) headSize = page?.moments.length ?? 0;
    if (read.visit) live.adopt(read.visit.arrivalMap ?? null, read.serverTime, visitTripRange(read.visit.window));
    else live.clear();
    publish({ visit, failed: !visit, loading: false, canSubscribe: !!visit, serverAhead: read.visit ? read.serverTime - Date.now() : undefined });
    if (queued && visit) void load();
  }

  function cancel() {
    const request = active;
    active = null;
    reconcile = false;
    request?.controller.abort();
  }

  function reauthorize() {
    if (active?.authorization) return;
    cancel();
    void load(undefined, true);
  }

  function hint() {
    if (active) reconcile = true;
    else if (state.visit) void load();
  }

  function reset() {
    cancel();
    headSize = 0;
    live.clear();
    publish(empty);
  }

  function watchVisibility(page: EventTarget & { readonly visibilityState: DocumentVisibilityState }) {
    let visible: boolean | undefined;
    let stop: (() => void) | undefined;
    function change() {
      const next = page.visibilityState === "visible";
      if (next === visible) return;
      visible = next;
      if (next) {
        stop = live.run();
        reauthorize();
      } else {
        stop?.();
        reset();
      }
    }
    page.addEventListener("visibilitychange", change);
    change();
    return () => {
      page.removeEventListener("visibilitychange", change);
      stop?.();
      reset();
    };
  }

  return {
    load, hint, reauthorize, watchVisibility, live,
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export function useLiveVisitRead(api: ApiClient, jobId: string, visitId: string | null) {
  const read = useMemo(() => createLiveVisitRead(api, jobId, visitId), [api, jobId, visitId]);
  const state = useSyncExternalStore(read.subscribe, read.snapshot, () => empty);
  const live = useSyncExternalStore(read.live.subscribe, read.live.snapshot, read.live.snapshot);
  useLayoutEffect(() => read.watchVisibility(document), [read]);
  return [state, read, live] as const;
}
