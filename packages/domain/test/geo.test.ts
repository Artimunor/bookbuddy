import { expect, test } from "bun:test";
import {
  cartoBasemapTileUrls,
  bearingDegrees,
  buildSlippyTileGrid,
  fitMapViewport,
  followMapViewport,
  haversineMeters,
  livePointMinutes,
  livePointStep,
  mayArriveLater,
  metersForSquaredChord,
  nextLivePointChange,
  projectToViewport,
  roundDistance,
  squaredChordForMeters,
  unitSpherePoint,
} from "../src/geo";

test("haversineMeters, roundDistance and bearingDegrees match real-world Xàbia distances", () => {
  const villaMar = { latitude: 38.7895, longitude: 0.1661 };
  const foremanVan = { latitude: 38.7812, longitude: 0.1785 };
  const meters = haversineMeters(foremanVan, villaMar);
  expect(meters).toBeGreaterThan(1300);
  expect(meters).toBeLessThan(1500);
  expect(roundDistance(meters)).toEqual({ value: 1.4, unit: "km" });
  expect(roundDistance(4)).toEqual({ value: 50, unit: "m" });
  expect(roundDistance(344)).toEqual({ value: 350, unit: "m" });
  expect(roundDistance(980)).toEqual({ value: 1, unit: "km" });
  expect(roundDistance(14_200)).toEqual({ value: 14, unit: "km" });

  const bearing = bearingDegrees(foremanVan, villaMar);
  expect(bearing).toBeGreaterThan(300);
  expect(bearing).toBeLessThan(330);
});

test("spherical radius agrees with great-circle distances across borders and the dateline", () => {
  for (const [from, to, radius] of [
    [{ latitude: 50.77664, longitude: 6.08342 }, { latitude: 50.77083, longitude: 6.01806 }, 5_000],
    [{ latitude: -18.06667, longitude: 179.31667 }, { latitude: -21.19292, longitude: -175.17678 }, 700_000],
  ] as const) {
    const a = unitSpherePoint(from);
    const b = unitSpherePoint(to);
    const squared = (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
    expect(squared).toBeLessThan(squaredChordForMeters(radius));
    expect(metersForSquaredChord(squared)).toBeCloseTo(haversineMeters(from, to), 5);
  }
});

test("a one-kilometre search separates points on opposite sides of its boundary before rounding", () => {
  const origin = unitSpherePoint({ latitude: 0, longitude: 0 });
  const cutoff = squaredChordForMeters(1000);
  for (const [longitude, included] of [[0.00899321, true], [0.00899322, false]] as const) {
    const point = unitSpherePoint({ latitude: 0, longitude });
    const squared = (point.x - origin.x) ** 2 + (point.y - origin.y) ** 2 + (point.z - origin.z) ** 2;
    expect(squared <= cutoff).toBe(included);
  }
});

test("fitMapViewport projects all points inside bounds and builds valid Web Mercator tiles", () => {
  const points = [
    { latitude: 38.7895, longitude: 0.1661 },
    { latitude: 38.7812, longitude: 0.1785 },
    { latitude: 38.7962, longitude: 0.1558 },
  ];
  const viewport = fitMapViewport(points, 340, 220, { padding: 40 });
  expect(viewport.zoom).toBeGreaterThanOrEqual(12);
  expect(viewport.zoom).toBeLessThanOrEqual(16);

  for (const point of points) {
    const projected = projectToViewport(point, viewport);
    expect(projected.x).toBeGreaterThan(20);
    expect(projected.x).toBeLessThan(320);
    expect(projected.y).toBeGreaterThan(20);
    expect(projected.y).toBeLessThan(200);
  }

  const tiles = buildSlippyTileGrid(viewport, cartoBasemapTileUrls(undefined).light);
  expect(tiles.length).toBeGreaterThanOrEqual(2);
  expect(tiles[0]?.url).toContain("basemaps.cartocdn.com/rastertiles/voyager/");
  expect(tiles[0]?.url).not.toContain("{z}");
});

test("cartoBasemapTileUrls encodes non-empty keys and omits query string when blank", () => {
  for (const blank of [undefined, "", "   "]) {
    const urls = cartoBasemapTileUrls(blank);
    expect(urls.light).toEndWith("@2x.png");
    expect(urls.dark).toEndWith("@2x.png");
    expect(urls.light).not.toContain("?");
    expect(urls.dark).not.toContain("?");
  }

  const viewport = fitMapViewport([{ latitude: 38.7895, longitude: 0.1661 }], 340, 220, { padding: 40 });
  const keyed = cartoBasemapTileUrls(" a b/c ");
  for (const template of [keyed.light, keyed.dark]) {
    const tiles = buildSlippyTileGrid(viewport, template);
    expect(tiles.length).toBeGreaterThanOrEqual(1);
    for (const tile of tiles) {
      expect(tile.url).toEndWith("@2x.png?key=a%20b%2Fc");
      expect(tile.url).not.toContain("{");
    }
  }
});

test("a shared point ages in four steps, exactly at 90 seconds, 5 and 15 minutes", () => {
  const sent = 1_800_000_000_000;
  for (const [age, step] of [
    [0, "live"], [89_999, "live"], [90_000, "late"], [299_999, "late"], [300_000, "lost"], [899_999, "lost"], [900_000, "expired"],
  ] as const) expect(livePointStep(sent, sent + age)).toBe(step);
});

test("each change of the shown age is announced, the minutes of a late point included", () => {
  const sent = 1_800_000_000_000;
  const seen: string[] = [];
  for (let now: number | null = sent; now !== null; now = nextLivePointChange(sent, now)) {
    seen.push(`${(now - sent) / 1000}s ${livePointStep(sent, now)} ${livePointMinutes(sent, now)}`);
  }
  expect(seen).toEqual(["0s live 0", "90s late 1", "120s late 2", "180s late 3", "240s late 4", "300s lost 5", "900s expired 15"]);
});

test("a trip may arrive later only when 60 km/h in a straight line misses the estimate", () => {
  const sent = 1_800_000_000_000;
  const place = { latitude: 38.79, longitude: 0.16 };
  const point = { latitude: 38.88, longitude: 0.16, updatedAt: sent }; // Ten kilometres, so ten minutes.
  expect(mayArriveLater(point, place, sent + 11 * 60_000, sent)).toBe(false);
  expect(mayArriveLater(point, place, sent + 9 * 60_000, sent)).toBe(true);
  expect(mayArriveLater(point, place, sent + 11 * 60_000, sent + 12 * 60_000)).toBe(true);
});

test("the map stays still until a marker nears its edge, then shows everything again", () => {
  const place = { latitude: 38.79, longitude: 0.16 };
  const at = (longitude: number) => [place, { latitude: 38.79, longitude }];
  const first = followMapViewport(null, at(0.2), 340, 236, 52);
  expect(followMapViewport(first, at(0.19), 340, 236, 52)).toBe(first);
  const wider = followMapViewport(first, at(0.4), 340, 236, 52);
  expect(wider.zoom).toBeLessThan(first.zoom);
  for (const point of at(0.4)) {
    const { x } = projectToViewport(point, wider);
    expect(x).toBeGreaterThanOrEqual(52);
    expect(x).toBeLessThanOrEqual(288);
  }
  expect(followMapViewport(wider, at(0.4), 200, 236, 52).width).toBe(200);
});
