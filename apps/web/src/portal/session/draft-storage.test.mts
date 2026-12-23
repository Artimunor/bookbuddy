import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  activateRequestDraft, clearRequestDraft, clearRequestDraftForSession, mediaLifetime, readRequestDraft, requestDraftKey, saveRequestDraft,
  suspendRequestDraft, type RequestDraft,
} from "./draft-storage";

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
const entries = new Map<string, string>();
const failures = { read: false, write: false };
const scope = "session-a:context-a";
const day = 86_400_000;
const start = 1_700_000_000_000;
const draft: RequestDraft = {
  text: "The tap in the kitchen drips", language: "es", placeId: "place-1", arrangement: "someone_else", contact: "Maria", note: "Ring the second bell",
  media: [{ id: "attachment-1", kind: "photo" }], mediaStage: "stage-1",
};

beforeEach(() => {
  entries.clear();
  failures.read = failures.write = false;
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    get length() { return entries.size; },
    key: (index: number) => Array.from(entries.keys())[index] ?? null,
    getItem: (key: string) => { if (failures.read) throw new Error("Storage is unreadable"); return entries.get(key) ?? null; },
    setItem: (key: string, value: string) => { if (failures.write) throw new DOMException("Quota", "QuotaExceededError"); entries.set(key, value); },
    removeItem: (key: string) => entries.delete(key),
  } });
});

afterEach(() => {
  activateRequestDraft(null);
  if (originalStorage) Object.defineProperty(globalThis, "sessionStorage", originalStorage);
  else Reflect.deleteProperty(globalThis, "sessionStorage");
});

function saved(at = start) {
  activateRequestDraft(scope);
  const key = requestDraftKey(scope)!;
  expect(saveRequestDraft(key, draft, at)).toBe(true);
  return key;
}

test("a reload of the same account and context continues the draft", () => {
  saved();
  suspendRequestDraft();
  activateRequestDraft(scope);
  expect(readRequestDraft(requestDraftKey(scope)!, start + 60_000)).toEqual(draft);
});

test("a draft saved before the language field existed still loads, with no language chosen", () => {
  activateRequestDraft(scope);
  const key = requestDraftKey(scope)!;
  const { language: _language, ...before } = draft;
  entries.set("plannearby.request-draft.v1", JSON.stringify({ ...before, scope, mediaSince: start }));
  expect(readRequestDraft(key, start)).toEqual({ ...draft, language: "" });
});

test("a deliberate \"Not sure\" survives a reload, and a malformed language is dropped", () => {
  const key = saved();
  expect(saveRequestDraft(key, { ...draft, language: "und" }, start)).toBe(true);
  suspendRequestDraft();
  activateRequestDraft(scope);
  const reloaded = requestDraftKey(scope)!;
  expect(readRequestDraft(reloaded, start)?.language).toBe("und");

  entries.set("plannearby.request-draft.v1", JSON.stringify({ ...draft, language: { bad: true }, scope, mediaSince: start }));
  expect(readRequestDraft(reloaded, start)?.language).toBe("");
});

test("another account or context never sees the draft and erases it", () => {
  const key = saved();
  activateRequestDraft("session-b:context-a");
  expect(entries.size).toBe(0);
  expect(readRequestDraft(key, start)).toBeNull();
  expect(saveRequestDraft(key, draft, start)).toBe(false);
  activateRequestDraft(scope);
  expect(readRequestDraft(requestDraftKey(scope)!, start)).toBeNull();

  saved();
  activateRequestDraft("session-a:context-b");
  expect(entries.size).toBe(0);
});

test("sign-out and every unauthenticated transition erase the draft, and a stale view cannot bring it back", () => {
  const key = saved();
  activateRequestDraft(null);
  expect(entries.size).toBe(0);
  expect(saveRequestDraft(key, draft, start)).toBe(false);
  expect(entries.size).toBe(0);

  saved();
  activateRequestDraft("anonymous");
  expect(entries.size).toBe(0);
  expect(requestDraftKey("anonymous")).toBeNull();

  const again = saved();
  clearRequestDraftForSession("another-session");
  expect(readRequestDraft(again, start)).toEqual(draft);
  clearRequestDraftForSession("session-a");
  expect(entries.size).toBe(0);
  expect(saveRequestDraft(again, draft, start)).toBe(false);
});

test("sending the request clears the draft", () => {
  const key = saved();
  clearRequestDraft(key);
  expect(entries.size).toBe(0);
  expect(readRequestDraft(key, start)).toBeNull();
});

test("a note that looks like an access code is never stored or restored", () => {
  activateRequestDraft(scope);
  const key = requestDraftKey(scope)!;
  expect(saveRequestDraft(key, { ...draft, note: "Gate code: 4821" }, start)).toBe(true);
  expect([...entries.values()].join(" ")).not.toContain("4821");
  expect(readRequestDraft(key, start)).toEqual({ ...draft, note: "" });

  entries.set("plannearby.request-draft.v1", JSON.stringify({ ...draft, scope, note: "Alarm 90210", mediaSince: start }));
  expect(readRequestDraft(key, start)?.note).toBe("");
});

test("media older than six days is dropped, and typing never makes it look newer", () => {
  const key = saved(start);
  expect(readRequestDraft(key, start + mediaLifetime)?.media).toEqual(draft.media);
  // Editing the text later keeps the time the media was first attached.
  expect(saveRequestDraft(key, { ...draft, text: "Edited" }, start + 5 * day)).toBe(true);
  const old = readRequestDraft(key, start + mediaLifetime + 1)!;
  expect(old.media).toEqual([]);
  expect(old.mediaStage).not.toBe(draft.mediaStage);
  expect(old).toMatchObject({ text: "Edited", placeId: "place-1", contact: "Maria", note: "Ring the second bell" });

  // Media removed and added again starts a new six days.
  expect(saveRequestDraft(key, { ...draft, media: [] }, start + 5 * day)).toBe(true);
  expect(saveRequestDraft(key, draft, start + 7 * day)).toBe(true);
  expect(readRequestDraft(key, start + 12 * day)?.media).toEqual(draft.media);
});

test("a draft without any content is not stored", () => {
  const key = saved();
  expect(saveRequestDraft(key, { ...draft, text: " ", placeId: null, contact: "", note: "", media: [] }, start)).toBe(true);
  expect(entries.size).toBe(0);
});

test("unreadable, malformed or full storage never breaks the form", () => {
  const key = saved();
  entries.set("plannearby.request-draft.v1", "{not json");
  expect(readRequestDraft(key, start)).toBeNull();
  entries.set("plannearby.request-draft.v1", JSON.stringify({ scope, text: 5, placeId: { bad: true }, media: "none", arrangement: "elsewhere" }));
  expect(readRequestDraft(key, start)).toBeNull();

  expect(saveRequestDraft(key, draft, start)).toBe(true);
  failures.read = true;
  expect(readRequestDraft(key, start)).toBeNull();
  expect(saveRequestDraft(key, draft, start)).toBe(false);
  expect(() => activateRequestDraft(scope)).not.toThrow();
  expect(() => clearRequestDraft(key)).not.toThrow();
  expect(() => clearRequestDraftForSession("session-a")).not.toThrow();

  // A full store reports failure without leaving the earlier text to be restored as if it were current.
  failures.read = false;
  activateRequestDraft(scope);
  const current = requestDraftKey(scope)!;
  expect(saveRequestDraft(current, draft, start)).toBe(true);
  failures.write = true;
  expect(saveRequestDraft(current, { ...draft, text: "Longer text" }, start)).toBe(false);
  expect(entries.size).toBe(0);
});
