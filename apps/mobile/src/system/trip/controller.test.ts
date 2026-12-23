import { expect, test } from "bun:test";
import { createTripController, lateSendMs, pointLifeMs, rateLimitedMs, tripLimitMs, type Fix, type SendOutcome, type TripLink } from "./controller";

const second = 1_000;
const minute = 60 * second;

function phone() {
  const world = {
    clock: 1_800_000_000_000,
    stored: null as string | null,
    access: true,
    answer: (_request: string): SendOutcome | Promise<SendOutcome> => "ok",
    requests: [] as string[],
    watches: new Set<{ onFix: (fix: Fix) => void; onEnd: (reason: "refused" | "lost") => void }>(),
  };
  const launch = () => createTripController({
    now: () => world.clock,
    storage: {
      read: async () => world.stored,
      write: async (value) => { world.stored = value; },
      remove: async () => { world.stored = null; },
    },
    capture: {
      request: async () => world.access,
      watch: async (onFix, onEnd) => {
        if (!world.access) return null;
        const watch = { onFix, onEnd };
        world.watches.add(watch);
        return () => { world.watches.delete(watch); };
      },
    },
  });
  const request = async (name: string) => { world.requests.push(name); return world.answer(name); };
  const link = (accountId = "worker", contextId = "crew"): TripLink => ({
    accountId, contextId, send: (visitId) => request(`send ${visitId}`), remove: (visitId) => request(`remove ${visitId}`),
  });
  /** 0.001 degrees of latitude is about 111 m. */
  const move = async (steps: number, fix: Partial<Fix> = {}) => {
    for (const { onFix } of [...world.watches]) {
      onFix({ latitude: 38.7 + steps / 1_000, longitude: -9.1, heading: null, accuracyMeters: 10, at: world.clock, ...fix });
    }
    await settle();
  };
  return { world, launch, link, move };
}

const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

async function sharing() {
  const kit = phone();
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

test("a return from the background, and an unlock, resume capture and send at once", async () => {
  const { world, trips, link, move } = await sharing();
  trips.setForeground(false);
  expect(world.watches.size).toBe(0);
  world.clock += second;
  trips.setForeground(true);
  await settle();
  await move(0);
  expect(world.requests).toEqual(["send visit"]);

  trips.setLink(null);
  expect(world.watches.size).toBe(0);
  expect(trips.getSnapshot().trip).toBeNull();
  world.clock += second;
  trips.setLink(link());
  await settle();
  await move(0);
  expect(world.requests).toEqual(["send visit", "send visit"]);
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
  const { world, trips, launch, link } = await sharing();
  trips.setOnline(false);
  await trips.stop();
  expect(world.requests).toEqual([]);
  expect(JSON.parse(world.stored!)).toEqual({ trip: null, stops: [{ visitId: "visit", accountId: "worker", visibleUntil: world.clock + pointLifeMs, doubtUntil: 0, asked: false }] });
  const reopened = launch();
  reopened.setOnline(false);
  reopened.setLink(link());
  await settle();
  expect(reopened.getSnapshot().trip).toBeNull();
  reopened.setOnline(true);
  await settle();
  reopened.setOnline(true);
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
  expect(world.stored).toBeNull();
});

test("after an offline stop the last point is reported until its removal is confirmed", async () => {
  const { world, trips, move } = await sharing();
  trips.setOnline(false);
  await trips.stop();
  expect(trips.getSnapshot()).toMatchObject({ trip: null, state: "removing" });
  world.answer = () => "failed";
  trips.setOnline(true);
  await settle();
  expect(trips.getSnapshot().state).toBe("removing");
  await move(3);
  expect(world.watches.size).toBe(0);
  world.answer = () => "ok";
  trips.setOnline(true);
  await settle();
  expect(trips.getSnapshot()).toEqual({ trip: null, state: "off", checkAt: null });
  expect(world.requests).toEqual(["remove visit", "remove visit"]);
});

test("after an offline stop the last point is reported until it expires, 15 minutes after the last accepted send", async () => {
  const { world, trips, launch, link } = await sharing();
  const expiresAt = world.clock + pointLifeMs;
  world.clock += 4 * minute;
  trips.setOnline(false);
  await trips.stop();
  expect(trips.getSnapshot()).toEqual({ trip: null, state: "removing", checkAt: expiresAt });
  const reopened = launch();
  reopened.setOnline(false);
  reopened.setLink(link());
  await settle();
  world.clock = expiresAt - 1;
  reopened.check();
  expect(reopened.getSnapshot().state).toBe("removing");
  world.clock += 1;
  reopened.check();
  expect(reopened.getSnapshot().state).toBe("off");
  expect(world.watches.size).toBe(0);
  reopened.setOnline(true);
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
});

test("a stop after an uncertain send removes the point again once that send can no longer arrive", async () => {
  const { world, trips, move } = await sharing();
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
  expect(trips.getSnapshot()).toEqual({ trip: null, state: "removing", checkAt: doubtUntil });
  trips.setOnline(true);
  world.clock = doubtUntil - 1;
  trips.check();
  await settle();
  expect(world.requests).toEqual(["remove visit"]);
  world.clock = doubtUntil;
  trips.check();
  await settle();
  expect(world.requests).toEqual(["remove visit", "remove visit"]);
  expect(trips.getSnapshot()).toEqual({ trip: null, state: "off", checkAt: null });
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
  const { world, trips, move } = await sharing();
  trips.setOnline(false);
  // w-06 calls stop() on the tap, before the attendance record is even saved.
  void trips.stop();
  expect(world.watches.size).toBe(0);
  expect(trips.getSnapshot().trip).toBeNull();
  await move(4);
  trips.setOnline(true);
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

test("a role switch stops the trip; another account neither resumes nor stops it", async () => {
  const { world, trips, link } = await sharing();
  trips.setLink(link("worker", "foreman"));
  await settle();
  expect(world.watches.size).toBe(0);
  expect(world.requests).toEqual(["remove visit"]);

  const other = await sharing();
  other.trips.setLink(other.link("somebody"));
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
  const { world, trips } = await sharing();
  await trips.start({ visitId: "next" });
  await settle();
  expect(trips.getSnapshot().trip?.visitId).toBe("next");
  expect(world.watches.size).toBe(1);
  expect(world.requests).toEqual(["remove visit"]);
  trips.setOnline(false);
  await trips.stop();
  await trips.start({ visitId: "next" });
  trips.setOnline(true);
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
