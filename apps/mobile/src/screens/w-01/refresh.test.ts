import { expect, test } from "bun:test";
import { singleFlight } from "../../ui/controls/refresh-flight";
import { refreshNow } from "./refresh";

test("a pull on the worker's Now syncs exactly once and repeats each read once, however often it is pulled meanwhile", async () => {
  const calls: string[] = [];
  const held = Promise.withResolvers<void>();
  const source = (name: string) => ({ refresh: () => { calls.push(name); return held.promise; } });
  const pull = singleFlight(() => refreshNow([source("home"), source("shifts"), source("offers")], source("sync")), () => {});
  pull();
  pull();
  await Promise.resolve();
  pull();
  expect(calls.toSorted()).toEqual(["home", "offers", "shifts", "sync"]);
  held.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  pull();
  await Promise.resolve();
  expect(calls.filter((name) => name === "sync")).toHaveLength(2);
});
