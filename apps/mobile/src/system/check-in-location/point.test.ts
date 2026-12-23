import { scopeHeaderSchema } from "@plannearby/api-contract";
import type { SyncRequest } from "@plannearby/api-contract";
import { expect, test } from "bun:test";
import { accountId, context, page, testRepository } from "../../repository/sqlite.test-kit";
import { SyncRunner } from "../../sync/runner";
import { addPoint } from "./point";
import type { PointFix, PointSource } from "./point";

const worker = scopeHeaderSchema.parse({ contextId: context.contextId, role: "worker", businessId: "business" });
const tappedAt = 1_000_000;
const good: PointFix = { latitude: 41.40338, longitude: 2.17403, accuracyMeters: 12, at: tappedAt + 1_500.4, mocked: false };
const saved = { latitude: 41.40338, longitude: 2.17403, accuracyMeters: 12, fixedAt: tappedAt + 1_500 };

function phone() {
  const world = { watches: 0, away: false, fix: (_fix: PointFix) => {}, end: () => {}, leave: () => {} };
  const source: PointSource = {
    request: async () => true, granted: async () => true,
    watch(onFix, onEnd) {
      world.watches++;
      world.fix = onFix;
      world.end = onEnd;
      return () => { world.watches--; };
    },
    onLeave(leave) {
      world.leave = leave;
      if (world.away) leave();
      return () => { world.leave = () => {}; };
    },
  };
  return { world, source };
}

async function checkIn(operationId = "check-in") {
  const kit = await testRepository();
  await kit.repository.enqueueOperation({ kind: "attendance", assignmentId: "assignment", event: "arrival", actualAt: tappedAt, capturedAt: tappedAt, operationId });
  const stored = (table: "outbox" | "attendance_receipts") => {
    const row = kit.database.query<{ value: string }, []>(`SELECT value FROM ${table}`).get();
    return row && JSON.parse(row.value).payload as { actualAt: number; location?: object };
  };
  return { ...kit, operationId, stored };
}

const committed = (operationId: string) => page("done", { context: worker, outcomes: [{ status: "committed", operationId: operationId as never, resultRef: operationId }] });

test("the check-in is queued with the tap time while the point is still awaited, and the point joins it", async () => {
  const { database, repository, operationId, stored } = await checkIn();
  try {
    const { world, source } = phone();
    const added = addPoint(source, repository, { operationId, tappedAt });
    expect(await repository.getAttendanceStatus("assignment")).toMatchObject({ arrival: { status: "saved_on_device", actualAt: tappedAt } });
    expect(stored("outbox")?.location).toBeUndefined();
    world.fix(good);
    expect(await added).toBe(true);
    expect(world.watches).toBe(0);
    expect(stored("outbox")).toMatchObject({ actualAt: tappedAt, location: saved });
  } finally { database.close(); }
});

test("a slow position is given up on, and the check-in is sent without it", async () => {
  const { database, repository, operationId } = await checkIn();
  try {
    const { world, source } = phone();
    expect(await addPoint(source, repository, { operationId, tappedAt }, 5)).toBe(false);
    expect(world.watches).toBe(0);
    world.fix(good);
    const [operation] = (await repository.prepareSyncBatch()).operations;
    expect(operation).toMatchObject({ operationId, payload: { actualAt: tappedAt } });
    expect(operation?.payload).not.toHaveProperty("location");
  } finally { database.close(); }
});

test("poor, made-up and older positions are passed over for a good one", async () => {
  const { database, repository, operationId, stored } = await checkIn();
  try {
    const { world, source } = phone();
    const added = addPoint(source, repository, { operationId, tappedAt });
    world.fix({ ...good, latitude: 1, accuracyMeters: 101 });
    world.fix({ ...good, latitude: 2, accuracyMeters: null });
    world.fix({ ...good, latitude: 3, mocked: true });
    // What the phone last measured for a trip shared on the way.
    world.fix({ ...good, latitude: 4, at: tappedAt - 1_000 });
    world.fix({ ...good, latitude: 5, at: tappedAt + 60_001 });
    world.fix(good);
    expect(await added).toBe(true);
    expect(stored("outbox")?.location).toEqual(saved);
  } finally { database.close(); }
});

test("a refused permission or a failing sensor leaves the check-in as it is", async () => {
  const { database, repository, operationId, stored } = await checkIn();
  try {
    const { world, source } = phone();
    const refused: PointSource = { ...source, watch: () => { throw new Error("no permission"); } };
    expect(await addPoint(refused, repository, { operationId, tappedAt })).toBe(false);
    const ended = addPoint(source, repository, { operationId, tappedAt });
    world.end();
    expect(await ended).toBe(false);
    expect(stored("outbox")).toMatchObject({ actualAt: tappedAt });
    expect(stored("outbox")?.location).toBeUndefined();
  } finally { database.close(); }
});

test("offline, the point waits with its check-in and leaves the phone once that is acknowledged", async () => {
  const { database, mobile, repository, operationId, stored } = await checkIn();
  try {
    const { world, source } = phone();
    const added = addPoint(source, repository, { operationId, tappedAt });
    world.fix(good);
    expect(await added).toBe(true);
    const offline = new SyncRunner(async () => ({ ok: false, error: { code: "NETWORK_ERROR", delivery: "not_sent" } }));
    expect(await offline.refresh(repository)).toMatchObject({ status: "unsent" });
    const reopened = mobile.openScope({ accountId, contextId: worker.contextId });
    const sent: SyncRequest[] = [];
    const online = new SyncRunner(async (request) => {
      sent.push(request);
      return { ok: true, data: committed(operationId), meta: { serverTime: tappedAt, requestId: "request" } };
    });
    expect(await online.refresh(reopened)).toEqual({ status: "confirmed" });
    expect(sent).toMatchObject([{ operations: [{ operationId, payload: { location: saved } }] }]);
    expect(stored("outbox")).toBeNull();
    expect(stored("attendance_receipts")).toEqual({ id: operationId, assignmentId: "assignment", kind: "arrival", actualAt: tappedAt, capturedAt: tappedAt } as never);
  } finally { database.close(); }
});

test("a replay sends the same point, and a check-in that may have been sent takes no other", async () => {
  const { database, repository, operationId, stored } = await checkIn();
  try {
    const { world, source } = phone();
    const added = addPoint(source, repository, { operationId, tappedAt });
    world.fix(good);
    await added;
    expect(await repository.attachAttendanceLocation(operationId, { ...saved, latitude: 9 })).toBe(false);
    const [first] = (await repository.prepareSyncBatch()).operations;
    expect(await repository.attachAttendanceLocation(operationId, { ...saved, latitude: 9 })).toBe(false);
    expect((await repository.prepareSyncBatch()).operations).toEqual([first!]);
    const capture = { kind: "attendance", assignmentId: "assignment", event: "arrival", actualAt: tappedAt, capturedAt: tappedAt, operationId } as const;
    expect(await repository.enqueueOperation(capture)).toBe(operationId as never);
    await repository.applySyncPage(committed(operationId), tappedAt);
    expect(await repository.enqueueOperation(capture)).toBe(operationId as never);
    expect(stored("outbox")).toBeNull();
    expect(await repository.attachAttendanceLocation(operationId, saved)).toBe(false);
  } finally { database.close(); }
});

test.each(["during the wait", "before it begins"])("a phone locked %s sends the check-in at once, and a later position does not hold it up", async (moment) => {
  const { database, repository, operationId, stored } = await checkIn();
  try {
    const { world, source } = phone();
    const order: string[] = [];
    const runner = new SyncRunner(async (request) => {
      order.push("sent");
      expect(request.operations).toMatchObject([{ operationId, payload: { actualAt: tappedAt } }]);
      expect(request.operations[0]?.payload).not.toHaveProperty("location");
      return { ok: true, data: committed(operationId), meta: { serverTime: tappedAt, requestId: "request" } };
    });
    world.away = moment === "before it begins";
    const recorded = addPoint(source, repository, { operationId, tappedAt }).then(async (added) => {
      expect(added).toBe(false);
      return runner.refresh(repository);
    });
    if (!world.away) {
      await Bun.sleep(5);
      expect(order).toEqual([]);
      order.push("locked");
      world.leave();
    }
    world.fix(good);
    expect(await recorded).toEqual({ status: "confirmed" });
    expect(order).toEqual(world.away ? ["sent"] : ["locked", "sent"]);
    expect(world.watches).toBe(0);
    expect(stored("outbox")).toBeNull();
    expect(stored("attendance_receipts")?.location).toBeUndefined();
  } finally { database.close(); }
});

test("a check-in sent before its position arrives keeps none", async () => {
  const { database, repository, operationId, stored } = await checkIn();
  try {
    const { world, source } = phone();
    const added = addPoint(source, repository, { operationId, tappedAt });
    await repository.prepareSyncBatch();
    world.fix(good);
    expect(await added).toBe(false);
    expect(stored("outbox")?.location).toBeUndefined();
  } finally { database.close(); }
});

test("a refused check-in stays for review without its point", async () => {
  const { database, repository, operationId, stored } = await checkIn();
  try {
    await repository.attachAttendanceLocation(operationId, saved);
    await repository.prepareSyncBatch();
    await repository.applySyncPage(page("done", { context: worker, outcomes: [
      { status: "rejected", operationId: operationId as never, error: { code: "CONFLICT" } },
    ] }), tappedAt);
    expect(stored("outbox")).toMatchObject({ actualAt: tappedAt });
    expect(stored("outbox")?.location).toBeUndefined();
  } finally { database.close(); }
});
