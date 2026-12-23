import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import type { AccountHistory, EmailAttempt } from "@plannearby/api-contract";
import { createApiClient, createAuthClient, createHistoryController } from "../src";

const now = Date.UTC(2026, 11, 23, 12), minute = 60_000;
const serverAhead = 5 * minute;
const device = { email: "claire@example.test", deviceId: "browser", transport: "web" } as const;
const preview: AccountHistory = {
  asOf: now + serverAhead,
  groups: { places: ["place-a", "place-b"], notices: ["notice"], posts: [], uploads: ["upload"], availability: [], live_location: [], check_in_locations: [] },
  names: { "place-a": "Beach flat", "place-b": "Office" },
  kept: { jobs: 2, attendance: 5, messages: 3, ratings: 1 },
  hiddenBefore: null,
};
const left: AccountHistory = { ...preview, names: {}, groups: { ...preview.groups, places: [], notices: [] } };
const token = (letter: string) => letter.repeat(42) + "A";

beforeEach(() => { setSystemTime(now); });
afterEach(() => { setSystemTime(); });

type Reply = { data: unknown } | { error: { code: string; retryAt?: number }; status: number };
type Answer = Reply | "lost" | (() => Reply);
type Sent = { operationId: string; payload: { code: string; hidden: boolean; groups: Record<string, string[]> } };
const lost = "lost";
// Built when it is sent, because its times count from then.
const attempt = (change: Partial<EmailAttempt> = {}): Answer => () => ({ data: {
  attemptId: token("a"), generation: 1, state: "pending", delivery: "requested", expiresAt: Date.now() + serverAhead + 10 * minute,
  resendAt: Date.now() + serverAhead + minute, retryAt: null, triesLeft: 5, ...change,
} satisfies EmailAttempt });
const deleted: Answer = { data: { status: "deleted", history: left } };

/** Answers through the real typed client, so that a body the contract refuses never reaches `calls`. */
function screen(...answers: (Answer | "unsent")[]) {
  const calls: { path: string; body: Sent }[] = [];
  const purged: string[][] = [];
  let signedOut = 0, ids = 0, tokens = 0;
  const controller = createHistoryController({
    client: createAuthClient(createApiClient({
      baseUrl: "/api/v1", getLocale: () => "en",
      getSession: () => {
        if (answers[0] !== "unsent") return null;
        answers.shift();
        throw new Error("The session cannot be read");
      },
      async fetch(url, init) {
        calls.push({ path: url.replace("/api/v1", ""), body: init.body ? JSON.parse(String(init.body)) : undefined });
        const next = answers.shift();
        if (!next || next === "unsent") throw new Error(`Unexpected request to ${url}`);
        if (next === "lost") throw new TypeError("Connection lost");
        const answer = typeof next === "function" ? next() : next;
        return "data" in answer
          ? Response.json({ ok: true, data: answer.data, meta: { requestId: "request", serverTime: Date.now() + serverAhead } })
          : Response.json({ ok: false, error: answer.error, meta: { requestId: "request" } }, { status: answer.status });
      },
    })),
    device, newOperationId: () => `operation-${++ids}`, newAttemptId: () => token("abcdef"[tokens++]!),
    onDeleted: (groups) => { purged.push([...groups]); }, onUnauthenticated: () => { signedOut++; },
  });
  return { controller, calls, purged, state: controller.getState, signedOut: () => signedOut };
}

async function atCode(...answers: (Answer | "unsent")[]) {
  const view = screen({ data: preview }, attempt(), ...answers);
  await view.controller.load();
  view.controller.choose("places", true);
  view.controller.choose("notices", true);
  await view.controller.requestCode();
  expect(view.state()).toMatchObject({ step: "code", problem: null, code: { expiresAt: now + 10 * minute, resendAt: now + minute } });
  view.calls.length = 0;
  return view;
}

test("deletes exactly the entries that were shown and chosen, once", async () => {
  const { controller, calls, purged, state } = await atCode(deleted);
  await controller.confirm("123456");
  expect<unknown>(calls).toEqual([{ path: "/account/history/delete", body: { operationId: "operation-1", payload: {
    ...device, attempt: token("a"), code: "123456", asOf: preview.asOf, groups: { places: ["place-a", "place-b"], notices: ["notice"] },
  } } }]);
  expect(state()).toMatchObject({ step: "done", deleted: ["places", "notices"], chosen: [], history: left, code: null });
  expect(purged).toEqual([["places", "notices"]]);
  controller.back();
  expect(state()).toMatchObject({ step: "choose", history: left, deleted: [] });
});

test("nothing chosen, and a group with nothing in it, ask for no code", async () => {
  const { controller, calls, state } = screen({ data: preview });
  await controller.load();
  await controller.requestCode();
  controller.choose("posts", true);
  await controller.requestCode();
  controller.choose("places", true);
  controller.choose("places", false);
  await controller.requestCode();
  expect(state()).toMatchObject({ step: "choose", chosen: [] });
  expect(calls).toHaveLength(1);
});

test("a lost answer to the code request repeats the same attempt", async () => {
  const { controller, calls, state } = screen({ data: preview }, lost, attempt());
  await controller.load();
  controller.choose("notices", true);
  await controller.requestCode();
  expect(state()).toMatchObject({ step: "choose", problem: { kind: "unconfirmed", request: "code" } });
  await controller.requestCode();
  expect(state()).toMatchObject({ step: "code", problem: null });
  const body = { ...device, attemptId: token("a"), purpose: "delete_history" };
  expect<unknown>(calls.slice(1)).toEqual([{ path: "/auth/email/start", body }, { path: "/auth/email/start", body }]);
});

test("a lost answer to a deletion repeats the identical request, and nothing else is possible until it is answered", async () => {
  const { controller, calls, purged, state } = await atCode(lost, { error: { code: "INTERNAL_ERROR" }, status: 500 }, deleted);
  await controller.confirm("123456");
  expect(state()).toMatchObject({ step: "code", problem: { kind: "unconfirmed", request: "deletion" } });
  expect(purged).toEqual([]);
  controller.back();
  controller.choose("notices", false);
  await controller.confirm("654321");
  await controller.resend();
  expect(state().step).toBe("code");
  expect(calls).toHaveLength(1);
  await controller.retryDeletion();
  expect(state().problem).toEqual({ kind: "unconfirmed", request: "deletion" });
  await controller.retryDeletion();
  expect(calls).toEqual([calls[0]!, calls[0]!, calls[0]!]);
  expect(state()).toMatchObject({ step: "done", deleted: ["places", "notices"] });
  expect(purged).toHaveLength(1);
});

test("after a lost answer, an ended session or a repeat that never left does not say that nothing was deleted", async () => {
  const { controller, calls, purged, state, signedOut } = await atCode(lost, "unsent", { error: { code: "UNAUTHENTICATED" }, status: 401 }, deleted);
  const unconfirmed = { step: "code", busy: null, problem: { kind: "unconfirmed", request: "deletion" } };
  await controller.confirm("123456");
  await controller.retryDeletion();
  expect(state()).toMatchObject(unconfirmed);
  expect(calls).toHaveLength(1);
  await controller.retryDeletion();
  expect(state()).toMatchObject(unconfirmed);
  expect(signedOut()).toBe(1);
  // Signed in again, the same request still tells what happened.
  await controller.retryDeletion();
  expect(calls).toEqual([calls[0]!, calls[0]!, calls[0]!]);
  expect(state().step).toBe("done");
  expect(purged).toHaveLength(1);
});

test("a first request that never left or was refused did delete nothing", async () => {
  const { controller, state } = await atCode("unsent", { error: { code: "UNAUTHENTICATED" }, status: 401 });
  await controller.confirm("123456");
  expect(state().problem).toEqual({ kind: "failed" });
  await controller.confirm("123456");
  expect(state().problem).toEqual({ kind: "failed" });
});

test("a wrong code deletes nothing, and the next try is a new request", async () => {
  const { controller, calls, purged, state } = await atCode({ data: { status: "wrong_code", triesLeft: 4 } }, deleted);
  await controller.confirm("000000");
  expect(state()).toMatchObject({ step: "code", problem: { kind: "wrong_code", triesLeft: 4 }, chosen: ["places", "notices"] });
  expect(purged).toEqual([]);
  await controller.confirm("123456");
  expect(calls.map(({ body }) => [body.operationId, body.payload.code])).toEqual([["operation-1", "000000"], ["operation-2", "123456"]]);
  expect(state().step).toBe("done");
});

test("an expired code is replaced by a new one, and a lost answer to that repeats it", async () => {
  const { controller, calls, state } = await atCode({ data: { status: "expired" } }, lost, attempt({ generation: 2 }), deleted);
  await controller.confirm("123456");
  expect(state().problem).toEqual({ kind: "expired" });
  setSystemTime(now + 11 * minute);
  await controller.confirm("123456");
  expect(calls).toHaveLength(1);
  await controller.resend();
  expect(state().problem).toEqual({ kind: "unconfirmed", request: "code" });
  await controller.resend();
  expect(state()).toMatchObject({ problem: null, code: { expiresAt: now + 21 * minute } });
  const again = { path: `/auth/email/${token("a")}/resend`, body: { operationId: "operation-2", expectedRevision: 1, payload: { ...device, purpose: "delete_history" } } };
  expect<unknown>(calls.slice(1)).toEqual([again, again]);
  await controller.confirm("222222");
  expect(state().step).toBe("done");
});

test("a used or replaced code needs a new attempt", async () => {
  const { controller, calls, state } = await atCode({ error: { code: "NOT_FOUND" }, status: 404 }, attempt({ attemptId: token("b") }));
  await controller.confirm("123456");
  expect(state()).toMatchObject({ step: "code", code: null, problem: { kind: "code_unusable" } });
  await controller.resend();
  expect<unknown>(calls[1]).toEqual({ path: "/auth/email/start", body: { ...device, attemptId: token("b"), purpose: "delete_history" } });
  expect(state()).toMatchObject({ problem: null, code: { expiresAt: now + 10 * minute } });
});

test("a lock is shown in this device's time and deletes nothing", async () => {
  const { controller, purged, state } = await atCode({ error: { code: "RATE_LIMITED", retryAt: now + serverAhead + 15 * minute }, status: 429 });
  await controller.confirm("000000");
  expect(state().problem).toEqual({ kind: "wait", request: "deletion", until: now + 15 * minute });
  expect(purged).toEqual([]);
});

test("too many requests for a code leave the last one usable", async () => {
  const { controller, state } = await atCode({ error: { code: "RATE_LIMITED", retryAt: now + serverAhead + 20 * minute }, status: 429 }, deleted);
  await controller.resend();
  expect(state().problem).toEqual({ kind: "wait", request: "code", until: now + 20 * minute });
  await controller.confirm("123456");
  expect(state().step).toBe("done");
});

test("an entry that no longer qualifies stays without failing the rest, and is not offered again", async () => {
  // Place B got a request after the preview, so the server kept it and no longer lists it.
  const { controller, calls, state } = await atCode(deleted);
  await controller.confirm("123456");
  expect(calls[0]?.body.payload.groups.places).toEqual(["place-a", "place-b"]);
  expect(state()).toMatchObject({ step: "done", problem: null });
  controller.back();
  controller.choose("places", true);
  expect(state().chosen).toEqual([]);
});

test("changing the choice keeps the code that was already sent", async () => {
  const { controller, calls, state } = await atCode(deleted);
  controller.back();
  controller.choose("places", false);
  await controller.requestCode();
  expect(state().step).toBe("code");
  expect(calls).toEqual([]);
  await controller.confirm("123456");
  expect(calls[0]?.body.payload.groups).toEqual({ notices: ["notice"] });
});

test("hiding can be undone, touches nothing chosen, and a lost answer repeats the same request", async () => {
  const { controller, calls, purged, state } = screen({ data: preview }, lost, { data: { hiddenBefore: now } }, { data: { hiddenBefore: null } });
  await controller.load();
  controller.choose("places", true);
  await controller.setHidden(true);
  expect(state()).toMatchObject({ visibilityProblem: "unconfirmed", history: { hiddenBefore: null } });
  await controller.setHidden(true);
  expect(state()).toMatchObject({ visibilityProblem: null, history: { hiddenBefore: now }, chosen: ["places"], step: "choose" });
  await controller.setHidden(false);
  expect(state().history).toEqual(preview);
  expect<unknown>(calls.slice(1).map(({ body }) => body)).toEqual([
    { operationId: "operation-1", payload: { hidden: true } }, { operationId: "operation-1", payload: { hidden: true } },
    { operationId: "operation-2", payload: { hidden: false } },
  ]);
  expect(purged).toEqual([]);
});

test("a failed load can be tried again, and an ended session is reported", async () => {
  const { controller, state, signedOut } = screen(lost, { error: { code: "UNAUTHENTICATED" }, status: 401 }, { data: preview });
  await controller.load();
  expect(state()).toMatchObject({ history: null, busy: null, problem: { kind: "failed" } });
  expect(signedOut()).toBe(0);
  await controller.load();
  expect(signedOut()).toBe(1);
  await controller.load();
  expect(state()).toMatchObject({ history: preview, problem: null });
});
