import { afterEach, beforeEach, expect, jest, mock, test } from "bun:test";
import type { ArrivalMap, LivePosition } from "@plannearby/api-contract";
import { nextLivePointChange } from "../../domain/src/geo";
import { createLiveMap } from "../src";

const start = 1_800_000_000_000;
beforeEach(() => { jest.useFakeTimers({ now: start }); });
afterEach(() => { jest.useRealTimers(); });

const crew = { id: "crew:visit-1", role: "crew" as const, label: "Reformas Ruiz", initials: "RR", latitude: 38.78, longitude: 0.17,
  heading: null, accuracyMeters: 10, updatedAt: start - 10_000, expiresAt: start + 890_000, isViewer: false };
const map = (...travelers: ArrivalMap["travelers"]): ArrivalMap => ({
  destination: { latitude: 38.79, longitude: 0.166, label: "Villa Mar" }, travelers, viewerSharing: false,
});
const frame = (changes: Partial<LivePosition> = {}) => ({
  kind: "position", visitId: "visit-1", travelerId: crew.id, latitude: 38.785, longitude: 0.168, heading: 90, accuracyMeters: 8,
  updatedAt: start + 5_000, expiresAt: start + 905_000, ...changes,
}) as LivePosition;
function setup(first: ArrivalMap | null = map(crew)) {
  const reread = mock(() => {});
  const live = createLiveMap("visit-1", { reread, nextChange: nextLivePointChange });
  live.adopt(first, start);
  return { live, reread, marker: () => live.snapshot().map?.travelers[0] };
}

test("a frame moves its marker and keeps who it is", () => {
  const { live, reread, marker } = setup();
  live.receive(frame());
  expect(marker()).toEqual({ ...crew, latitude: 38.785, longitude: 0.168, heading: 90, accuracyMeters: 8, updatedAt: start + 5_000, expiresAt: start + 905_000 });
  expect(reread).not.toHaveBeenCalled();
});

test("a frame for another visit of the same job is ignored", () => {
  const { live, reread, marker } = setup();
  live.receive(frame({ visitId: "visit-2" as LivePosition["visitId"] }));
  live.receive(frame({ visitId: "visit-2" as LivePosition["visitId"], travelerId: "worker:diego" }));
  expect(marker()).toEqual(crew);
  expect(reread).not.toHaveBeenCalled();
});

test("a late frame never replaces a newer point, and neither does a read that started before it", () => {
  const { live, marker } = setup();
  live.receive(frame({ updatedAt: start + 20_000, latitude: 38.788 }));
  live.receive(frame({ updatedAt: start + 5_000 }));
  live.receive(frame({ updatedAt: start + 20_000 }));
  expect(marker()?.latitude).toBe(38.788);
  live.adopt(map(crew), start + 19_000);
  expect(marker()).toMatchObject({ latitude: 38.788, updatedAt: start + 20_000 });
  live.adopt(map({ ...crew, latitude: 38.789, updatedAt: start + 30_000 }), start + 31_000);
  expect(marker()?.latitude).toBe(38.789);
});

test("a frame that arrives after a trip has stopped brings nobody back", () => {
  const { live, reread } = setup();
  live.receive(frame());
  live.adopt(null, start + 6_000);
  live.receive(frame({ updatedAt: start + 5_900 }));
  expect(live.snapshot().map).toBeNull();
  expect(reread).not.toHaveBeenCalled();
  live.receive(frame({ updatedAt: start + 6_100 }));
  expect(live.snapshot().map).toBeNull();
  expect(reread).toHaveBeenCalledTimes(1);
  live.adopt(map({ ...crew, id: "customer:claire", role: "customer" }), start + 6_050);
  expect(live.snapshot().map?.travelers.map(({ id }) => id)).toEqual(["customer:claire"]);
});

test("an unknown marker asks for one read a minute", () => {
  const { live, reread } = setup();
  const unknown = (seconds: number) => live.receive(frame({ travelerId: "worker:diego", updatedAt: start + seconds * 1_000 }));
  for (const seconds of [1, 15, 30, 59]) {
    jest.setSystemTime(start + seconds * 1_000);
    unknown(seconds);
  }
  expect(reread).toHaveBeenCalledTimes(1);
  jest.setSystemTime(start + 61_000);
  unknown(61);
  expect(reread).toHaveBeenCalledTimes(2);
  expect(live.snapshot().map).toEqual(map(crew));
});

test("time passes on the map without frames, by the server's clock, and only while someone looks", () => {
  const { live } = setup();
  live.adopt(map({ ...crew, updatedAt: start + 3_600_000 }), start + 3_600_000); // This phone is an hour slow.
  const ages: number[] = [];
  live.subscribe(() => { ages.push((live.snapshot().now - (start + 3_600_000)) / 1000); });
  jest.advanceTimersByTime(60_000);
  expect(ages).toEqual([]);
  const stop = live.run();
  jest.advanceTimersByTime(20 * 60_000);
  expect(ages).toEqual([60, 90, 120, 180, 240, 300, 900]);
  stop();
  live.adopt(map({ ...crew, updatedAt: start + 5_000_000 }), start + 5_000_000);
  ages.length = 0;
  jest.advanceTimersByTime(20 * 60_000);
  expect(ages).toEqual([]);
});

test("while someone looks, the clock moves on exactly at each time the screen depends on, also without a map", () => {
  const { live } = setup(null);
  const stop = live.run();
  live.adopt(null, start, { opensAt: start + 1_000, closesAt: start + 40 * 86_400_000 });
  jest.advanceTimersByTime(999);
  expect(live.snapshot().now).toBe(start);
  jest.advanceTimersByTime(1);
  expect(live.snapshot().now).toBe(start + 1_000);
  jest.advanceTimersByTime(40 * 86_400_000 - 1_000);
  expect(live.snapshot().now).toBe(start + 40 * 86_400_000);
  stop();
});

test("an open map drops its markers when the trip window closes, and no late frame or read brings them back", () => {
  const { live, marker } = setup();
  const closesAt = start + 60_000;
  const trip = { opensAt: start - 3_600_000, closesAt };
  const stop = live.run();
  live.adopt(map(crew), start, trip);
  jest.advanceTimersByTime(5_000);
  live.receive(frame());
  jest.advanceTimersByTime(54_999);
  expect(marker()).toMatchObject({ updatedAt: start + 5_000 });
  jest.advanceTimersByTime(1);
  expect(live.snapshot()).toEqual({ map: null, now: closesAt });
  live.receive(frame({ updatedAt: closesAt + 1_000 }));
  live.adopt(map(crew), closesAt + 2_000, trip);
  expect(live.snapshot().map).toBeNull();
  stop();
});

test("a map that was out of sight at the closing time shows no marker on return", () => {
  const { live } = setup();
  live.adopt(map(crew), start, { opensAt: start - 3_600_000, closesAt: start + 60_000 });
  jest.advanceTimersByTime(120_000);
  live.run()();
  expect(live.snapshot().map).toBeNull();
});
