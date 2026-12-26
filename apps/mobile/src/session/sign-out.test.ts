import { accountIdSchema } from "@plannearby/api-contract";
import { expect, test } from "bun:test";
import { UnreadableStoreError } from "../repository/store";
import { beginSignOut, parseStoredSession, replacedSessions, revokeReplaced, settleSignOut } from "./sign-out";
import type { ActiveSession, EndingSession } from "./sign-out";

const active: ActiveSession = { state: "active", requiresUnlock: true, credential: "A".repeat(43), proof: `r1.${"Q".repeat(42)}A`,
  session: { sessionId: "session", accountId: accountIdSchema.parse("account"), expiresAt: 10, setup: "complete", activeContext: null } };

test("offline sign-out replaces the bearer, seals once and retries until a server acknowledgement", async () => {
  const progress = beginSignOut(active, { disposition: "keep", persistent: true });
  let raw = JSON.stringify(active);
  let local = 0, calls = 0;
  const save = async (intent: EndingSession) => { raw = JSON.stringify(intent); };
  const remove = async () => { raw = ""; };
  const finalizeLocal = async (intent: EndingSession) => {
    expect(intent.disposition).toBe("keep");
    expect(raw).not.toContain(active.credential!);
    local++;
  };
  expect(await settleSignOut(progress, { save, remove, finalizeLocal })).toBe(false);
  expect(local).toBe(1);
  expect(raw).not.toContain("credential");
  const stored = parseStoredSession(raw, false);
  expect(stored.state).toBe("ending");
  if (stored.state !== "ending") throw new Error("Expected sign-out marker");
  const afterRestart = { intent: stored, persisted: true, left: true };
  const revoke = async (intent: NonNullable<EndingSession["revocation"]>) => {
    expect(intent).toEqual({ mode: "native", sessionId: "session", proof: active.proof });
    return ++calls === 2;
  };
  expect(await settleSignOut(afterRestart, { save, remove, finalizeLocal, revoke })).toBe(false);
  expect(await settleSignOut(afterRestart, { save, remove, finalizeLocal, revoke })).toBe(true);
  expect([raw, local, calls]).toEqual(["", 1, 2]);
});

test("a failed marker write is not a sign-out, and cannot discard work or send a revocation in its place", async () => {
  const progress = beginSignOut(active, { disposition: "discard", persistent: true });
  let touched = false, durable = 0;
  await expect(settleSignOut(progress, {
    durable: () => { durable++; },
    save: async () => { throw new Error("No SecureStore write"); }, remove: async () => { touched = true; },
    finalizeLocal: async () => { touched = true; }, revoke: async () => { touched = true; return true; },
  })).rejects.toThrow("No SecureStore write");
  expect(touched).toBe(false);
  expect(progress.persisted).toBe(false);
  expect(durable).toBe(0);

  const saved: string[] = [];
  const again = { save: async () => { saved.push("save"); }, remove: async () => {}, finalizeLocal: async () => { saved.push("clean"); }, durable: () => { saved.push("durable"); } };
  await settleSignOut(progress, again);
  await settleSignOut(progress, again);
  expect(saved).toEqual(["save", "durable", "clean", "save"]);
});

test("a store that can no longer be read does not keep a sign-out from finishing", async () => {
  const progress = beginSignOut(active, { disposition: "discard", persistent: true });
  let raw = "bearer";
  expect(await settleSignOut(progress, {
    save: async (intent) => { raw = JSON.stringify(intent); }, remove: async () => { raw = ""; },
    finalizeLocal: async () => { throw new UnreadableStoreError(); }, revoke: async () => true,
  })).toBe(true);
  expect(raw).toBe("");
});

test("a failed discard cannot prevent remote revocation or erase the unfinished local marker", async () => {
  const progress = beginSignOut(active, { disposition: "discard", persistent: true });
  let remote = 0;
  const save = async (_intent: EndingSession) => {};
  const remove = async () => {};
  const revoke = async () => { remote++; return true; };
  await expect(settleSignOut(progress, { save, remove, revoke, finalizeLocal: async () => { throw new Error("staging failed"); } }))
    .rejects.toThrow("Local sign-out cleanup");
  expect(progress.intent).toMatchObject({ disposition: "discard", localPending: true, revocation: null });
  expect(await settleSignOut(progress, { save, remove, revoke, finalizeLocal: async () => {} })).toBe(true);
  expect(remote).toBe(1);
});

test("the sign-in that takes an unusable one's place keeps its proof until the server has ended it", async () => {
  const older = { sessionId: "older", proof: `r1.${"R".repeat(42)}A` };
  const replaced = replacedSessions({ ...active, replaced: [older] });
  expect(replaced).toEqual([{ sessionId: "session", proof: active.proof! }, older]);
  const record: ActiveSession = { ...active, session: { ...active.session, sessionId: "new" }, replaced };
  let raw = JSON.stringify(record);
  expect(parseStoredSession(raw, false)).toEqual(record);

  const asked: string[] = [];
  let reachable = false;
  const work = {
    revoke: async (revocation: NonNullable<EndingSession["revocation"]>) => { asked.push(revocation.sessionId); return reachable; },
    save: async (next: ActiveSession) => { raw = JSON.stringify(next); }, schedule: (run: () => Promise<void>) => run(),
  };
  await revokeReplaced(() => record, work);
  expect(parseStoredSession(raw, false)).toMatchObject({ replaced });
  reachable = true;
  await revokeReplaced(() => record, work);
  await revokeReplaced(() => record, work);
  expect(asked).toEqual(["session", "older", "session", "older"]);
  expect(raw).not.toContain("replaced");
  expect(record.replaced).toBeUndefined();
});

test("signing out carries the replaced sign-ins and finishes only once they have ended too", async () => {
  const replaced = [{ sessionId: "older", proof: `r1.${"R".repeat(42)}A` }];
  const progress = beginSignOut({ ...active, replaced }, { disposition: "keep", persistent: true });
  let raw = "";
  const settle = (ended: readonly string[]) => settleSignOut(progress, {
    save: async (intent) => { raw = JSON.stringify(intent); }, remove: async () => { raw = ""; }, finalizeLocal: async () => {},
    revoke: async ({ sessionId }) => ended.includes(sessionId),
  });
  expect(await settle(["session"])).toBe(false);
  expect(parseStoredSession(raw, false)).toMatchObject({ state: "ending", revocation: null, replaced });
  expect(await settle(["older"])).toBe(true);
  expect(raw).toBe("");
});
