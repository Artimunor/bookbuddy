import { attachmentIdSchema, crewAvailabilitySchema, mediaStageIdSchema, operationIdSchema, submitRequestRoute } from "@plannearby/api-contract";
import type { MediaCaller } from "@plannearby/api-contract";
import { expect, test } from "bun:test";
import { RemoteRead } from "../api/requests";
import { draftExpiresAfter } from "./cache";
import type { HistoryChange } from "./history";
import { createMemoryExecutor } from "./memory";
import { MobileRepository } from "./repository";
import type { DraftKey, DraftValue, NewOperation, ScopedRepository } from "./repository";
import { projection } from "./schema";
import { accountId, notification, page, testRepository } from "./sqlite.test-kit";

const asOf = Date.parse("2026-12-23T10:00:00Z");
const deleted = (groups: Extract<HistoryChange, { kind: "deleted" }>["groups"]): HistoryChange => ({ kind: "deleted", groups, asOf, membershipIds: ["mine"] });

function phone() {
  const disk = createMemoryExecutor();
  let id = 0;
  const mobile = new MobileRepository(disk, () => `op-${++id}`, () => asOf, async () => {}, true);
  const worker = mobile.openScope({ accountId, contextId: "worker" }, "worker");
  const foreman = mobile.openScope({ accountId, contextId: "foreman" }, "foreman");
  const customer = mobile.openScope({ accountId, contextId: "customer" }, "customer");
  const stranger = mobile.openScope({ accountId: "someone-else", contextId: "stranger" }, "worker");
  const save = (kind: string, context_id: string, rowId: string, data: unknown, account_id = accountId) => disk.transaction((db) =>
    db.put(projection, { account_id, context_id, kind, id: rowId, value: JSON.stringify({ data, confirmedAt: asOf, authorizedAt: asOf }) }));
  const stored = async () => (await disk.read((db) => db.select(projection, {}))).map(({ context_id, kind, id: rowId }) => `${context_id} ${kind} ${rowId}`).sort();
  return { worker, foreman, customer, stranger, save, stored };
}

const notices = (...ids: string[]) => ({ items: ids.map((id) => ({ id, kind: "offer", createdAt: 1, readAt: 2 })), page: { cursor: null, hasMore: false } });
const list = (audience: string, segment = "past") => ({ audience, segment, items: [] });

test("deleted notices leave the cache of every role, and nothing else does", async () => {
  const { worker, foreman, customer, stranger, save, stored } = phone();
  for (const repo of [worker, foreman, customer]) {
    await repo.applySyncPage(page("cursor", { context: { ...page("x").context, contextId: repo.scope.contextId as never },
      upserts: [notification("gone", 5), notification("kept", null)] }), asOf);
  }
  await save("notification", "stranger", "gone", {}, "someone-else");
  await save("read:notification", "worker", "[\"worker\",null]", notices("kept", "gone"));
  await save("read:notification", "worker", "[\"worker\",\"next\"]", notices("older"));
  await save("read:home", "worker", "[null]", { audience: "worker" });

  await worker.forgetHistory(deleted({ notices: ["gone"] }));

  expect(await stored()).toEqual(["foreman notification kept", "stranger notification gone", "worker notification kept",
    "worker read:home [null]", "worker read:notification [\"worker\",\"next\"]"]);
  // A customer's rows are kept in memory only.
  expect(await customer.getProjection("notification", "gone")).toBeNull();
  expect(await customer.getProjection("notification", "kept")).not.toBeNull();
  expect(stranger.visibilityGeneration).toBe(0);
});

test("a deleted place takes only the pages read for it", async () => {
  const { worker, save, stored } = phone();
  await save("read:home", "a", "[null]", { audience: "customer", place: { placeId: "gone" } });
  await save("read:home", "b", "[\"gone\"]", { audience: "customer", place: null });
  await save("read:home", "c", "[null]", { audience: "customer", place: { placeId: "kept" } });
  await save("read:jobs_list", "a", "[\"past\",\"gone\",null]", list("customer"));
  await save("read:jobs_list", "a", "[\"past\",\"kept\",null]", list("customer"));
  await worker.forgetHistory(deleted({ places: ["gone"] }));
  expect(await stored()).toEqual(["a read:jobs_list [\"past\",\"kept\",null]", "c read:home [null]"]);
});

test("deleted hours take only the person's own past weeks, whichever role cached them", async () => {
  const { worker, save, stored } = phone();
  const week = (membershipId: string, first: number, set: boolean) => crewAvailabilitySchema.parse({ membershipId, businessId: "business", siteZone: "Europe/Madrid",
    days: Array.from({ length: 7 }, (_, index) => ({ date: `2026-12-${first + index}`, revision: 1, confirmedShifts: [],
      preference: set ? { kind: "unavailable", savedAt: 1, source: "worker" } : { kind: "not_set" } })) });
  await save("read:crew_availability", "worker", "past", week("mine", 14, true));
  await save("read:crew_availability", "foreman", "past", week("mine", 14, true));
  await save("read:crew_availability", "foreman", "a colleague's", week("theirs", 14, true));
  await save("read:crew_availability", "worker", "never set", week("mine", 14, false));
  await save("read:crew_availability", "worker", "to come", week("mine", 23, true));
  await worker.forgetHistory(deleted({ availability: ["interval"] }));
  expect(await stored()).toEqual(["foreman read:crew_availability a colleague's", "worker read:crew_availability never set", "worker read:crew_availability to come"]);
});

test("hiding past lists drops the person's own past pages and leaves the business's", async () => {
  const { worker, save, stored } = phone();
  await save("read:shift_agenda", "worker", "past", { segment: "past", rows: [] });
  await save("read:shift_agenda", "worker", "upcoming", { segment: "upcoming", rows: [] });
  await save("read:jobs_list", "worker", "own", list("worker"));
  await save("read:jobs_list", "foreman", "business", list("foreman"));
  await worker.forgetHistory({ kind: "past_lists" });
  expect(await stored()).toEqual(["foreman read:jobs_list business", "worker read:shift_agenda upcoming"]);
});

test("queued work and drafts survive a deletion of every group", async () => {
  const { worker } = phone();
  await worker.applySyncPage(page("cursor", { context: { ...page("x").context, contextId: "worker" as never }, upserts: [notification("gone", 5)] }), asOf);
  await worker.saveDraft("request:draft", { description: "Leak", placeId: "gone" });
  const operationId = await worker.enqueueOperation({ kind: "notification_read_mark", payload: { ids: ["gone"] } } as NewOperation);
  const upload = await attach(worker, "gone-upload", "request", "draft", "queued");
  await worker.claimOnlineReceipt("POST /account/history/delete", "", "checking");
  const all = ["gone", "gone-upload"];
  await worker.forgetHistory(deleted({ places: all, notices: all, posts: all, uploads: all, availability: all, live_location: all, check_in_locations: all }));
  expect((await worker.getDraft("request:draft"))?.value).toEqual({ description: "Leak", placeId: "gone" });
  expect(await worker.listOutbox()).toMatchObject([{ operation: { operationId }, status: "queued" }]);
  expect(await worker.listMediaTransfers()).toMatchObject([{ attachmentId: upload, selected: true }]);
  expect(await worker.getOnlineReceipt("POST /account/history/delete", "")).toMatchObject({ operationId: "checking" });
  expect((await worker.prepareSyncBatch()).cursor).toBe("cursor");
});

test("an open screen reads again after a deletion, and after a denial only once access is confirmed", async () => {
  const { database, repository } = await testRepository();
  try {
    const read = new RemoteRead<string>();
    const fence = () => ({ offline: false, generation: 0, visibility: repository.visibilityGeneration });
    let calls = 0;
    const load = () => read.load(async () => ({ ok: true, data: `answer ${++calls}`, meta: { requestId: "request", serverTime: 1 } }), { getConnection: fence });
    await load();
    let heard = 0;
    repository.subscribe("projection", () => { heard++; });
    await repository.forgetHistory(deleted({ posts: ["post"] }));
    expect(heard).toBe(1);
    expect(repository.reloadGeneration).toBe(repository.visibilityGeneration);
    expect(read.getSnapshot(fence()).data).toBeNull();
    await load();
    expect(read.getSnapshot(fence()).data).toBe("answer 2");

    const before = repository.reloadGeneration;
    await repository.recordSyncFailure([], true);
    expect(repository.reloadGeneration).toBe(before);
    await repository.forgetHistory(deleted({ posts: ["post"] }));
    expect(repository.reloadGeneration).toBe(before);
    await repository.applySyncPage(page("again"), 1_000);
    expect(repository.reloadGeneration).toBe(repository.visibilityGeneration);
  } finally { database.close(); }
});

test("a read that began before the deletion cannot bring its rows back", async () => {
  const { worker, stored } = phone();
  const started = worker.visibilityGeneration;
  const forgetting = worker.forgetHistory(deleted({ notices: ["gone"] }));
  await worker.saveCachedRead("notification", "[\"worker\",null]", notices("gone"), asOf, started);
  await forgetting;
  expect(await stored()).toEqual([]);
});

async function attach(repo: ScopedRepository, name: string, caller: MediaCaller, stage: string, state: "queued" | "ready" = "ready", parentScopeId = "parent") {
  const attachmentId = attachmentIdSchema.parse(name);
  await repo.createMediaTransfer({ attachmentId, stageId: mediaStageIdSchema.parse(stage), caller, parentScopeId, operationId: operationIdSchema.parse(`send-${name}`),
    file: { kind: "photo", mime: "image/jpeg", bytes: 100 }, fileUri: `file:///${name}.jpg` }, () => {});
  await repo.updateMediaTransfer(attachmentId, () => ({ selected: true, state, fileUri: state === "ready" ? null : `file:///${name}.jpg` }));
  return attachmentId;
}

const upload = { places: [], uploads: ["upload"] };

test("an upload is needed while any kind of unsent draft holds it, in any role", async () => {
  const kinds: [MediaCaller, DraftKey, DraftValue][] = [
    ["request", "request:stage", { description: "" }],
    ["request", "request:other", { mediaStages: ["earlier", "stage"] }],
    ["case", "case:job", { mediaStages: ["stage"] }],
    ["chat", "chat-media:thread", "stage"],
    ["quote", "quote:job", { mediaStageId: "stage" }],
    ["change", "change:job", { mediaStageId: "stage" }],
    ["completion", "wrapup:job", { items: { line: { photoStage: "stage" } } }],
    ["update", "share-photo:visit", { stage: "newer", previousStage: "stage" }],
  ];
  for (const [caller, key, value] of kinds) {
    const { database, repository, mobile, clock } = await testRepository();
    try {
      const author = mobile.openScope({ accountId, contextId: "another-role" });
      await attach(author, "upload", caller, "stage");
      expect((await repository.neededGroups(upload)).uploads).toBe(false);
      await author.saveDraft(key, value);
      expect((await repository.neededGroups(upload)).uploads).toBe(true);
      expect((await repository.neededGroups({ places: [], uploads: ["unrelated"] })).uploads).toBe(false);
      expect((await mobile.openScope({ accountId: "someone-else", contextId: "another-role" }).neededGroups(upload)).uploads).toBe(false);
      clock.now += draftExpiresAfter;
      expect((await repository.neededGroups(upload)).uploads).toBe(false);
    } finally { database.close(); }
  }
});

test("a photo taken out of its draft is no longer needed", async () => {
  const { database, repository } = await testRepository();
  try {
    await attach(repository, "upload", "request", "stage");
    await repository.saveDraft("request:draft", { mediaStages: ["stage"], omittedMedia: ["upload"] });
    expect((await repository.neededGroups(upload)).uploads).toBe(false);
  } finally { database.close(); }
});

test("an upload is needed while it is still being sent, or while queued work or a request in doubt names it", async () => {
  const { database, repository } = await testRepository();
  try {
    const sending = await attach(repository, "sending", "chat", "stage", "queued");
    expect((await repository.neededGroups({ places: [], uploads: [sending] })).uploads).toBe(true);

    const operationId = await repository.enqueueOperation({ kind: "attachment_link", payload: { assignmentId: "assignment",
      photos: [{ activityId: "event", attachmentId: "upload", capturedAt: 1 }] } } as NewOperation);
    expect((await repository.neededGroups(upload)).uploads).toBe(true);
    await repository.prepareSyncBatch();
    expect((await repository.neededGroups(upload)).uploads).toBe(true);
    await repository.removeUnsentOperation(operationId);
    expect((await repository.neededGroups(upload)).uploads).toBe(false);

    await repository.saveDraft("request:draft", { description: "" });
    await repository.beginRequestReconciliation("request:draft", submitRequestRoute.input.parse({ body: { operationId: "submit", expectedRevision: 0,
      payload: { placeId: "place", attachmentIds: ["upload"], arrivalArrangement: "requester" } } }).body);
    expect((await repository.neededGroups(upload)).uploads).toBe(true);
  } finally { database.close(); }
});

test("a finished progress photo counts before the photos screen has written its draft", async () => {
  const { database, repository, clock } = await testRepository();
  try {
    await attach(repository, "upload", "progress", "assignment", "ready", "assignment");
    expect((await repository.neededGroups(upload)).uploads).toBe(true);
    clock.now += draftExpiresAfter;
    expect((await repository.neededGroups(upload)).uploads).toBe(false);
  } finally { database.close(); }
});

test("a place is needed by a draft, a photo still being sent or a request in doubt of another role, and by nothing else", async () => {
  const shown = { places: ["home", "unused"], uploads: [] };
  type Case = [name: string, make: (author: ScopedRepository) => Promise<unknown>];
  const cases: Case[] = [
    ["draft", (author) => author.saveDraft("request:draft", { placeId: "home" })],
    ["draft whose photos are for another place", (author) => author.saveDraft("request:draft", { placeId: "elsewhere", mediaPlaceId: "home" })],
    ["photo being sent", (author) => attach(author, "photo", "request", "stage", "queued", "home")],
    ["request in doubt", async (author) => {
      await author.saveDraft("request:draft", { description: "" });
      await author.beginRequestReconciliation("request:draft", submitRequestRoute.input.parse({ body: { operationId: "submit", expectedRevision: 0,
        payload: { placeId: "home", originalText: "Leak", arrivalArrangement: "requester" } } }).body);
    }],
  ];
  for (const [name, make] of cases) {
    const { database, repository, mobile } = await testRepository();
    try {
      expect(await repository.neededGroups(shown)).toEqual({ places: false, uploads: false });
      await make(mobile.openScope({ accountId, contextId: "another-role" }, "customer"));
      expect([name, await repository.neededGroups(shown)]).toEqual([name, { places: true, uploads: false }]);
      expect((await repository.neededGroups({ places: ["unused"], uploads: [] })).places).toBe(false);
      expect((await mobile.openScope({ accountId: "someone-else", contextId: "another-role" }).neededGroups(shown)).places).toBe(false);
    } finally { database.close(); }
  }
});

test("a request in doubt holds its place however old it is, an expired draft or a sent photo does not", async () => {
  const { database, repository, clock } = await testRepository();
  const shown = { places: ["home"], uploads: [] };
  try {
    await attach(repository, "photo", "request", "stage", "ready", "home");
    await repository.saveDraft("request:draft", { placeId: "home" });
    clock.now += draftExpiresAfter;
    expect((await repository.neededGroups(shown)).places).toBe(false);
    // Older versions kept an unconfirmed request in the draft itself.
    await repository.saveDraft("request:legacy", { placeId: "home", pendingOperation: { id: "submit", revision: 0 } });
    clock.now += draftExpiresAfter;
    expect((await repository.neededGroups(shown)).places).toBe(true);
  } finally { database.close(); }
});
