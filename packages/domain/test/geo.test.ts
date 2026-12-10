import { expect, test } from "bun:test";
import {
  cartoBasemapTileUrls,
  bearingDegrees,
  buildSlippyTileGrid,
  estimateEtaMinutes,
  fitMapViewport,
  formatDistance,
  haversineMeters,
  projectToViewport,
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
