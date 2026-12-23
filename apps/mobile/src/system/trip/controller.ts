import type { departAssignmentRoute, RouteRequest } from "@plannearby/api-contract";
import { haversineMeters } from "@plannearby/domain";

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
 * `pending`: `trip` is captured already, but nothing is sent before its departure is recorded.
 */
export type TripSnapshot = { trip: Trip | null; pending: boolean; departure: Departure | null; state: TripState; checkAt: number | null; locked: boolean; offScreen: OffScreen };

/** "uncertain": no usable answer came back, so the request may still be carried out. */
export type SendOutcome = "ok" | "not_found" | "unauthenticated" | "rate_limited" | "failed" | "uncertain";
/** Its operation id makes a repetition safe: the server answers for the first one instead of recording a second. */
export type DepartRequest = RouteRequest<(typeof departAssignmentRoute)["input"]>;
/** "unanswered": it may have been recorded or not, which only the same request sent again can tell. */
export type DepartAnswer = { readonly state: "recorded"; readonly at: number } | { readonly state: "refused" | "unanswered" };
export type Departure = { readonly assignmentId: string } & (DepartAnswer | { readonly state: "sending" });

/** The only requests a trip makes. */
export interface TripRequests {
  depart: (request: DepartRequest, signal: AbortSignal) => Promise<DepartAnswer>;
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
  /**
   * Call it on the tap: phones let capture go on behind another app only if it began on screen.
   * With `departed`, nothing is sent before the last `depart()` is recorded, and capture ends if it is refused or unanswered at `closesAt`.
   */
  start: (target: TripTarget, departed?: { closesAt: number }) => Promise<TripStart>;
  /** Sent again unchanged on reconnecting, on returning to the app and by `retryDeparture`, and with the positions of a pending trip, until the server gives a definite answer. */
  depart: (request: DepartRequest) => void;
  retryDeparture: () => void;
  /** Call it at check-in, shared trip or not: a departure recorded after that would announce somebody who is already there. */
  dropDeparture: (assignmentId: string) => void;
  /** Ask the person for access. Call it only for something they just did. */
  request: () => Promise<boolean>;
  /** Capture ends at once. Resolves when the server has been asked to remove the point, or cannot be reached. */
  stop: () => Promise<void>;
  getSnapshot: () => TripSnapshot;
  subscribe: (listener: () => void) => () => void;
  /** Whether signing out now would leave a point that only this account can remove. */
  unsettled: () => boolean;
  /** Null while the app is locked, which leaves the last credential to a running trip and to points still to be removed. */
  setLink: (link: TripLink | null) => void;
  /** Signing out: no request is made with this credential any more. Call `stop()` first, since only that removes the point. */
  forget: () => void;
  /** Call on every connection change: a drop and return can arrive as one online event. */
  setOnline: (online: boolean) => void;
  setForeground: (foreground: boolean) => void;
  check: () => void;
}

/** Runs `run` once for every departure recorded from now on, whichever attempt was the one answered. */
export function onDepartureRecorded({ getSnapshot, subscribe }: Pick<TripController, "getSnapshot" | "subscribe">, run: () => void): () => void {
  const recorded = () => {
    const { departure } = getSnapshot();
    return departure?.state === "recorded" ? `${departure.assignmentId}:${departure.at}` : null;
  };
  let last = recorded();
  return subscribe(() => {
    const next = recorded();
    if (next === null || next === last) return;
    last = next;
    run();
  });
}

/**
 * The one trip this phone may be sharing. Everything is driven by positions and app events, because
 * Android pauses JavaScript timers in the background.
 */
export function createTripController({ capture, storage, now = Date.now }: {
  capture: TripCapture; storage: TripStorage; now?: () => number;
}): TripController {
  let trip: SavedTrip | null = null;
  /** Never saved, so that a restart cannot send before the departure is recorded. */
  let pending: SavedTrip | null = null;
  let pendingUntil = 0;
  let departure: { accountId: string; contextId: string; request: DepartRequest; shown: Departure } | null = null;
  let departing: { abort: AbortController; at: number } | null = null;
  let departedAt = 0;
  let stops: PendingStop[] = [];
  let ready = false;
  let loading: Promise<void> | null = null;
  let written: string | null | undefined;
  let writes: Promise<void> = Promise.resolve();

  let link: TripLink | null = null;
  /** The last user's credential while the app is locked or somebody else has signed in over the lock. Never written anywhere. */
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

  let snapshot: TripSnapshot = { trip: null, pending: false, departure: null, state: "off", checkAt: null, locked: false, offScreen: capture.offScreen() };
  const listeners = new Set<() => void>();

  function within(since: number, ms: number) {
    const elapsed = now() - since;
    return elapsed >= 0 && elapsed < ms;
  }

  function expired({ startedAt }: Trip) {
    const elapsed = now() - startedAt;
    return elapsed >= tripLimitMs || elapsed < -clockSlackMs;
  }

  /** Only the account that shared a point can send or remove it. */
  function keyTo({ accountId }: { accountId: string }): TripLink | null {
    return link?.accountId === accountId ? link : held?.accountId === accountId ? held : null;
  }

  function dropHeld() {
    if (!held || busy) return;
    const { accountId } = held;
    const needed = trip?.accountId === accountId || pending?.accountId === accountId
      || stops.some((stop) => stop.accountId === accountId && stop.visibleUntil > now());
    if (!needed) held = null;
  }

  function publish() {
    // Whoever holds a locked phone may see that it shares and stop it, but not for which visit.
    const current = pending ?? trip;
    const running = current !== null && keyTo(current) !== null;
    const freshUntil = running && reached && sent && within(sent.at, liveForMs) ? sent.at + liveForMs : null;
    // A point left by somebody else is none of the signed-in person's business.
    const announced = running ? [] : link ? stops.filter((stop) => stop.accountId === link?.accountId) : locked ? stops : [];
    const goneAt = Math.max(0, ...announced.map((stop) => stop.visibleUntil));
    const removing = goneAt > now();
    const turns = stops.filter(keyTo).flatMap((stop) => [stop.asked ? stop.doubtUntil : 0, held ? stop.visibleUntil : 0]).filter((at) => at > now());
    const checkAt = Math.min(...turns, running ? (trip ?? current).startedAt + tripLimitMs : Infinity,
      pending ? pendingUntil : Infinity, freshUntil ?? Infinity, removing ? goneAt : Infinity);
    const next: TripSnapshot = {
      trip: link ? current : null,
      pending: link !== null && pending !== null,
      departure: link && departure ? departure.shown : null,
      state: running ? freshUntil === null ? "waiting" : "sharing" : removing ? "removing" : "off",
      checkAt: checkAt === Infinity ? null : checkAt,
      locked,
      offScreen: capture.offScreen(),
    };
    if (next.trip === snapshot.trip && next.pending === snapshot.pending && next.departure === snapshot.departure && next.state === snapshot.state && next.checkAt === snapshot.checkAt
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
    if (trip) {
      const { visitId, accountId } = trip;
      trip = null;
      stops = [...stops.filter((stop) => stop.visitId !== visitId), { visitId, accountId, visibleUntil, doubtUntil, asked: false }];
      stopsDue = deliver;
      // A pending trip keeps the watch, and its viewers have seen nothing yet.
      sent = null;
      attemptedAt = null;
      reached = false;
    }
    follow();
    save();
    publish();
  }

  function endAll(deliver = true) {
    pending = null;
    end(deliver);
  }

  function endExpired(): boolean {
    const overdue = pending !== null && (expired(pending) || now() >= pendingUntil);
    if (overdue) pending = null;
    if (trip && expired(trip)) end();
    else if (overdue) { follow(); publish(); }
    else return false;
    return true;
  }

  function begin(next: SavedTrip) {
    end();
    const earlier = stops.find((stop) => stop.visitId === next.visitId);
    visibleUntil = earlier?.visibleUntil ?? 0;
    doubtUntil = earlier?.doubtUntil ?? 0;
    trip = next;
    pending = null;
    stops = stops.filter((stop) => stop !== earlier);
    follow();
    save();
    void pump();
    publish();
  }

  /** Android pauses timers in the background and sets no network timeout, so any event has to give up on a request that hangs. */
  function giveUpOverdue() {
    for (const flight of [asking, departing]) if (flight && !within(flight.at, requestLimitMs)) flight.abort.abort();
  }

  function forgetDeparture() {
    departing?.abort.abort();
    departing = null;
    departure = null;
  }

  async function askDeparture() {
    const current = departure;
    const via = current && keyTo(current);
    if (!via || current.shown.state === "recorded" || current.shown.state === "refused") return;
    const { assignmentId } = current.shown;
    departing?.abort.abort();
    departing = null;
    departedAt = now();
    if (via.offline()) {
      current.shown = { assignmentId, state: "unanswered" };
      publish();
      return;
    }
    const flight = departing = { abort: new AbortController(), at: departedAt };
    const timer = setTimeout(() => flight.abort.abort(), requestLimitMs);
    current.shown = { assignmentId, state: "sending" };
    publish();
    const answer = await via.depart(current.request, flight.abort.signal).catch(() => ({ state: "unanswered" }) as const);
    clearTimeout(timer);
    if (departing !== flight) return;
    departing = null;
    current.shown = { assignmentId, ...answer };
    endExpired();
    if (answer.state === "recorded" && pending) begin(pending);
    else if (answer.state === "refused") {
      pending = null;
      dropHeld();
      follow();
    }
    publish();
  }

  function retryDeparture() {
    if (departure?.shown.state === "unanswered" || (departing && !within(departing.at, requestLimitMs))) void askDeparture();
  }

  function dropDeparture(assignmentId: string) {
    if (departure?.shown.assignmentId !== assignmentId) return;
    forgetDeparture();
    pending = null;
    dropHeld();
    follow();
    publish();
  }

  function depart(request: DepartRequest) {
    if (!link) return;
    forgetDeparture();
    pending = null;
    follow();
    departure = { accountId: link.accountId, contextId: link.contextId, request, shown: { assignmentId: request.params.id, state: "sending" } };
    void askDeparture();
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
    giveUpOverdue();
    if (!endExpired()) {
      // On a weak signal behind another app, positions are the only event left to try again on.
      if (pending && !within(departedAt, requestLimitMs)) retryDeparture();
      if (now() - fix.at > maxFixAgeMs || (fix.accuracyMeters !== null && fix.accuracyMeters > maxAccuracyMeters)) return;
      latest = fix;
    }
    void pump();
  }

  function follow() {
    const current = trip ?? pending;
    if (!current || !keyTo(current) || !(foreground || capture.offScreen() === "continues")) {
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
    const stopThis = () => { active = false; remove?.(); };
    release = stopThis;
    // Whoever is watching has seen nothing since the last watch ended.
    sent = null;
    attemptedAt = null;
    const lost = () => {
      if (release !== stopThis) return;
      stopThis();
      release = null;
      reached = false;
      publish();
    };
    const refused = () => { if (active) { endAll(); void pump(); } };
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
    } else if (outcome === "not_found" || outcome === "unauthenticated") {
      if (outcome === "unauthenticated" && via === held) held = null;
      end(outcome === "not_found");
    } else reached = false;
    publish();
  }

  async function remove(via: TripLink, stop: PendingStop) {
    const settled = now() >= stop.doubtUntil;
    const outcome = await ask((signal) => via.remove(stop.visitId, signal));
    if (outcome === "ok" || outcome === "not_found") {
      stops = settled ? stops.filter((item) => item !== stop) : stops.map((item) => item === stop ? { ...stop, asked: true } : item);
      save();
      publish();
    } else if (outcome === "unauthenticated" && via === held) held = null;
    else if (keyTo(stop) === via) stopsDue = false;
  }

  function nextRequest(): (() => Promise<void>) | null {
    const waiting = stopsDue ? stops.filter((item) => keyTo(item) && (!item.asked || now() >= item.doubtUntil)) : [];
    // A point left by somebody else must not hold up the signed-in person's own.
    const stop = waiting.find((item) => item.accountId === link?.accountId) ?? waiting[0];
    const current = trip;
    const owner = stop ?? current;
    const via = owner && keyTo(owner);
    if (!via || via.offline()) return null;
    if (stop) return () => remove(via, stop);
    const fix = due();
    return current && fix ? () => send(via, current, fix) : null;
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
        dropHeld();
      }
    })();
  }

  function settle() {
    if (!ready) return;
    dropHeld();
    if (link) {
      const { accountId, contextId } = link;
      const foreign = (item: { accountId: string; contextId: string }) => item.accountId !== accountId || item.contextId !== contextId;
      if (pending && foreign(pending)) pending = null;
      if (departure && foreign(departure)) forgetDeparture();
      if (trip && (foreign(trip) || expired(trip))) end();
      // Without its account's credential nobody can remove a point; the server hides it once it expires.
      if (!stops.every(keyTo)) stops = stops.filter(keyTo);
      save();
    }
    stopsDue = true;
    giveUpOverdue();
    follow();
    void pump();
    publish();
  }

  async function stop(): Promise<void> {
    if (!ready) await load();
    endAll();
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
    if (access !== "granted" && watched && (trip === watched || pending === watched)) { endAll(); void pump(); }
    publish();
  }

  async function start(target: TripTarget, departed?: { closesAt: number }): Promise<TripStart> {
    const awaited = departed ? departure : null;
    await load();
    if (!await request()) return "denied";
    if (!link || (departed && (!awaited || awaited !== departure || awaited.shown.state === "refused"))) return "unavailable";
    if (trip?.visitId === target.visitId) return "started";
    const next: SavedTrip = { ...target, startedAt: now(), accountId: link.accountId, contextId: link.contextId };
    if (!departed || awaited?.shown.state === "recorded") {
      begin(next);
      return "started";
    }
    pending = next;
    pendingUntil = departed.closesAt;
    follow();
    publish();
    return "started";
  }

  return {
    start,
    depart,
    retryDeparture,
    dropDeparture,
    request,
    stop,
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    unsettled: () => !ready || trip !== null || pending !== null || stops.length > 0,
    setLink(next: TripLink | null) {
      const unreachable = departure !== null && keyTo(departure) === null;
      if (ready && link && link.accountId !== next?.accountId) held = link;
      else if (held?.accountId === next?.accountId) held = null;
      link = next;
      dropHeld();
      if (next || held) locked = !next;
      if (ready) settle();
      else void load();
      if (unreachable) retryDeparture();
    },
    forget() {
      forgetDeparture();
      link = null;
      held = null;
      locked = false;
      if (ready) endAll(false);
    },
    setOnline(next: boolean) {
      if (next) {
        attemptedAt = null;
        settle();
        // Whatever was under way when the connection dropped may never be answered.
        void askDeparture();
      }
      else { reached = false; publish(); }
    },
    setForeground(next: boolean) {
      if (next === foreground) return;
      foreground = next;
      if (next) void review(release ? trip ?? pending : null);
      settle();
      if (next) retryDeparture();
    },
    check() {
      giveUpOverdue();
      dropHeld();
      endExpired();
      stopsDue = true;
      void pump();
      publish();
    },
  };
}
