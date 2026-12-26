import { expect, test } from "bun:test";
import { currentStore, isUnreadableStore, openForSignIn, storeAfter, storeKey, UnreadableStoreError, type StoreContents } from "./store";

const key = "0123456789abcdef".repeat(4);
const contents = (...present: (keyof StoreContents)[]): StoreContents =>
  ({ database: present.includes("database"), journal: present.includes("journal"), stagedFiles: present.includes("stagedFiles") });
const damaged = new Error("Calling the 'execAsync' function has failed\n→ Caused by: Error code 26: file is not a database");

test("a new key is made only where nothing on the disk depends on the lost one", () => {
  for (const lost of [null, "", "not a key"]) {
    expect(storeKey(lost, contents())).toBeNull();
    for (const left of ["database", "journal", "stagedFiles"] as const) expect(() => storeKey(lost, contents(left))).toThrow(UnreadableStoreError);
  }
  for (const usable of [contents(), contents("database"), contents("database", "journal", "stagedFiles")]) expect(storeKey(key, usable)).toBe(key);
  for (const left of ["journal", "stagedFiles"] as const) expect(() => storeKey(key, contents(left))).toThrow(UnreadableStoreError);
});

test("an attempt cut off after its directory was made keeps its number", () => {
  expect(currentStore([])).toBe(1);
  expect(currentStore(["staged-media", "store-x", "store-12", "store-1"])).toBe(1);
  expect(currentStore(["store-2", "staged-media"])).toBe(2);
  expect(currentStore(["store-3", "store-2"])).toBe(3);
  expect(storeAfter(currentStore(["store-2"]))).toBe(3);
  expect(() => storeAfter(5)).toThrow();
});

test("a new sign-in leaves a damaged store once, and tries the next one once", async () => {
  const run = async (fresh: boolean, answers: (string | Error)[]) => {
    let opens = 0, started = 0;
    const result = await openForSignIn(async () => {
      const answer = answers[opens++]!;
      if (answer instanceof Error) throw answer;
      return answer;
    }, async () => { started++; }, fresh).catch((error: unknown) => error);
    return { result, opens, started };
  };
  expect(await run(true, [damaged, "next"])).toEqual({ result: "next", opens: 2, started: 1 });
  expect(await run(true, [damaged, damaged, "never"])).toEqual({ result: damaged, opens: 2, started: 1 });
  expect(await run(false, [damaged, "never"])).toEqual({ result: damaged, opens: 1, started: 0 });
  for (const passing of ["database is locked", "database or disk is full", "disk I/O error", "Offline storage is not excluded from backup"]) {
    const error = new Error(passing);
    expect(isUnreadableStore(error)).toBe(false);
    expect(await run(true, [error, "never"])).toEqual({ result: error, opens: 1, started: 0 });
  }
});
