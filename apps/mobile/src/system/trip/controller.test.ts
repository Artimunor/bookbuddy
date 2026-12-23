import { expect, test } from "bun:test";
import { createAccountChoice } from "../account-choice";
import { createTripController, lateSendMs, onDepartureRecorded, pointLifeMs, rateLimitedMs, requestLimitMs, tripLimitMs, type DepartAnswer, type DepartRequest, type Fix, type OffScreen, type SendOutcome, type TripLink } from "./controller";

const second = 1_000;
const minute = 60 * second;

function phone(background = false) {
  const world = {
    clock: 1_800_000_000_000,
    stored: null as string | null,
    access: true,
    offline: false,
    /** What Settings hold, against what the app has last read of them. */
    offScreen: (background ? "continues" : "pauses") as OffScreen,
    prompt: null as OffScreen | null,
    answer: (_request: string, _signal: AbortSignal): SendOutcome | Promise<SendOutcome> => "ok",
    requests: [] as string[],
    departed: (async () => ({ state: "refused" })) as (request: DepartRequest, signal: AbortSignal) => Promise<DepartAnswer>,
    departures: [] as DepartRequest[],
    watches: new Set<{ onFix: (fix: Fix) => void; onEnd: (reason: "refused" | "lost") => void }>(),
  };
  let read: OffScreen = world.offScreen;
  const launch = () => createTripController({
    now: () => world.clock,
    storage: {
      read: async () => world.stored,
      write: async (value) => { world.stored = value; },
      remove: async () => { world.stored = null; },
    },
    capture: {
      offScreen: () => read,
      review: async () => { read = world.offScreen; },
      request: async () => {
        if (world.prompt) read = world.offScreen = world.prompt;
        return world.access;
      },
      access: async () => world.access ? "granted" : "refused",
      watch: async (onFix, onEnd) => {
        if (!world.access) return null;
        const watch = { onFix, onEnd };
        world.watches.add(watch);
        return () => { world.watches.delete(watch); };
      },
    },
  });
  const request = async (name: string, signal: AbortSignal) => { world.requests.push(name); return world.answer(name, signal); };
  const link = (accountId = "worker", contextId = "crew"): TripLink => ({
    accountId, contextId, offline: () => world.offline,
    depart: (request, signal) => { world.departures.push(request); return world.departed(request, signal); },
    send: (visitId, _fix, signal) => request(`send ${visitId}`, signal), remove: (visitId, signal) => request(`remove ${visitId}`, signal),
  });
  const connect = (trips: { setOnline: (online: boolean) => void }, online: boolean) => { world.offline = !online; trips.setOnline(online); };
  /** 0.001 degrees of latitude is about 111 m. */
  const move = async (steps: number, fix: Partial<Fix> = {}) => {
    for (const { onFix } of [...world.watches]) {
      onFix({ latitude: 38.7 + steps / 1_000, longitude: -9.1, heading: null, accuracyMeters: 10, at: world.clock, ...fix });
    }
    await settle();
  };
  return { world, launch, link, move, connect };
}

const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

async function sharing(background = false) {
  const kit = phone(background);
  const trips = kit.launch();
  trips.setLink(kit.link());
  expect(await trips.start({ visitId: "visit", assignmentId: "assignment" })).toBe("started");
  await settle();
  await kit.move(0);
  expect(trips.getSnapshot().state).toBe("sharing");
  expect(kit.world.requests).toEqual(["send visit"]);
  kit.world.requests.length = 0;
  return { ...kit, trips };
}

test("updates continue after the starting screen unmounts", async () => {
  const { world, link, launch, move } = phone();
  const trips = launch();
  trips.setLink(link());
  const unmount = trips.subscribe(() => {});
  await trips.start({ visitId: "visit" });
  await settle();
  await move(0);
  unmount();
  world.clock += 20 * second;
  await move(1);
  expect(world.requests).toEqual(["send visit", "send visit"]);
});

test("sends at most every 15 s while moving and every 60 s while standing, and never a stale or vague fix", async () => {
  const { world, move } = await sharing();
  world.clock += 14 * second;
  await move(1);
  expect(world.requests).toEqual([]);
  world.clock += second;
  await move(1);
  expect(world.requests).toHaveLength(1);
  world.clock += 59 * second;
  await move(1);
  expect(world.requests).toHaveLength(1);
  world.clock += second;
  await move(1);
  expect(world.requests).toHaveLength(2);
  world.clock += minute;
  await move(3, { at: world.clock - 31 * second });
  await move(3, { accuracyMeters: 201 });
  expect(world.requests).toHaveLength(2);
});

test("a restart resumes the trip from identifiers alone", async () => {
  const { world, launch, link, move } = await sharing();
  expect(Object.keys(JSON.parse(world.stored!).trip).sort()).toEqual(["accountId", "assignmentId", "contextId", "startedAt", "visitId"]);
  world.watches.clear();
  world.clock += 10 * minute;
  const reopened = launch();
  reopened.setLink(link());
  await settle();
  expect(reopened.getSnapshot()).toMatchObject({ trip: { visitId: "visit" }, state: "waiting" });
  await move(5);
  expect(world.requests).toEqual(["send visit"]);
  expect(reopened.getSnapshot().state).toBe("sharing");
});

test("without background capture, a return resumes capture and sends at once, before the unlock too", async () => {
  const { world, trips, link, move } = await sharing();
  trips.setForeground(false);
  expect(world.watches.size).toBe(0);
  world.clock += second;
  trips.setForeground(true);
  await settle();
  await move(0);
  expect(world.requests).toEqual(["send visit"]);

  trips.setForeground(false);
  trips.setLink(null);
  expect(world.watches.size).toBe(0);
  world.clock += second;
  trips.setForeground(true);
  await settle();
  await move(0);
  expect(trips.getSnapshot().trip).toBeNull();
  expect(world.requests).toEqual(["send visit", "send visit"]);
  trips.setLink(link());
  await settle();
  expect(world.watches.size).toBe(1);
  expect(trips.getSnapshot().state).toBe("sharing");
});

test("a stop during a send waits for it, removes the point and lets no later position out", async () => {
  const { world, trips, move } = await sharing();
  const watch = [...world.watches][0]!;
  let answer = (_outcome: SendOutcome) => {};
  world.answer = (name) => name.startsWith("send") ? new Promise((resolve) => { answer = resolve; }) : "ok";
  world.clock += 20 * second;
  await move(1);
  world.clock += 20 * second;
  await move(2);
  const stopped = trips.stop();
  expect(world.watches.size).toBe(0);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "removing" });
  watch.onFix({ latitude: 39, longitude: -9, heading: null, accuracyMeters: 5, at: world.clock });
  await settle();
  expect(world.requests).toEqual(["send visit"]);
  answer("ok");
  await stopped;
  expect(trips.getSnapshot().state).toBe("off");
  expect(world.requests).toEqual(["send visit", "remove visit"]);
  expect(world.stored).toBeNull();
});

test("a stop made offline survives a restart and is delivered on reconnecting, once", async () => {
  const { world, trips, launch, link, connect } = await sharing();
  connect(trips, false);
  await trips.stop();
  expect(world.requests).toEqual([]);
  expect(JSON.parse(world.stored!)).toEqual({ trip: null, stops: [{ visitId: "visit", accountId: "worker", visibleUntil: world.clock + pointLifeMs, doubtUntil: 0, asked: false }] });
  const reopened = launch();
  connect(reopened, false);
  reopened.setLink(link());
  await settle();
  expect(reopened.getSnapshot().trip).toBeNull();
  connect(reopened, true);
  await settle();
  connect(reopened, true);
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
  expect(world.stored).toBeNull();
});

test("after an offline stop the last point is reported until its removal is confirmed", async () => {
  const { world, trips, move, connect } = await sharing();
  connect(trips, false);
  await trips.stop();
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "removing" });
  world.answer = () => "failed";
  connect(trips, true);
  await settle();
  expect(trips.getSnapshot().state).toBe("removing");
  await move(3);
  expect(world.watches.size).toBe(0);
  world.answer = () => "ok";
  connect(trips, true);
  await settle();
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "off", checkAt: null });
  expect(world.requests).toEqual(["remove visit", "remove visit"]);
});

test("after an offline stop the last point is reported until it expires, 15 minutes after the last accepted send", async () => {
  const { world, trips, launch, link, connect } = await sharing();
  const expiresAt = world.clock + pointLifeMs;
  world.clock += 4 * minute;
  connect(trips, false);
  await trips.stop();
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "removing", checkAt: expiresAt });
  const reopened = launch();
  connect(reopened, false);
  reopened.setLink(link());
  await settle();
  world.clock = expiresAt - 1;
  reopened.check();
  expect(reopened.getSnapshot().state).toBe("removing");
  world.clock += 1;
  reopened.check();
  expect(reopened.getSnapshot().state).toBe("off");
  expect(world.watches.size).toBe(0);
  connect(reopened, true);
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
});

test("a stop after an uncertain send removes the point again once that send can no longer arrive", async () => {
  const { world, trips, move, connect } = await sharing();
  world.answer = (name) => name.startsWith("send") ? "uncertain" : "ok";
  world.clock += 20 * second;
  await move(1);
  const doubtUntil = world.clock + lateSendMs;
  // A later accepted send does not recall the one in doubt.
  world.answer = () => "ok";
  world.clock += 20 * second;
  await move(2);
  world.requests.length = 0;
  await trips.stop();
  expect(world.requests).toEqual(["remove visit"]);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "removing", checkAt: doubtUntil });
  connect(trips, true);
  world.clock = doubtUntil - 1;
  trips.check();
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
  world.clock = doubtUntil;
  trips.check();
  await settle();
  expect(world.requests).toEqual(["remove visit", "remove visit"]);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "off", checkAt: null });
  expect(world.stored).toBeNull();
});

test("a stop during a send that turns out uncertain is repeated, also after a restart", async () => {
  const { world, trips, launch, link, move } = await sharing();
  let answer = (_outcome: SendOutcome) => {};
  world.answer = (name) => name.startsWith("send") ? new Promise((resolve) => { answer = resolve; }) : "ok";
  world.clock += 20 * second;
  await move(1);
  const stopped = trips.stop();
  world.clock += 15 * second;
  answer("uncertain");
  await stopped;
  expect(world.requests).toEqual(["send visit", "remove visit"]);
  const reopened = launch();
  reopened.setLink(link());
  await settle();
  expect(world.requests).toEqual(["send visit", "remove visit"]);
  world.clock = reopened.getSnapshot().checkAt!;
  reopened.check();
  await settle();
  expect(world.requests).toEqual(["send visit", "remove visit", "remove visit"]);
  expect(world.stored).toBeNull();
});

test("a stop made after an uncertain send can no longer arrive is sent once", async () => {
  const { world, trips, move } = await sharing();
  world.answer = (name) => name.startsWith("send") ? "uncertain" : "ok";
  world.clock += 20 * second;
  await move(1);
  world.clock += lateSendMs;
  await trips.stop();
  expect(world.requests).toEqual(["send visit", "remove visit"]);
  expect(world.stored).toBeNull();
});

test("a rate-limited send keeps the trip and holds the next one back, also through a reopening", async () => {
  const { world, trips, move } = await sharing();
  world.answer = () => "rate_limited";
  world.clock += 20 * second;
  await move(1);
  expect(trips.getSnapshot()).toMatchObject({ trip: { visitId: "visit" }, state: "waiting" });
  world.answer = () => "ok";
  world.clock += rateLimitedMs - 1;
  trips.setForeground(false);
  trips.setForeground(true);
  await settle();
  await move(3);
  expect(world.requests).toEqual(["send visit"]);
  world.clock += 1;
  await move(3);
  expect(world.requests).toEqual(["send visit", "send visit"]);
  expect(trips.getSnapshot().state).toBe("sharing");
  await trips.stop();
  expect(world.requests).toEqual(["send visit", "send visit", "remove visit"]);
});

test("a refused stop is retried on reopening rather than in a loop", async () => {
  const { world, trips } = await sharing();
  world.answer = () => "failed";
  await trips.stop();
  expect(world.requests).toEqual(["remove visit"]);
  world.answer = () => "ok";
  trips.setForeground(false);
  trips.setForeground(true);
  await settle();
  expect(world.requests.at(-1)).toBe("remove visit");
  expect(world.stored).toBeNull();
});

test("a failed send keeps the trip, and the next position replaces it", async () => {
  const { world, trips, move } = await sharing();
  world.answer = () => "failed";
  world.clock += 20 * second;
  await move(1);
  expect(trips.getSnapshot()).toMatchObject({ trip: { visitId: "visit" }, state: "waiting" });
  world.answer = () => "ok";
  world.clock += second;
  await move(1);
  expect(world.requests).toHaveLength(1);
  world.clock += 15 * second;
  await move(1);
  expect(world.requests).toEqual(["send visit", "send visit"]);
  expect(trips.getSnapshot().state).toBe("sharing");
});

test("a 404 ends the trip and removes the point it left", async () => {
  const { world, trips, move } = await sharing();
  world.answer = (name) => name.startsWith("send") ? "not_found" : "ok";
  world.clock += 20 * second;
  await move(1);
  expect(trips.getSnapshot().trip).toBeNull();
  expect(world.watches.size).toBe(0);
  expect(world.requests).toEqual(["send visit", "remove visit"]);
});

test("a 401 ends the trip and keeps the stop for the account's next session", async () => {
  const { world, trips, link, move } = await sharing();
  world.answer = () => "unauthenticated";
  world.clock += 20 * second;
  await move(1);
  expect(trips.getSnapshot().trip).toBeNull();
  expect(world.requests).toEqual(["send visit"]);
  world.answer = () => "ok";
  trips.setLink(link());
  await settle();
  expect(world.requests).toEqual(["send visit", "remove visit"]);
});

test("checking in stops the trip while its record is still offline", async () => {
  const { world, trips, move, connect } = await sharing();
  connect(trips, false);
  // w-06 calls stop() on the tap, before the attendance record is even saved.
  void trips.stop();
  expect(world.watches.size).toBe(0);
  expect(trips.getSnapshot().trip).toBeNull();
  await move(4);
  connect(trips, true);
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
});

test("a trip ends after three hours, with or without positions", async () => {
  const { world, trips } = await sharing();
  world.clock += tripLimitMs - 1;
  trips.check();
  expect(trips.getSnapshot().trip).not.toBeNull();
  world.clock += 1;
  trips.check();
  await settle();
  expect(trips.getSnapshot().trip).toBeNull();
  expect(world.requests).toEqual(["remove visit"]);

  const later = await sharing();
  later.world.watches.clear();
  later.world.clock += tripLimitMs + lateSendMs;
  const reopened = later.launch();
  reopened.setLink(later.link());
  await settle();
  expect(reopened.getSnapshot().trip).toBeNull();
  expect(later.world.watches.size).toBe(0);
  expect(later.world.requests).toEqual(["remove visit"]);
});

test("a role switch stops the trip, and one saved by another account is neither resumed nor stopped", async () => {
  const { world, trips, link } = await sharing();
  trips.setLink(link("worker", "foreman"));
  await settle();
  expect(world.watches.size).toBe(0);
  expect(world.requests).toEqual(["remove visit"]);

  const other = await sharing();
  other.world.watches.clear();
  const reopened = other.launch();
  reopened.setLink(other.link("somebody"));
  await settle();
  expect(other.world.watches.size).toBe(0);
  expect(other.world.requests).toEqual([]);
  expect(other.world.stored).toBeNull();
});

test("withdrawn access ends a running trip, and refused access starts none", async () => {
  const { world, trips } = await sharing();
  world.access = false;
  trips.setForeground(false);
  trips.setForeground(true);
  await settle();
  expect(trips.getSnapshot().trip).toBeNull();
  expect(world.requests).toEqual(["remove visit"]);
  expect(await trips.start({ visitId: "visit" })).toBe("denied");
  expect(world.requests).toEqual(["remove visit"]);
});

test("another visit replaces the trip, and the same visit restarted cancels its waiting stop", async () => {
  const { world, trips, connect } = await sharing();
  await trips.start({ visitId: "next" });
  await settle();
  expect(trips.getSnapshot().trip?.visitId).toBe("next");
  expect(world.watches.size).toBe(1);
  expect(world.requests).toEqual(["remove visit"]);
  connect(trips, false);
  await trips.stop();
  await trips.start({ visitId: "next" });
  connect(trips, true);
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
});

test("without fresh positions the trip shows that it waits for a signal", async () => {
  const { world, trips } = await sharing();
  world.clock = trips.getSnapshot().checkAt! - 1;
  trips.check();
  expect(trips.getSnapshot().state).toBe("sharing");
  world.clock += 1;
  trips.check();
  expect(trips.getSnapshot().state).toBe("waiting");
});

test("locked or behind another app, the same watch keeps sending and the visit stays hidden", async () => {
  const { world, trips, link, move } = await sharing(true);
  const watch = [...world.watches][0];
  trips.setForeground(false);
  trips.setLink(null);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "sharing", locked: true });
  world.clock += 20 * second;
  await move(1);
  world.clock += 20 * second;
  await move(2);
  expect(world.requests).toEqual(["send visit", "send visit"]);
  trips.setForeground(true);
  trips.setLink(link());
  await settle();
  expect([...world.watches]).toEqual([watch!]);
  expect(trips.getSnapshot()).toMatchObject({ trip: { visitId: "visit" }, state: "sharing" });
  expect(world.requests).toHaveLength(2);
});

test("a watch lost off screen begins again only on screen", async () => {
  const { world, trips, move } = await sharing(true);
  trips.setForeground(false);
  const watch = [...world.watches][0]!;
  world.watches.clear();
  watch.onEnd("lost");
  await settle();
  trips.check();
  expect(world.watches.size).toBe(0);
  world.clock += second;
  trips.setForeground(true);
  await settle();
  await move(0);
  expect(world.requests).toEqual(["send visit"]);
});

test("a 404 while locked ends capture at once and removes the point", async () => {
  const { world, trips, link, move } = await sharing(true);
  trips.setForeground(false);
  trips.setLink(null);
  world.answer = (name) => name.startsWith("send") ? "not_found" : "failed";
  world.clock += 20 * second;
  await move(1);
  expect(world.watches.size).toBe(0);
  expect(world.requests).toEqual(["send visit", "remove visit"]);
  world.answer = () => "ok";
  trips.setOnline(true);
  await settle();
  expect(world.requests).toEqual(["send visit", "remove visit", "remove visit"]);
  trips.setForeground(true);
  trips.setLink(link());
  await settle();
  expect(world.requests).toEqual(["send visit", "remove visit", "remove visit"]);
});

test("three hours end a locked trip on the next position", async () => {
  const { world, trips, move } = await sharing(true);
  trips.setForeground(false);
  trips.setLink(null);
  world.clock += tripLimitMs;
  await move(1);
  expect(world.watches.size).toBe(0);
  expect(world.requests).toEqual(["remove visit"]);
});

test("signing out drops the credential, even with a stop undelivered", async () => {
  const { world, trips, connect } = await sharing(true);
  connect(trips, false);
  await trips.stop();
  trips.forget();
  trips.setLink(null);
  connect(trips, true);
  trips.check();
  await settle();
  expect(world.requests).toEqual([]);

  const slow = await sharing(true);
  let answer = (_outcome: SendOutcome) => {};
  slow.world.answer = () => new Promise((resolve) => { answer = resolve; });
  const stopped = slow.trips.stop();
  await settle();
  // Signing out does not wait for a slow removal for ever.
  slow.trips.forget();
  slow.trips.setLink(null);
  answer("uncertain");
  await stopped;
  slow.trips.setOnline(true);
  await settle();
  expect(slow.world.requests).toEqual(["remove visit"]);
});

test("a switch of role while locked stops the trip and its credential with it", async () => {
  const { world, trips, link, move } = await sharing(true);
  trips.setLink(null);
  trips.setLink(link("worker", "foreman"));
  await settle();
  expect(world.watches.size).toBe(0);
  trips.setLink(null);
  world.clock += 20 * second;
  await move(1);
  trips.check();
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
});

test("with timers paused, the next position gives up on a send that hangs", async () => {
  const { world, trips, move } = await sharing(true);
  trips.setForeground(false);
  world.answer = (_name, signal) => new Promise((resolve) => { signal.addEventListener("abort", () => resolve("uncertain")); });
  world.clock += 20 * second;
  await move(1);
  world.clock += requestLimitMs - 1;
  await move(2);
  expect(world.requests).toEqual(["send visit"]);
  world.clock += second;
  world.answer = () => "ok";
  await move(3);
  expect(world.requests).toEqual(["send visit", "send visit"]);
});

test("access withdrawn in Settings ends a trip whose watch went on", async () => {
  const { world, trips } = await sharing(true);
  trips.setForeground(false);
  world.access = false;
  trips.setForeground(true);
  await settle();
  expect(trips.getSnapshot().trip).toBeNull();
  expect(world.watches.size).toBe(0);
  expect(world.requests).toEqual(["remove visit"]);
});

test("each account keeps its own last answer to sharing", async () => {
  const saved = new Map<string, string>();
  const choice = createAccountChoice("share", { read: async (key) => saved.get(key) ?? null, write: async (key, value) => { saved.set(key, value); } });
  await choice.write("worker", false);
  expect(await choice.read("worker")).toBe(false);
  expect(await choice.read("somebody")).toBeNull();
  await choice.write("worker", true);
  expect(await choice.read("worker")).toBe(true);
});

test("a locked app can stop its trip, and then shows nothing", async () => {
  const { world, trips, move } = await sharing(true);
  trips.setForeground(false);
  trips.setLink(null);
  trips.setForeground(true);
  await settle();
  expect(JSON.stringify(trips.getSnapshot())).not.toContain("visit");
  await trips.stop();
  expect(world.watches.size).toBe(0);
  await move(3);
  expect(world.requests).toEqual(["remove visit"]);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "off", checkAt: null });
});

test("an offline stop is delivered on reconnecting while still locked, whether the stop or the lock came first", async () => {
  for (const lockedFirst of [true, false]) {
    const { world, trips, link, connect, move } = await sharing(true);
    connect(trips, false);
    if (lockedFirst) trips.setLink(null);
    await trips.stop();
    if (!lockedFirst) trips.setLink(null);
    trips.setForeground(false);
    expect(world.watches.size).toBe(0);
    expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "removing", locked: true });
    world.answer = () => "failed";
    world.clock += minute;
    connect(trips, true);
    await settle();
    await move(3);
    expect(trips.getSnapshot().state).toBe("removing");
    world.answer = () => "ok";
    connect(trips, true);
    await settle();
    await move(4);
    expect(trips.getSnapshot()).toMatchObject({ state: "off", checkAt: null });
    connect(trips, true);
    trips.setForeground(true);
    trips.setLink(link());
    await settle();
    expect(world.requests).toEqual(["remove visit", "remove visit"]);
    expect(world.stored).toBeNull();
  }
});

test("a credential kept for a removal is unused once the point has expired", async () => {
  const { world, trips, link, connect } = await sharing(true);
  connect(trips, false);
  await trips.stop();
  trips.setLink(null);
  world.clock = trips.getSnapshot().checkAt!;
  connect(trips, true);
  await settle();
  expect(world.requests).toEqual([]);
  expect(trips.getSnapshot()).toMatchObject({ state: "off", checkAt: null });
  trips.setLink(link());
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
});

test("a refused credential is not used again while locked", async () => {
  const { world, trips, connect } = await sharing(true);
  trips.setLink(null);
  world.answer = () => "unauthenticated";
  await trips.stop();
  connect(trips, true);
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
  expect(trips.getSnapshot()).toMatchObject({ state: "removing", locked: true });
});

test("another account signing in over the lock ends the trip, and only its own credential removes the point", async () => {
  const { world, trips, link, move } = await sharing(true);
  const used: string[] = [];
  const signedIn = (accountId: string): TripLink => ({
    ...link(accountId),
    send: async (visitId) => { used.push(`${accountId} sends ${visitId}`); return "ok"; },
    remove: async (visitId) => { used.push(`${accountId} removes ${visitId}`); return world.answer(visitId, new AbortController().signal); },
  });
  trips.setLink(signedIn("worker"));
  trips.setLink(null);
  world.answer = () => "failed";
  trips.setLink(signedIn("somebody"));
  expect(world.watches.size).toBe(0);
  await settle();
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "off", locked: false });
  expect(used).toEqual(["worker removes visit"]);

  await trips.start({ visitId: "own" });
  await settle();
  await move(0);
  world.answer = () => "ok";
  trips.setOnline(true);
  await settle();
  trips.setOnline(true);
  await settle();
  expect(used).toEqual(["worker removes visit", "somebody sends own", "worker removes visit"]);
  expect(trips.getSnapshot()).toMatchObject({ trip: { visitId: "own" }, state: "sharing" });
});

const departRequest = (visit = "visit"): DepartRequest => ({ params: { id: `${visit}-assignment` },
  body: { operationId: `${visit}-op`, payload: { id: `${visit}-departure`, band: { startsAt: 1, endsAt: 2 }, expectedAudience: "crew_only" } } } as DepartRequest);

/** The worker taps "On my way" and the server has not answered yet. */
async function departing() {
  const kit = phone(true);
  const { world } = kit;
  const trips = kit.launch();
  trips.setLink(kit.link());
  const answers: ((answer: DepartAnswer) => void)[] = [];
  world.departed = (_request, signal) => new Promise((resolve) => {
    answers.push(resolve);
    signal.addEventListener("abort", () => resolve({ state: "unanswered" }));
  });
  trips.depart(departRequest());
  expect(await trips.start({ visitId: "visit" }, { closesAt: world.clock + 60 * minute })).toBe("started");
  await settle();
  return { ...kit, trips, answer: async (state: "recorded" | "refused" | "unanswered") => {
    answers.at(-1)!(state === "recorded" ? { state, at: world.clock } : { state });
    await settle();
  } };
}

/** Records each operation once, however often it arrives, and tells the customer about the first. */
function server(world: Awaited<ReturnType<typeof departing>>["world"]) {
  const recorded = new Map<string, number>();
  const notices: string[] = [];
  world.departed = async ({ body: { operationId } }) => {
    const known = recorded.get(operationId);
    if (known !== undefined) return { state: "recorded", at: known };
    if (!recorded.size) notices.push(operationId);
    recorded.set(operationId, world.clock);
    return { state: "recorded", at: world.clock };
  };
  return { recorded, notices };
}

test("maps opened before the server answers: capture is already on, and the first position leaves once the departure is recorded", async () => {
  const { world, trips, answer, move } = await departing();
  expect(world.watches.size).toBe(1);
  trips.setForeground(false);
  await move(0);
  world.clock += 10 * second;
  await move(1);
  expect(world.requests).toEqual([]);
  expect(world.stored).toBeNull();
  expect(trips.getSnapshot()).toMatchObject({ trip: { visitId: "visit" }, pending: true, state: "waiting", departure: { state: "sending" } });
  await answer("recorded");
  expect(world.requests).toEqual(["send visit"]);
  expect(trips.getSnapshot()).toMatchObject({ trip: { visitId: "visit" }, pending: false, state: "sharing", departure: { state: "recorded", at: world.clock } });
  world.clock += 20 * second;
  await move(2);
  expect(world.requests).toEqual(["send visit", "send visit"]);
});

test("an accepted departure syncs exactly once, answered at once or by a resend, and a refused one never", async () => {
  const syncs = (trips: Parameters<typeof onDepartureRecorded>[0]) => {
    const counted = { count: 0, stop: () => {} };
    counted.stop = onDepartureRecorded(trips, () => { counted.count++; });
    return counted;
  };
  const first = await departing();
  const counted = syncs(first.trips);
  expect(counted.count).toBe(0);
  await first.answer("recorded");
  expect(counted.count).toBe(1);
  await first.move(1);
  first.world.clock += 20 * second;
  await first.move(2);
  first.trips.setForeground(false);
  first.trips.setForeground(true);
  await settle();
  expect(counted.count).toBe(1);
  counted.stop();
  // Mounted again, it does not repeat a departure that is already known.
  const again = syncs(first.trips);
  first.world.clock += 20 * second;
  await first.move(3);
  expect(again.count).toBe(0);

  const lost = await departing();
  const resent = syncs(lost.trips);
  await lost.answer("unanswered");
  expect(resent.count).toBe(0);
  server(lost.world);
  lost.trips.retryDeparture();
  await settle();
  expect(resent.count).toBe(1);

  const refused = await departing();
  const none = syncs(refused.trips);
  await refused.answer("refused");
  expect(none.count).toBe(0);
});

test("a refused departure ends capture and sends nothing, neither held nor later", async () => {
  const { world, trips, answer, move } = await departing();
  await move(0);
  const watch = [...world.watches][0]!;
  await answer("refused");
  expect(world.watches.size).toBe(0);
  watch.onFix({ latitude: 39, longitude: -9, heading: null, accuracyMeters: 5, at: world.clock });
  trips.setOnline(true);
  trips.retryDeparture();
  await settle();
  expect(world.departures).toHaveLength(1);
  expect(world.requests).toEqual([]);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, pending: false, state: "off", departure: { state: "refused" } });
  expect(trips.unsettled()).toBe(false);
});

test("a departure that was recorded although its answer was lost is confirmed on reconnecting, and starts sharing", async () => {
  const { world, trips, answer, move, connect } = await departing();
  const { recorded, notices } = server(world);
  await world.departed(departRequest(), new AbortController().signal);
  world.departures.length = 0;
  await answer("unanswered");
  connect(trips, false);
  trips.setForeground(false);
  await move(0);
  world.clock += 20 * second;
  await move(1);
  expect(world.departures).toEqual([]);
  expect(world.requests).toEqual([]);
  expect(world.stored).toBeNull();
  expect(trips.getSnapshot()).toMatchObject({ trip: { visitId: "visit" }, pending: true, departure: { state: "unanswered" } });
  connect(trips, true);
  await settle();
  expect(world.departures).toEqual([departRequest()]);
  expect(world.requests).toEqual(["send visit"]);
  connect(trips, true);
  trips.setForeground(true);
  trips.retryDeparture();
  await settle();
  expect(world.departures).toHaveLength(1);
  expect([...recorded.keys()]).toEqual(["visit-op"]);
  expect(notices).toEqual(["visit-op"]);
});

test("a departure that never arrived is sent again unchanged on return and by the button, once each, until it is recorded", async () => {
  const { world, trips, answer, move } = await departing();
  await answer("unanswered");
  const { recorded, notices } = server(world);
  const working = world.departed;
  world.departed = async () => ({ state: "unanswered" });
  trips.setForeground(false);
  await move(0);
  trips.check();
  await settle();
  expect(world.departures).toHaveLength(1);
  trips.setForeground(true);
  await settle();
  expect(world.departures).toHaveLength(2);
  expect(trips.getSnapshot()).toMatchObject({ pending: true, departure: { state: "unanswered" } });
  world.departed = working;
  trips.retryDeparture();
  await settle();
  expect(world.departures).toEqual([departRequest(), departRequest(), departRequest()]);
  expect(world.requests).toEqual(["send visit"]);
  expect(recorded.size).toBe(1);
  expect(notices).toHaveLength(1);
});

test("with timers paused, a departure that hangs is given up after its limit, and a reconnect does not wait for it", async () => {
  const { world, trips, move } = await departing();
  trips.setForeground(false);
  world.clock += requestLimitMs - 1;
  await move(0);
  expect(trips.getSnapshot().departure?.state).toBe("sending");
  world.clock += 1;
  trips.check();
  await settle();
  expect(trips.getSnapshot()).toMatchObject({ pending: true, departure: { state: "unanswered" } });
  trips.retryDeparture();
  await settle();
  const { recorded } = server(world);
  trips.setOnline(true);
  await settle();
  expect(world.departures).toHaveLength(3);
  expect(recorded.size).toBe(1);
  expect(trips.getSnapshot()).toMatchObject({ pending: false, departure: { state: "recorded" } });
});

test("off screen with the server down and the network still reported, positions retry the departure at most every 15 s until sharing starts", async () => {
  const { world, trips, move } = await departing();
  trips.setForeground(false);
  world.clock += requestLimitMs;
  await move(0);
  expect(world.departures).toHaveLength(2);
  world.departed = async () => ({ state: "unanswered" });
  for (let step = 0; step < 12; step++) {
    world.clock += 5 * second;
    await move(step);
  }
  expect(world.departures).toHaveLength(6);
  expect(world.requests).toEqual([]);
  const { recorded, notices } = server(world);
  for (let step = 0; step < 6; step++) {
    world.clock += 5 * second;
    await move(step);
  }
  expect(world.departures).toEqual(Array.from({ length: 7 }, () => departRequest()));
  expect([...recorded.keys()]).toEqual(["visit-op"]);
  expect(notices).toEqual(["visit-op"]);
  expect(trips.getSnapshot()).toMatchObject({ pending: false, state: "sharing" });
  expect(world.requests[0]).toBe("send visit");
});

test("a check-in drops the unanswered departure, shared or not, and never one of another assignment", async () => {
  for (const shared of [true, false]) {
    const { world, trips, answer, move } = await departing();
    if (!shared) await trips.stop();
    await answer("unanswered");
    const { recorded } = server(world);
    trips.dropDeparture("visit-assignment");
    expect(world.watches.size).toBe(0);
    trips.setOnline(true);
    trips.setForeground(false);
    trips.setForeground(true);
    trips.retryDeparture();
    await settle();
    await move(1);
    expect(recorded.size).toBe(0);
    expect(world.requests).toEqual([]);
    expect(trips.getSnapshot()).toMatchObject({ trip: null, departure: null, state: "off" });
  }
  const { world, trips, answer } = await departing();
  await answer("unanswered");
  const { recorded } = server(world);
  trips.dropDeparture("other-assignment");
  trips.setOnline(true);
  await settle();
  expect(recorded.size).toBe(1);
});

test("a reconnect of the locked phone sends the departure again and then shares", async () => {
  const { world, trips, link, answer, move } = await departing();
  await answer("unanswered");
  trips.setForeground(false);
  trips.setLink(null);
  await move(0);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, departure: null, state: "waiting", locked: true });
  const { recorded, notices } = server(world);
  trips.setOnline(true);
  await settle();
  expect(world.requests).toEqual(["send visit"]);
  trips.setForeground(true);
  trips.setLink(link());
  await settle();
  expect(world.departures).toHaveLength(2);
  expect(recorded.size).toBe(1);
  expect(notices).toHaveLength(1);
  expect(trips.getSnapshot()).toMatchObject({ trip: { visitId: "visit" }, state: "sharing", departure: { state: "recorded" } });
});

test("a departure without sharing leaves the locked app no credential and is sent again after the unlock", async () => {
  const { world, launch, link } = phone(true);
  const trips = launch();
  trips.setLink(link());
  world.departed = async () => ({ state: "unanswered" });
  trips.depart(departRequest());
  await settle();
  trips.setLink(null);
  trips.setOnline(true);
  await settle();
  expect(world.departures).toHaveLength(1);
  server(world);
  trips.setLink(link());
  await settle();
  expect(world.departures).toHaveLength(2);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "off", departure: { state: "recorded" } });
  expect(world.watches.size).toBe(0);
});

test("a stop while the departure is unanswered ends sharing for good, and the departure is still recorded once", async () => {
  const { world, trips, answer, move } = await departing();
  await move(0);
  await answer("unanswered");
  await trips.stop();
  expect(world.watches.size).toBe(0);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, pending: false, state: "off", departure: { state: "unanswered" } });
  const { recorded } = server(world);
  trips.setOnline(true);
  await settle();
  await move(1);
  expect(recorded.size).toBe(1);
  expect(world.watches.size).toBe(0);
  expect(world.requests).toEqual([]);
});

test("a stop, a sign-out or a role switch before the answer wins over a later recording", async () => {
  for (const leave of ["stop", "forget", "switch"] as const) {
    const { world, trips, link, answer, move } = await departing();
    await move(0);
    if (leave === "stop") void trips.stop();
    else if (leave === "forget") trips.forget();
    else trips.setLink(link("worker", "foreman"));
    expect(world.watches.size).toBe(0);
    await answer("recorded");
    trips.setOnline(true);
    await settle();
    await move(1);
    expect(world.departures).toHaveLength(1);
    expect(world.requests).toEqual([]);
    expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "off" });
  }
});

test("the closing of the trip window ends a pending trip", async () => {
  const { world, trips, answer, move } = await departing();
  await answer("unanswered");
  const closesAt = trips.getSnapshot().checkAt!;
  expect(closesAt).toBe(world.clock + 60 * minute);
  world.clock = closesAt - 1;
  await move(0);
  expect(world.watches.size).toBe(1);
  world.clock = closesAt;
  await move(0);
  expect(world.watches.size).toBe(0);
  server(world);
  trips.setOnline(true);
  await settle();
  expect(world.requests).toEqual([]);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "off" });
});

test("a departure for the next visit replaces the running trip only once it is recorded", async () => {
  for (const state of ["recorded", "refused"] as const) {
    const { world, trips, move } = await sharing(true);
    let answer = (_answer: DepartAnswer) => {};
    world.departed = () => new Promise((resolve) => { answer = resolve; });
    trips.depart(departRequest("next"));
    await trips.start({ visitId: "next" }, { closesAt: world.clock + 60 * minute });
    world.clock += 20 * second;
    await move(1);
    expect(world.requests).toEqual(["send visit"]);
    answer(state === "recorded" ? { state, at: world.clock } : { state });
    await settle();
    world.clock += 20 * second;
    await move(2);
    expect(world.watches.size).toBe(1);
    expect(world.requests).toEqual(state === "recorded" ? ["send visit", "remove visit", "send next"] : ["send visit", "send visit"]);
  }
});

test("after signing out nothing about the trip is announced", async () => {
  const { trips, connect } = await sharing(true);
  connect(trips, false);
  await trips.stop();
  trips.forget();
  trips.setLink(null);
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "off", checkAt: null, locked: false });
});

test("with notifications refused, sharing starts but pauses off screen", async () => {
  const { world, launch, link, move } = phone(true);
  world.offScreen = "asks";
  world.prompt = "refused";
  const trips = launch();
  trips.setLink(link());
  await settle();
  expect(trips.getSnapshot().offScreen).toBe("asks");
  expect(await trips.start({ visitId: "visit" })).toBe("started");
  await settle();
  expect(trips.getSnapshot().offScreen).toBe("refused");
  await move(0);
  trips.setForeground(false);
  expect(world.watches.size).toBe(0);
  world.clock += 20 * second;
  await move(1);
  expect(world.requests).toEqual(["send visit"]);
  trips.setForeground(true);
  await settle();
  await move(1);
  expect(world.requests).toEqual(["send visit", "send visit"]);
});

test("notifications allowed or withdrawn in Settings during a trip count from the next return", async () => {
  const { world, trips } = await sharing(true);
  world.offScreen = "refused";
  trips.setForeground(false);
  trips.setForeground(true);
  await settle();
  expect(trips.getSnapshot()).toMatchObject({ trip: { visitId: "visit" }, offScreen: "refused" });
  trips.setForeground(false);
  expect(world.watches.size).toBe(0);
  world.offScreen = "continues";
  trips.setForeground(true);
  await settle();
  expect(trips.getSnapshot().offScreen).toBe("continues");
  trips.setForeground(false);
  expect(world.watches.size).toBe(1);
});
