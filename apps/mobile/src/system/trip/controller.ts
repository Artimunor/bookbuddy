import { haversineMeters, VISIT_TRIP_LEAD_MS } from "@plannearby/domain";

export const tripLimitMs = 3 * 60 * 60_000;
const sendEveryMs = 15_000;
const heartbeatMs = 60_000;
const movedMeters = 30;
const maxFixAgeMs = 30_000;
const maxAccuracyMeters = 200;
const liveForMs = 90_000;
const clockSlackMs = 60_000;
export const requestLimitMs = 15_000;
/** How long the server shows a point that nothing replaces. */
export const pointLifeMs = 15 * 60_000;
/** An abandoned send can still be written this long after: twice the 30 s D1 allows one query. */
export const lateSendMs = 60_000;
export const rateLimitedMs = 2 * 60_000;

/** Outside this range the server accepts no position. */
export const withinTripRange = (booked: { startsAt: number; endsAt: number }, now: number) =>
  now >= booked.startsAt - VISIT_TRIP_LEAD_MS && now < booked.endsAt;

export type Fix = { latitude: number; longitude: number; heading: number | null; accuracyMeters: number | null; at: number };
export type TripTarget = { visitId: string; assignmentId?: string };
export type Trip = TripTarget & { startedAt: number };
/** "removing": sharing has ended, but others may still see the last point. */
export type TripState = "off" | "waiting" | "sharing" | "removing";
export type TripStart = "started" | "denied" | "unavailable";
/** What becomes of a trip once the app leaves the screen. "asks" and "refused" are about the notification that must show it. */
export type OffScreen = "continues" | "pauses" | "asks" | "refused";
/**
 * `checkAt` is when `check()` would next change something without a position arriving.
 * `locked`: the app is locked over a trip of its last user. `trip` is then null, but `state` still says whether it runs.
 */
export type TripSnapshot = { trip: Trip | null; state: TripState; checkAt: number | null; locked: boolean; offScreen: OffScreen };

/** "uncertain": no usable answer came back, so the request may still be carried out. */
export type SendOutcome = "ok" | "not_found" | "unauthenticated" | "rate_limited" | "failed" | "uncertain";
/** The only two requests a trip makes. */
export interface TripRequests {
  send: (visitId: string, fix: Fix, signal: AbortSignal) => Promise<SendOutcome>;
  remove: (visitId: string, signal: AbortSignal) => Promise<SendOutcome>;
}
/** The signed-in identity a trip belongs to. Its requests carry the credential of the session they were made in. */
export interface TripLink extends TripRequests {
  accountId: string;
  contextId: string;
  offline: () => boolean;
}
/** What Android's permanent notification says. */
export type TripNotice = { notificationTitle?: string; notificationBody?: string };
export interface TripCapture {
  /** As last read by `review`. Only "continues" lets a watch go on that began on screen. */
  offScreen: () => OffScreen;
  /** Read again what may have been changed in Settings, and let a running watch follow it. */
  review: () => Promise<void>;
  /** Ask the person for access. Call it only for something they just did. */
  request: () => Promise<boolean>;
  access: () => Promise<"granted" | "undecided" | "refused">;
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
  /** Ask the person for access. Call it only for something they just did. */
  request: () => Promise<boolean>;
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
  /** Kept while the app is locked, for this trip alone, and never written anywhere. */
  let held: TripLink | null = null;
  let locked = false;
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
  let asking: { abort: AbortController; at: number } | null = null;
  let busy = false;
  let lane: Promise<void> = Promise.resolve();

  let snapshot: TripSnapshot = { trip: null, state: "off", checkAt: null, locked: false, offScreen: capture.offScreen() };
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
    // Whoever holds a locked phone may see that it shares and stop it, but not for which visit.
    const running = (link ?? held) !== null && trip !== null;
    const freshUntil = running && reached && sent && within(sent.at, liveForMs) ? sent.at + liveForMs : null;
    const goneAt = (link || locked) && !running ? Math.max(0, ...stops.map((stop) => stop.visibleUntil)) : 0;
    const removing = goneAt > now();
    const repeats = link ? stops.filter((stop) => stop.asked && stop.doubtUntil > now()).map((stop) => stop.doubtUntil) : [];
    const checkAt = Math.min(...repeats, running && trip ? trip.startedAt + tripLimitMs : Infinity, freshUntil ?? Infinity, removing ? goneAt : Infinity);
    const next: TripSnapshot = {
      trip: link ? trip : null,
      state: running ? freshUntil === null ? "waiting" : "sharing" : removing ? "removing" : "off",
      checkAt: checkAt === Infinity ? null : checkAt,
      locked,
      offScreen: capture.offScreen(),
    };
    if (next.trip === snapshot.trip && next.state === snapshot.state && next.checkAt === snapshot.checkAt
      && next.locked === snapshot.locked && next.offScreen === snapshot.offScreen) return;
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
    }).catch(() => undefined).then(() => capture.review()).catch(() => undefined).then(() => { ready = true; settle(); });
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

  /** Android pauses timers in the background and sets no network timeout, so any event has to give up on a request that hangs. */
  function giveUpOverdue() {
    if (asking && !within(asking.at, requestLimitMs)) asking.abort.abort();
  }

  async function ask(request: (signal: AbortSignal) => Promise<SendOutcome>): Promise<SendOutcome> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), requestLimitMs);
    asking = { abort, at: now() };
    try { return await request(abort.signal); }
    catch { return "uncertain"; }
    finally { clearTimeout(timer); asking = null; }
  }

  function take(fix: Fix) {
    if (!trip) return;
    giveUpOverdue();
    if (expired(trip)) end();
    else if (now() - fix.at <= maxFixAgeMs && (fix.accuracyMeters === null || fix.accuracyMeters <= maxAccuracyMeters)) latest = fix;
    else return;
    void pump();
  }

  function follow() {
    if (!trip || !(link ?? held) || !(foreground || capture.offScreen() === "continues")) {
      release?.();
      release = null;
      latest = null;
      reached = false;
      return;
    }
    // Phones let a watch go on off screen only if it began on screen.
    if (release || !foreground) return;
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
    const outcome = await ask((signal) => via.send(current.visitId, fix, signal));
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
    const outcome = await ask((signal) => via.remove(stop.visitId, signal));
    if (outcome === "ok" || outcome === "not_found") {
      stops = settled ? stops.filter((item) => item !== stop) : stops.map((item) => item === stop ? { ...stop, asked: true } : item);
      save();
      publish();
    } else if ((link ?? held) === via) stopsDue = false;
  }

  function nextRequest(): (() => Promise<void>) | null {
    const via = link ?? held;
    if (!via || via.offline()) return null;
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
      } finally {
        busy = false;
        if (!trip) held = null;
      }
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
      if (trip) held = link;
      stopsDue = true;
      save();
    }
    giveUpOverdue();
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

  async function request(): Promise<boolean> {
    const granted = await capture.request().catch(() => false);
    publish();
    return granted;
  }

  /** Access can be withdrawn in Settings without the running watch reporting it. */
  async function review(watched: SavedTrip | null) {
    const [access] = await Promise.all([
      watched ? capture.access().catch(() => "granted" as const) : "granted",
      capture.review().catch(() => undefined),
    ]);
    if (access !== "granted" && watched && trip === watched) { end(); void pump(); }
    publish();
  }

  async function start(target: TripTarget): Promise<TripStart> {
    await load();
    if (!await request()) return "denied";
    if (!link) return "unavailable";
    if (trip?.visitId === target.visitId) return "started";
    end();
    held = link;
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
    request,
    stop,
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    unsettled: () => !ready || trip !== null || stops.length > 0,
    setLink(next: TripLink | null) {
      link = next;
      // The lock leaves a running trip its credential; signing out has stopped the trip before it gets here.
      if (!trip) held = null;
      if (next || held) locked = !next;
      if (ready) settle();
      else void load();
    },
    setOnline(next: boolean) {
      if (next) { attemptedAt = null; settle(); }
      else { reached = false; publish(); }
    },
    setForeground(next: boolean) {
      if (next === foreground) return;
      foreground = next;
      if (next) void review(release ? trip : null);
      settle();
    },
    check() {
      giveUpOverdue();
      if (trip && expired(trip)) end();
      stopsDue = true;
      void pump();
      publish();
    },
  };
}
