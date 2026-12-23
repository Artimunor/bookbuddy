import { afterEach, beforeEach, expect, jest, mock, test } from "bun:test";
import { createLiveSubscription } from "../src";

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

function socketStub() {
  const events: Pick<WebSocket, "onmessage" | "onclose" | "onerror" | "close"> = {
    onmessage: null, onclose: null, onerror: null, close: mock(() => {}),
  };
  return events as WebSocket;
}

const topic = { kind: "customer-visit", opaqueId: "visit-afternoon" } as const;

test.each(["error then close", "close only"])("a reconnect denied before ready reports unavailability once (%s)", async (failure) => {
  const first = socketStub();
  const denied = socketStub();
  let socket = first;
  const onUnavailable = mock(() => {});
  const onHint = mock(() => {});
  const subscription = createLiveSubscription(topic, async () => socket, () => true, () => ({ onHint, onUnavailable }));
  expect(subscription.connect()).toBe(true);
  await Promise.resolve();
  first.onmessage?.call(first, new MessageEvent("message", { data: JSON.stringify({ kind: "ready" }) }));
  subscription.disconnect();

  socket = denied;
  expect(subscription.connect()).toBe(true);
  await Promise.resolve();
  const close = denied.onclose;
  expect(close).not.toBeNull();
  if (failure === "error then close") {
    denied.onerror?.call(denied, new Event("error"));
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    expect(denied.close).toHaveBeenCalledTimes(1);
  }
  close?.call(denied, { code: 1006 } as CloseEvent);
  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(onHint).not.toHaveBeenCalled();
});

test("a scope closure after ready still invokes the immediate reauthorization callback", async () => {
  const socket = socketStub();
  const onUnavailable = mock(() => {});
  const onScopeClosed = mock(() => {});
  const subscription = createLiveSubscription(topic, async () => socket, () => true,
    () => ({ onHint: () => {}, onUnavailable, onScopeClosed }));
  expect(subscription.connect()).toBe(true);
  await Promise.resolve();
  socket.onmessage?.call(socket, new MessageEvent("message", { data: JSON.stringify({ kind: "ready" }) }));
  socket.onerror?.call(socket, new Event("error"));
  socket.onclose?.call(socket, { code: 1008 } as CloseEvent);
  expect(onScopeClosed).toHaveBeenCalledTimes(1);
  expect(onUnavailable).not.toHaveBeenCalled();
});

const ready = JSON.stringify({ kind: "ready" });
const position = { kind: "position", visitId: "visit-afternoon", travelerId: "crew:visit-afternoon", latitude: 38.78, longitude: 0.17,
  heading: null, accuracyMeters: 12, updatedAt: 1_800_000_000_000, expiresAt: 1_800_000_900_000 };

function viewer(canReceive = () => true) {
  const sockets: WebSocket[] = [];
  let refused = false;
  const callbacks = { onHint: mock(() => {}), onPosition: mock(() => {}), onUnavailable: mock(() => {}), onScopeClosed: mock(() => {}) };
  const subscription = createLiveSubscription(topic, async () => {
    const socket = socketStub();
    sockets.push(socket);
    return refused ? null : socket;
  }, canReceive, () => callbacks);
  const settle = async () => { for (let i = 0; i < 4; i++) await Promise.resolve(); };
  const last = () => sockets.at(-1)!;
  const send = (data: string) => last().onmessage?.call(last(), new MessageEvent("message", { data }));
  return {
    sockets, callbacks, subscription, send,
    refuse(value: boolean) { refused = value; },
    async open() { subscription.connect(); await settle(); send(ready); },
    async close(code: number) { last().onclose?.call(last(), { code } as CloseEvent); await settle(); },
    async pass(ms: number) { jest.advanceTimersByTime(ms); await settle(); },
  };
}

test("a position frame is handed over at once and asks for no read", async () => {
  const { open, send, pass, callbacks, subscription } = viewer();
  await open();
  send(JSON.stringify(position));
  send(JSON.stringify({ ...position, latitude: 200 }));
  send(JSON.stringify({ ...position, workerName: "Diego" }));
  await pass(1_000);
  expect(callbacks.onPosition.mock.calls).toEqual([[position]] as never);
  expect(callbacks.onHint).not.toHaveBeenCalled();
  subscription.disconnect();
});

test("the channel reopens at once when its lease ends, with one read for the gap", async () => {
  const { sockets, open, close, send, pass, callbacks, subscription } = viewer();
  await open();
  await pass(5 * 60_000);
  await close(1008);
  expect(sockets).toHaveLength(2);
  send(ready);
  await pass(1_000);
  expect(callbacks.onHint).toHaveBeenCalledTimes(1);
  expect(callbacks.onScopeClosed).not.toHaveBeenCalled();
  subscription.disconnect();
});

test("a lease that is not renewed asks for a new authorization", async () => {
  const { refuse, open, close, pass, callbacks, subscription } = viewer();
  await open();
  await pass(5 * 60_000);
  refuse(true);
  await close(1008);
  expect(callbacks.onScopeClosed).toHaveBeenCalledTimes(1);
  expect(callbacks.onUnavailable).not.toHaveBeenCalled();
  subscription.disconnect();
});

test("a lost connection is retried ever more rarely, reported once and followed by one read", async () => {
  const { sockets, refuse, open, close, send, pass, callbacks, subscription } = viewer();
  await open();
  refuse(true);
  await close(1006);
  expect(sockets).toHaveLength(1);
  const attemptsIn = async (ms: number) => {
    const before = sockets.length;
    for (let passed = 0; passed < ms; passed += 500) await pass(500);
    return sockets.length - before;
  };
  const early = await attemptsIn(60_000);
  const late = await attemptsIn(10 * 60_000);
  expect(early).toBeGreaterThanOrEqual(5);
  expect(early).toBeLessThanOrEqual(7);
  expect(late).toBeLessThanOrEqual(10);
  expect(late).toBeGreaterThanOrEqual(5);
  expect(callbacks.onUnavailable).toHaveBeenCalledTimes(1);
  expect(callbacks.onHint).not.toHaveBeenCalled();

  refuse(false);
  for (const before = sockets.length; sockets.length === before;) await pass(500);
  send(ready);
  await pass(1_000);
  expect(callbacks.onHint).toHaveBeenCalledTimes(1);
  subscription.disconnect();
});

test("a socket that never becomes ready is given up and retried", async () => {
  const { sockets, pass, callbacks, subscription } = viewer();
  subscription.connect();
  await pass(0);
  await pass(15_000);
  expect(sockets[0]?.close).toHaveBeenCalledTimes(1);
  expect(callbacks.onUnavailable).toHaveBeenCalledTimes(1);
  await pass(1_000);
  expect(sockets).toHaveLength(2);
  subscription.disconnect();
});

test("nothing is opened or read once the screen is gone", async () => {
  let visible = true;
  const { sockets, open, close, send, pass, callbacks, subscription } = viewer(() => visible);
  await open();
  send(JSON.stringify({ kind: "invalidate" }));
  await close(1006);
  visible = false;
  subscription.disconnect();
  await pass(10 * 60_000);
  expect(sockets).toHaveLength(1);
  expect(callbacks.onHint).not.toHaveBeenCalled();
});
