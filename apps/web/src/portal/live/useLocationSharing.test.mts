import { expect, mock, test } from "bun:test";
import { createPortalApi } from "../session/api";
import { createLocationSharing } from "./useLocationSharing";

const at = 1_800_000_000_000;
const ok = (data: unknown) => Response.json({ ok: true, data, meta: { serverTime: at, requestId: "share" } });
const shared = () => ok({ visitId: "visit-1", sharing: true, expiresAt: at + 900_000 });
const removed = () => ok({ visitId: "visit-1", sharing: false });

function setup() {
  const requests: string[] = [];
  let answer: (method: string) => Response | Promise<Response> = (method) => method === "DELETE" ? removed() : shared();
  const api = createPortalApi({
    identity: { sessionId: "session-1", contextId: "context-1" },
    getLocale: () => "en", isCurrent: () => true, onSessionChanged: () => {},
    fetch: async (_url, { method }) => { requests.push(method!); return answer(method!); },
  });
  let onPosition: PositionCallback = () => {};
  const clearWatch = mock(() => {});
  const connection = new EventTarget();
  const share = createLocationSharing(api, "visit-1", {
    connection, geolocation: { clearWatch, watchPosition: (success) => { onPosition = success; return 7; } },
  });
  const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 5); });
  return {
    share, requests, clearWatch, connection, settle,
    answer(next: typeof answer) { answer = next; },
    move: () => onPosition({ coords: { latitude: 38.78, longitude: 0.17, heading: null, accuracy: 10 } } as GeolocationPosition),
    async begin() { share.toggle(true); this.move(); await settle(); },
  };
}

test("a failed stop ends capture, says so, and stays available until the point is removed", async () => {
  const page = setup();
  await page.begin();
  expect(page.share.snapshot()).toEqual({ sharing: true, busy: false, problem: null });

  page.answer(() => { throw new TypeError("offline"); });
  page.share.toggle(false);
  expect(page.clearWatch).toHaveBeenCalledWith(7);
  await page.settle();
  expect(page.share.snapshot()).toEqual({ sharing: true, busy: false, problem: "not_removed" });
  page.move();
  await page.settle();
  expect(page.requests).toEqual(["PUT", "DELETE"]);

  page.answer(removed);
  page.share.toggle(false);
  await page.settle();
  expect(page.share.snapshot()).toEqual({ sharing: false, busy: false, problem: null });
  page.connection.dispatchEvent(new Event("online"));
  await page.settle();
  expect(page.requests).toEqual(["PUT", "DELETE", "DELETE"]);
});

test("a failed stop is retried once when the connection returns", async () => {
  const page = setup();
  await page.begin();
  page.answer(() => { throw new TypeError("offline"); });
  page.share.toggle(false);
  await page.settle();
  for (let i = 0; i < 2; i++) {
    page.connection.dispatchEvent(new Event("online"));
    await page.settle();
  }
  expect(page.requests).toEqual(["PUT", "DELETE", "DELETE"]);
  expect(page.share.snapshot()).toMatchObject({ sharing: true, problem: "not_removed" });
});

test("a stop waits for the position in flight, and an unread visit does not hide it", async () => {
  const page = setup();
  const held = Promise.withResolvers<Response>();
  page.answer((method) => method === "PUT" ? held.promise : removed());
  await page.begin();
  page.share.toggle(false);
  page.share.adopt(null);
  await page.settle();
  expect(page.requests).toEqual(["PUT"]);
  expect(page.share.snapshot().busy).toBe(true);
  held.resolve(shared());
  await page.settle();
  expect(page.requests).toEqual(["PUT", "DELETE"]);
  expect(page.share.snapshot().sharing).toBe(false);
});

test("sharing outlives a visit that cannot be read, and ends once the server says so", async () => {
  const page = setup();
  await page.begin();
  page.share.adopt(null);
  expect(page.share.snapshot().sharing).toBe(true);
  page.answer(() => { throw new TypeError("offline"); });
  page.share.toggle(false);
  await page.settle();
  page.share.adopt(false);
  expect(page.share.snapshot()).toEqual({ sharing: false, busy: false, problem: null });
});
