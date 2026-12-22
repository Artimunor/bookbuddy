import { expect, test } from "bun:test";
import { singleFlight } from "./refresh-flight";

test("a pull during a running refresh does nothing, and a later pull runs again", async () => {
  let runs = 0;
  const held = Promise.withResolvers<void>();
  const busy: boolean[] = [];
  const pull = singleFlight(() => { runs++; return runs === 1 ? held.promise : Promise.resolve(); }, (value) => busy.push(value));
  pull();
  pull();
  await Promise.resolve();
  pull();
  expect(runs).toBe(1);
  held.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(busy).toEqual([true, false]);
  pull();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(runs).toBe(2);
});

test("a failed refresh releases the guard", async () => {
  let runs = 0;
  const busy: boolean[] = [];
  const pull = singleFlight(() => { runs++; return Promise.reject(new Error("offline")); }, (value) => busy.push(value));
  pull();
  await new Promise((resolve) => setTimeout(resolve, 0));
  pull();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(runs).toBe(2);
  expect(busy).toEqual([true, false, true, false]);
});

test("a refresh that throws before returning a promise still releases the guard", async () => {
  const pull = singleFlight(() => { throw new Error("sync"); }, () => {});
  pull();
  await new Promise((resolve) => setTimeout(resolve, 0));
  let ran = false;
  const next = singleFlight(() => { ran = true; return Promise.resolve(); }, () => {});
  next();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(ran).toBe(true);
});
