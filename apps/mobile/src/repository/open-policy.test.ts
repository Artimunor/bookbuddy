import { expect, test } from "bun:test";
import { createRepositoryAccess } from "./open-policy";

test("the first persistent open sweeps orphaned ephemeral files without sweeping again on store changes", async () => {
  const ephemeral = new Set(["capture-from-interrupted-memory-session"]);
  let sweeps = 0;
  let eligible = true;
  const access = createRepositoryAccess({
    eligible: async () => eligible, existing: () => true, authenticate: async () => true,
    sweepEphemeral: () => { sweeps++; ephemeral.clear(); },
    persistent: async () => "persistent", memory: () => "memory",
  });
  expect(await access.open("Unlock")).toEqual({ status: "open", repository: "persistent" });
  expect(ephemeral.size).toBe(0);

  access.lock();
  eligible = false;
  expect(await access.open("Unlock")).toEqual({ status: "open", repository: "memory" });
  ephemeral.add("current-memory-capture");
  eligible = true;
  expect(await access.open("Unlock")).toEqual({ status: "open", repository: "persistent" });
  expect([...ephemeral]).toEqual(["current-memory-capture"]);
  expect(sweeps).toBe(1);
});

test("only an unlocked open that asks for it may replace an unreadable store", async () => {
  const replacing: boolean[] = [];
  let unlocks = false;
  const access = createRepositoryAccess({
    eligible: async () => true, existing: () => true, authenticate: async () => unlocks, sweepEphemeral: () => {},
    persistent: async (replaceUnreadable) => { replacing.push(replaceUnreadable); return "persistent"; }, memory: () => "memory",
  });
  expect(await access.open("Unlock", false, true)).toEqual({ status: "denied" });
  expect(replacing).toEqual([]);
  unlocks = true;
  await access.open("Unlock");
  await access.openForSignOut(true);
  await access.open("Unlock", false, true);
  expect(replacing).toEqual([false, false, true]);
});
