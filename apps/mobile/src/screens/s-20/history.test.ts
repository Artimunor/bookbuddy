import { createApiClient, createAuthClient } from "@plannearby/api-client";
import { accountHistorySchema } from "@plannearby/api-contract";
import { expect, test } from "bun:test";
import { draftExpiresAfter } from "../../repository/cache";
import { notification, page, testRepository } from "../../repository/sqlite.test-kit";
import { createPhoneHistory } from "./history";

const now = Date.now();
const token = (letter: string) => `${letter.repeat(42)}A`;
const none = { places: [], notices: [], posts: [], uploads: [], availability: [], live_location: [], check_in_locations: [] };
const shown = accountHistorySchema.parse({ asOf: now, hiddenBefore: null, kept: { jobs: 1, attendance: 0, messages: 0, ratings: 0 }, names: {},
  groups: { ...none, notices: ["gone"], live_location: ["visit"] } });
const left = { ...shown, groups: { ...none, live_location: ["visit"] } };
const attempt = { attemptId: token("a"), generation: 1, state: "pending", delivery: "accepted", expiresAt: now + 600_000, resendAt: now, retryAt: null, triesLeft: 5 };
type Reply = { data: unknown } | { error: { code: string }; status: number };

async function phone(...answers: Reply[]) {
  const store = await testRepository();
  const { repository } = store;
  store.clock.now = now;
  await repository.applySyncPage(page("cursor", { upserts: [notification("gone", 5), notification("kept", 5)] }), now);
  let stopped = 0;
  const fetch = async () => {
    const reply = answers.shift();
    if (!reply) throw new Error("Unexpected request");
    const meta = { requestId: "request", serverTime: now };
    return "data" in reply ? Response.json({ ok: true, data: reply.data, meta }) : Response.json({ ok: false, error: reply.error, meta }, { status: reply.status });
  };
  let operation = 0;
  const history = createPhoneHistory({
    client: createAuthClient(createApiClient({ baseUrl: "https://api.example.test/v1", getSession: () => token("s"), getLocale: () => "en", fetch })),
    device: { email: "worker@example.test", deviceId: "phone", transport: "native" },
    newOperationId: () => `operation-${++operation}`, newAttemptId: () => token("a"),
    repository: () => repository, membershipIds: [], stopSharing: async () => { stopped++; },
  });
  const notices = async () => (await repository.listProjections("notification"))?.data.map(({ id }) => id);
  const settle = async () => { for (let turn = 0; turn < 5; turn++) await repository.getLastConfirmed(); };
  return { ...store, history, notices, settle, stopped: () => stopped };
}

test("only a confirmed deletion clears this phone's copies, and drafts and queued work stay", async () => {
  const { database, repository, history, notices, settle, stopped } = await phone({ data: shown }, { data: attempt },
    { data: { status: "wrong_code", triesLeft: 4 } }, { data: { status: "deleted", history: left } });
  try {
    await repository.saveDraft("request:draft", { description: "Leak" });
    const operationId = await repository.enqueueOperation({ kind: "notification_read_mark", payload: { ids: ["kept"] } });
    await history.load();
    history.choose("notices", true);
    await history.requestCode();
    await history.confirm("000000");
    await settle();
    expect(await notices()).toEqual(["gone", "kept"]);
    await history.confirm("123456");
    await settle();
    expect(history.getState().step).toBe("done");
    expect(await notices()).toEqual(["kept"]);
    expect(await repository.getDraft("request:draft")).toMatchObject({ value: { description: "Leak" }, expiresAt: now + draftExpiresAfter });
    expect(await repository.listOutbox()).toMatchObject([{ operation: { operationId }, status: "queued" }]);
    // A running trip is the point of the app: deleting something else must not end it.
    expect(stopped()).toBe(0);
  } finally { database.close(); }
});

test("deleting the live location stops this phone from sharing a new one", async () => {
  const { database, history, stopped } = await phone({ data: shown }, { data: attempt }, { data: { status: "deleted", history: { ...shown, groups: none } } });
  try {
    await history.load();
    history.choose("live_location", true);
    await history.requestCode();
    expect(stopped()).toBe(0);
    await history.confirm("123456");
    expect(stopped()).toBe(1);
  } finally { database.close(); }
});

test("hiding past lists can be undone, reads the lists again each time, and deletes nothing", async () => {
  const { database, repository, history, notices } = await phone({ data: shown }, { data: { hiddenBefore: now } },
    { error: { code: "RATE_LIMITED" }, status: 429 }, { data: { hiddenBefore: null } });
  try {
    await history.load();
    const reads = [repository.reloadGeneration];
    await history.setHidden(true);
    expect(history.getState().history?.hiddenBefore).toBe(now);
    reads.push(repository.reloadGeneration);
    await history.setHidden(false);
    expect(history.getState()).toMatchObject({ visibilityProblem: "failed", history: { hiddenBefore: now } });
    expect(repository.reloadGeneration).toBe(reads[1]!);
    await history.setHidden(false);
    expect(history.getState().history).toEqual(shown);
    expect([...reads, repository.reloadGeneration]).toEqual([0, 1, 2]);
    expect(await notices()).toEqual(["gone", "kept"]);
  } finally { database.close(); }
});
