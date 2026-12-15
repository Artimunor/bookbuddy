import { expect, test } from "bun:test";
import {
  cartoBasemapTileUrls,
  bearingDegrees,
  buildSlippyTileGrid,
  estimateEtaMinutes,
  fitMapViewport,
  formatDistance,
  haversineMeters,
  metersForSquaredChord,
  projectToViewport,
  squaredChordForMeters,
  unitSpherePoint,
} from "../src/geo";

test("haversineMeters, formatDistance, bearingDegrees and estimateEtaMinutes match real-world Xàbia distances", () => {
  const villaMar = { latitude: 38.7895, longitude: 0.1661 };
  const foremanVan = { latitude: 38.7812, longitude: 0.1785 };
  const meters = haversineMeters(foremanVan, villaMar);
  expect(meters).toBeGreaterThan(1300);
  expect(meters).toBeLessThan(1500);
  expect(formatDistance(meters)).toBe("1.4 km");
  expect(formatDistance(35)).toBe("< 50 m");
  expect(formatDistance(344)).toBe("340 m");
  expect(formatDistance(14200)).toBe("14 km");
  expect(estimateEtaMinutes(meters)).toBe(3);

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
