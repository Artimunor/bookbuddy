import { haversineMeters } from "@plannearby/domain";

export const tripLimitMs = 3 * 60 * 60_000;
const sendEveryMs = 15_000;
const heartbeatMs = 60_000;
const movedMeters = 30;
const maxFixAgeMs = 30_000;
const maxAccuracyMeters = 200;
const liveForMs = 90_000;
const clockSlackMs = 60_000;
/** How long the server shows a point that nothing replaces. */
export const pointLifeMs = 15 * 60_000;
/** An abandoned send can still be written this long after: twice the 30 s D1 allows one query. */
export const lateSendMs = 60_000;
export const rateLimitedMs = 2 * 60_000;

export type Fix = { latitude: number; longitude: number; heading: number | null; accuracyMeters: number | null; at: number };
export type TripTarget = { visitId: string; assignmentId?: string };
export type Trip = TripTarget & { startedAt: number };
/** "removing": sharing has ended, but others may still see the last point. */
export type TripState = "off" | "waiting" | "sharing" | "removing";
export type TripStart = "started" | "denied" | "unavailable";
/** `checkAt` is when `check()` would next change something without a position arriving. */
export type TripSnapshot = { trip: Trip | null; state: TripState; checkAt: number | null };

/** "uncertain": no usable answer came back, so the request may still be carried out. */
export type SendOutcome = "ok" | "not_found" | "unauthenticated" | "rate_limited" | "failed" | "uncertain";
/** The signed-in identity a trip belongs to, with the only two requests a trip makes. */
export interface TripLink {
  accountId: string;
  contextId: string;
  send: (visitId: string, fix: Fix) => Promise<SendOutcome>;
  remove: (visitId: string) => Promise<SendOutcome>;
}
export interface TripCapture {
  /** Ask the person for access. Call it only for something they just did. */
  request: () => Promise<boolean>;
  /** Resolves to null when access is refused. `onEnd` means no further position will come from this watch. */
  watch: (onFix: (fix: Fix) => void, onEnd: (reason: "refused" | "lost") => void) => Promise<(() => void) | null>;
}
export interface TripStorage {
  read: () => Promise<string | null>;
  write: (value: string) => Promise<void>;
  remove: () => Promise<void>;
}

type Owned = { visitId: string; accountId: string };
/** `asked`: the server has removed the point once, but a send in doubt may bring it back until `doubtUntil`. */
type PendingStop = Owned & { visibleUntil: number; doubtUntil: number; asked: boolean };
type SavedTrip = Trip & Owned & { contextId: string };
type Saved = { trip: SavedTrip | null; stops: PendingStop[] };

const isOwned = (value: unknown): value is Owned => !!value && typeof value === "object"
  && "visitId" in value && typeof value.visitId === "string" && "accountId" in value && typeof value.accountId === "string";
const isStop = (value: unknown): value is PendingStop => isOwned(value)
  && "visibleUntil" in value && Number.isSafeInteger(value.visibleUntil)
  && "doubtUntil" in value && Number.isSafeInteger(value.doubtUntil) && "asked" in value && typeof value.asked === "boolean";
const isTrip = (value: unknown): value is SavedTrip => isOwned(value)
  && "contextId" in value && typeof value.contextId === "string" && "startedAt" in value && Number.isSafeInteger(value.startedAt)
  && (!("assignmentId" in value) || typeof value.assignmentId === "string");

function parseSaved(raw: string | null): Saved {
  const value: unknown = raw === null ? null : JSON.parse(raw);
  const saved = value && typeof value === "object" ? value : {};
  return {
    trip: "trip" in saved && isTrip(saved.trip) ? saved.trip : null,
    stops: "stops" in saved && Array.isArray(saved.stops) ? saved.stops.filter(isStop) : [],
  };
}

export interface TripController {
  start: (target: TripTarget) => Promise<TripStart>;
  /** Capture ends at once. Resolves when the server has been asked to remove the point, or cannot be reached. */
  stop: () => Promise<void>;
  getSnapshot: () => TripSnapshot;
  subscribe: (listener: () => void) => () => void;
  /** Whether signing out now would leave a point that only this account can remove. */
  unsettled: () => boolean;
  setLink: (link: TripLink | null) => void;
  /** Call on every connection change: a drop and return can arrive as one online event. */
  setOnline: (online: boolean) => void;
  setForeground: (foreground: boolean) => void;
  check: () => void;
}

/**
 * The one trip this phone may be sharing. Everything is driven by positions and app events, because
 * Android pauses JavaScript timers in the background.
 */
export function createTripController({ capture, storage, now = Date.now }: {
  capture: TripCapture; storage: TripStorage; now?: () => number;
}): TripController {
  let trip: SavedTrip | null = null;
  let stops: PendingStop[] = [];
  let ready = false;
  let loading: Promise<void> | null = null;
  let written: string | null | undefined;
  let writes: Promise<void> = Promise.resolve();

  let link: TripLink | null = null;
  let online = true;
  let foreground = true;
  let release: (() => void) | null = null;

  let latest: Fix | null = null;
  let sent: { fix: Fix; at: number } | null = null;
  let attemptedAt: number | null = null;
  let reached = false;
  let limitedAt: number | null = null;
  let visibleUntil = 0;
  let doubtUntil = 0;
  let stopsDue = false;
  let busy = false;
  let lane: Promise<void> = Promise.resolve();

  let snapshot: TripSnapshot = { trip: null, state: "off", checkAt: null };
  const listeners = new Set<() => void>();

  function within(since: number, ms: number) {
    const elapsed = now() - since;
    return elapsed >= 0 && elapsed < ms;
  }

  function expired({ startedAt }: Trip) {
    const elapsed = now() - startedAt;
    return elapsed >= tripLimitMs || elapsed < -clockSlackMs;
  }

  function publish() {
    // Without its session a trip neither sends nor belongs to whoever is looking at the screen.
    const shown = link ? trip : null;
    const freshUntil = shown && reached && sent && within(sent.at, liveForMs) ? sent.at + liveForMs : null;
    const goneAt = link && !shown ? Math.max(0, ...stops.map((stop) => stop.visibleUntil)) : 0;
    const removing = goneAt > now();
    const repeats = link ? stops.filter((stop) => stop.asked && stop.doubtUntil > now()).map((stop) => stop.doubtUntil) : [];
    const checkAt = Math.min(...repeats, shown ? shown.startedAt + tripLimitMs : Infinity, freshUntil ?? Infinity, removing ? goneAt : Infinity);
    const next: TripSnapshot = {
      trip: shown,
      state: shown ? freshUntil === null ? "waiting" : "sharing" : removing ? "removing" : "off",
      checkAt: checkAt === Infinity ? null : checkAt,
    };
    if (next.trip === snapshot.trip && next.state === snapshot.state && next.checkAt === snapshot.checkAt) return;
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function save() {
    const value = trip || stops.length ? JSON.stringify({ trip, stops } satisfies Saved) : null;
    if (value === written) return;
    written = value;
    writes = writes.then(() => value === null ? storage.remove() : storage.write(value))
      .catch(() => { if (written === value) written = undefined; });
  }

  function load() {
    return loading ??= storage.read().then((raw) => {
      const saved = parseSaved(raw);
      written = raw;
      ({ trip, stops } = saved);
      // Send times are not saved, so assume the app closed during a send just now.
      if (trip) {
        const lastSend = Math.min(now(), trip.startedAt + tripLimitMs);
        visibleUntil = lastSend + pointLifeMs;
        doubtUntil = lastSend + lateSendMs;
      }
    }).catch(() => undefined).then(() => { ready = true; settle(); });
  }

  /** The point stays visible to others until the server removes it, so an ended trip always leaves a stop to deliver. */
  function end(deliver = true) {
    if (!trip) return;
    const { visitId, accountId } = trip;
    trip = null;
    stops = [...stops.filter((stop) => stop.visitId !== visitId), { visitId, accountId, visibleUntil, doubtUntil, asked: false }];
    stopsDue = deliver;
    follow();
    save();
    publish();
  }

  function take(fix: Fix) {
    if (!trip) return;
    if (expired(trip)) end();
    else if (now() - fix.at <= maxFixAgeMs && (fix.accuracyMeters === null || fix.accuracyMeters <= maxAccuracyMeters)) latest = fix;
    else return;
    void pump();
  }

  function follow() {
    if (!trip || !link || !foreground) {
      release?.();
      release = null;
      latest = null;
      reached = false;
      return;
    }
    if (release) return;
    let active = true;
    let remove: (() => void) | null = null;
    const current = () => { active = false; remove?.(); };
    release = current;
    // Whoever is watching has seen nothing since the last watch ended.
    sent = null;
    attemptedAt = null;
    const lost = () => {
      if (release !== current) return;
      current();
      release = null;
      reached = false;
      publish();
    };
    const refused = () => { if (active) { end(); void pump(); } };
    capture.watch((fix) => { if (active) take(fix); }, (reason) => { if (reason === "refused") refused(); else lost(); })
      .then((stopWatch) => {
        if (stopWatch === null) refused();
        else if (active) remove = stopWatch;
        else stopWatch();
      }, lost);
  }

  function due(): Fix | null {
    if (!latest || now() - latest.at > maxFixAgeMs) return null;
    if (limitedAt !== null && within(limitedAt, rateLimitedMs)) return null;
    if (attemptedAt !== null && within(attemptedAt, sendEveryMs)) return null;
    if (sent && within(sent.at, heartbeatMs) && haversineMeters(sent.fix, latest) < movedMeters) return null;
    return latest;
  }

  async function send(via: TripLink, current: SavedTrip, fix: Fix) {
    attemptedAt = now();
    latest = null;
    const outcome = await via.send(current.visitId, fix).catch(() => "uncertain" as const);
    if (outcome === "rate_limited") limitedAt = now();
    // A send that seems to have failed may still have arrived.
    if (outcome === "ok" || outcome === "failed" || outcome === "uncertain") {
      const until = now() + pointLifeMs;
      const doubt = outcome === "uncertain" ? now() + lateSendMs : 0;
      if (trip?.visitId === current.visitId) {
        visibleUntil = until;
        doubtUntil = Math.max(doubtUntil, doubt);
      } else {
        stops = stops.map((stop) => stop.visitId === current.visitId
          ? { ...stop, visibleUntil: until, doubtUntil: Math.max(stop.doubtUntil, doubt) } : stop);
        save();
        publish();
      }
    }
    if (trip !== current) return;
    if (outcome === "ok") {
      sent = { fix, at: now() };
      reached = release !== null;
    } else if (outcome === "not_found" || outcome === "unauthenticated") end(outcome === "not_found");
    else reached = false;
    publish();
  }

  async function remove(via: TripLink, stop: PendingStop) {
    const settled = now() >= stop.doubtUntil;
    const outcome = await via.remove(stop.visitId).catch(() => "uncertain" as const);
    if (outcome === "ok" || outcome === "not_found") {
      stops = settled ? stops.filter((item) => item !== stop) : stops.map((item) => item === stop ? { ...stop, asked: true } : item);
      save();
      publish();
    } else if (link === via) stopsDue = false;
  }

  function nextRequest(): (() => Promise<void>) | null {
    const via = link;
    if (!via || !online) return null;
    const stop = stopsDue ? stops.find((item) => !item.asked || now() >= item.doubtUntil) : undefined;
    if (stop) return () => remove(via, stop);
    const current = trip;
    if (!current) return null;
    const fix = due();
    return fix ? () => send(via, current, fix) : null;
  }

  // One request at a time: a stop sent beside a position could reach the server first and be undone by it.
  function pump(): Promise<void> {
    if (busy) return lane;
    busy = true;
    return lane = (async () => {
      try {
        for (let request = nextRequest(); request; request = nextRequest()) await request();
      } finally { busy = false; }
    })();
  }

  function settle() {
    if (!ready) return;
    if (link) {
      const { accountId, contextId } = link;
      // Another account cannot remove these points; the server hides them once they expire.
      if (stops.some((stop) => stop.accountId !== accountId)) stops = stops.filter((stop) => stop.accountId === accountId);
      if (trip && trip.accountId !== accountId) trip = null;
      if (trip && (trip.contextId !== contextId || expired(trip))) end();
      stopsDue = true;
      save();
    }
    follow();
    void pump();
    publish();
  }

  async function stop(): Promise<void> {
    if (!ready) await load();
    end();
    stopsDue = true;
    await pump();
    await writes;
  }

  async function start(target: TripTarget): Promise<TripStart> {
    await load();
    if (!await capture.request().catch(() => false)) return "denied";
    if (!link) return "unavailable";
    if (trip?.visitId === target.visitId) return "started";
    end();
    const earlier = stops.find((item) => item.visitId === target.visitId);
    visibleUntil = earlier?.visibleUntil ?? 0;
    doubtUntil = earlier?.doubtUntil ?? 0;
    trip = { ...target, startedAt: now(), accountId: link.accountId, contextId: link.contextId };
    stops = stops.filter((item) => item.visitId !== target.visitId);
    save();
    follow();
    void pump();
    publish();
    return "started";
  }

  return {
    start,
    stop,
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    unsettled: () => !ready || trip !== null || stops.length > 0,
    setLink(next: TripLink | null) {
      link = next;
      if (ready) settle();
      else void load();
    },
    setOnline(next: boolean) {
      online = next;
      if (next) { attemptedAt = null; settle(); }
      else { reached = false; publish(); }
    },
    setForeground(next: boolean) {
      if (next === foreground) return;
      foreground = next;
      settle();
    },
    check() {
      if (trip && expired(trip)) end();
      stopsDue = true;
      void pump();
      publish();
    },
  };
}
