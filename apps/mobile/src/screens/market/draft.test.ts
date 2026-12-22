import { expect, test } from "bun:test";
import { testRepository } from "../../repository/sqlite.test-kit";
import { blankPost, hydrationStep, isBlankStoredPost, postDraftKey, restoredPost, settlePublish, storedPost, type Hydration, type PostFields, type StoredPost } from "./draft";
import { recallView, rememberView } from "./view-memory";
const anywhere = { scope: "anywhere" as const, place: {}, query: {} };

const place = { country: { countryCode: "US", name: "United States" }, region: { regionId: "US.CA", name: "California" }, city: { cityId: "5391959", label: "San Francisco" } };
const fields: PostFields = { kind: "individual", displayName: "Sam", service: "Pilates", description: "Small classes", place, replyEmail: "other@example.test" };

test("consent and audience are never stored, even when the fields object carries them", async () => {
  const { repository, database } = await testRepository();
  const carrying = { ...fields, shareWithMembers: true, sharePublicly: true, audience: "public", consent: { shareWithMembers: true } } as PostFields;
  await repository.saveDraft(postDraftKey, storedPost(carrying));
  const row = database.query<{ value: string }, []>("SELECT value FROM drafts").get();
  expect(row).not.toBeNull();
  expect(row?.value).not.toMatch(/share|consent|audience/i);
  const restored = restoredPost(JSON.parse(row!.value), { team: false });
  expect(restored).toEqual(fields);
});

test("restoring ignores consent keys, unknown places and a team ad without a team", () => {
  const stored = { ...storedPost({ ...fields, kind: "team" }), shareWithMembers: true, sharePublicly: true, countryCode: "ZZ" } as StoredPost;
  expect(restoredPost(stored, { team: false })).toEqual({ displayName: "Sam", service: "Pilates", description: "Small classes", place: {}, replyEmail: "other@example.test" });
  expect(restoredPost(stored, { team: false })).not.toHaveProperty("shareWithMembers");
  expect(restoredPost("not an object", { team: true })).toEqual(blankPost);
});

test("the sign-in email is shown without being stored, and an emptied form stores nothing", () => {
  const stored = storedPost({ ...fields, replyEmail: "me@example.test" }, "me@example.test");
  expect(stored).not.toHaveProperty("replyEmail");
  expect(isBlankStoredPost(storedPost({ ...blankPost, replyEmail: "me@example.test" }, "me@example.test"))).toBe(true);
  expect(isBlankStoredPost(stored)).toBe(false);
});

test("only a confirmed publication deletes the draft; failure and an unknown outcome keep it", async () => {
  const { repository } = await testRepository();
  const remove = () => repository.removeDraft(postDraftKey);
  const outcomes = [
    { ok: false, error: { code: "NETWORK_ERROR", delivery: "unknown" } },
    { ok: false, error: { code: "REQUEST_SETUP_FAILED", delivery: "not_sent" } },
    { ok: false, error: { code: "INVALID_INPUT", delivery: "not_sent" } },
  ];
  for (const outcome of outcomes) {
    await repository.saveDraft(postDraftKey, storedPost(fields));
    await settlePublish(outcome, remove);
    expect(await repository.getDraft(postDraftKey)).not.toBeNull();
  }
  await settlePublish({ ok: true }, remove);
  expect(await repository.getDraft(postDraftKey)).toBeNull();
});

test("remembered tabs and filters stay with their own scope", () => {
  const defaults = { market: "work" as const, workerType: "all" as const, filters: anywhere };
  const searched = { ...defaults, market: "mine" as const, filters: { ...anywhere, query: { q: "Pilates" } } };
  rememberView("account-a:admin", searched);
  expect(recallView("account-a:admin", defaults, true)).toEqual(searched);
  expect(recallView("public", defaults, false)).toEqual(defaults);
  expect(recallView("account-b:admin", defaults, true)).toEqual(defaults);
  expect(recallView("account-a:admin", defaults, false).market).toBe("work");
});

test("readiness is sticky: a re-read after a save neither locks the fields nor re-adopts older stored text", () => {
  const scope = {};
  let state: Hydration = { scope, ready: false };
  const step = (loaded: boolean, at: unknown = scope) => {
    const result = hydrationStep(state, at, loaded);
    state = result.next;
    return result;
  };
  expect(step(false)).toMatchObject({ adopt: false, next: { ready: false } });
  expect(step(true)).toMatchObject({ adopt: true, next: { ready: true } });
  expect(step(false)).toMatchObject({ adopt: false, next: { ready: true } });
  expect(step(true)).toMatchObject({ adopt: false, next: { ready: true } });
  const other = {};
  expect(step(false, other)).toMatchObject({ adopt: false, next: { ready: false, scope: other } });
  expect(step(true, other)).toMatchObject({ adopt: true, next: { ready: true } });
});
