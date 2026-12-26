import { expect, test } from "bun:test";
import { createRecordStorage, saveSecurely, type Marker, type SecureItems } from "./secure-items";

function phone(over: Partial<SecureItems> = {}) {
  const stored = new Map<string, string>();
  let marked = false;
  const items: SecureItems = {
    get: async (key) => stored.get(key) ?? null, set: async (key, value) => { stored.set(key, value); },
    remove: async (key) => { stored.delete(key); }, confirmsByRemoval: true, ...over,
  };
  const marker: Marker = { exists: () => marked, create: () => { marked = true; }, remove: () => { marked = false; } };
  return { stored, items, marker, storage: createRecordStorage(items, "record", marker) };
}

test("a record that can no longer be decrypted is a failure, and one that was never there is not", async () => {
  const { storage, stored } = phone();
  expect(await storage.read()).toBeNull();
  await storage.save("signed in");
  expect(await storage.read()).toBe("signed in");
  stored.delete("record");
  await expect(storage.read()).rejects.toThrow("no longer be decrypted");
  await storage.save("signed in again");
  await storage.remove();
  expect(await storage.read()).toBeNull();
});

test("a record saved before the marker existed gets one when it is read", async () => {
  const { storage, stored } = phone();
  stored.set("record", "older");
  expect(await storage.read()).toBe("older");
  stored.delete("record");
  await expect(storage.read()).rejects.toThrow();
});

test("a write that Android reports only with the next removal is a failed save", async () => {
  const { storage, items } = phone({ remove: async () => { throw new Error("Could not delete the item"); } });
  await expect(storage.save("signed in")).rejects.toThrow("Could not delete");
  await expect(saveSecurely(items, "key", "value")).rejects.toThrow("Could not delete");
});

test("a full disk that keeps only the marker from being written does not undo a saved sign-in", async () => {
  const { items } = phone();
  const storage = createRecordStorage(items, "record", { exists: () => false, create: () => { throw new Error("No space"); }, remove: () => {} });
  await storage.save("signed in");
  expect(await storage.read()).toBe("signed in");
});
