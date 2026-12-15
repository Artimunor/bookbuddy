import type { MarketLocation, MarketLocations } from "@plannearby/api-contract";
import { isMarketCountry, marketGeoAttribution, unitSpherePoint } from "@plannearby/domain";
import type { UnitSpherePoint } from "@plannearby/domain";
import type { Bindings } from "../../bindings";

type Assets = NonNullable<Bindings["MARKET_GEO"]>;
type LocationError = "UNAVAILABLE" | "VALIDATION_FAILED";
type Shard = {
  locations: MarketLocations;
  coordinates: number[];
  cityIndexes: Map<string, number>;
  regions: Map<string, string>;
};

// Keep only decoded public data. A Worker cannot share pending I/O across requests.
const snapshots = new WeakMap<Assets, Map<string, Shard>>();

async function readShard(assets: Assets, countryCode: string): Promise<Shard | null> {
  const response = await assets.fetch(`https://market-geo.invalid/${countryCode}.json`);
  if (!response.ok) return null;
  const { attribution, locations, coordinates } = await response.json() as {
    attribution: { date: string }; locations: MarketLocations; coordinates: number[];
  };
  if (attribution.date !== marketGeoAttribution.date || locations.countryCode !== countryCode ||
    !Array.isArray(locations.regions) || !Array.isArray(locations.cities) || !locations.cities.length ||
    !Array.isArray(coordinates) || coordinates.length !== 2 * locations.cities.length) return null;

  const regions = new Map<string, string>();
  for (const { regionId, name } of locations.regions) {
    if (!regionId.startsWith(`${countryCode}.`) || regionId.endsWith(".00") || !name || typeof name !== "string") return null;
    regions.set(regionId, name);
  }
  const cityIndexes = new Map<string, number>();
  for (let i = 0; i < locations.cities.length; i++) {
    const [cityId, name, regionId, aliases] = locations.cities[i]!;
    if (typeof cityId !== "string" || !cityId || !name || typeof name !== "string" ||
      (regionId !== null && !regions.has(regionId)) || (aliases !== null && typeof aliases !== "string")) return null;
    cityIndexes.set(cityId, i);
  }
  if (cityIndexes.size !== locations.cities.length) return null;
  return { locations, coordinates, cityIndexes, regions };
}

async function country(env: Bindings, countryCode: string): Promise<Shard | LocationError> {
  if (!isMarketCountry(countryCode)) return "VALIDATION_FAILED";
  const assets = env.MARKET_GEO;
  if (!assets) return "UNAVAILABLE";
  let cache = snapshots.get(assets);
  if (!cache) snapshots.set(assets, cache = new Map());
  const cached = cache.get(countryCode);
  if (cached) return cached;
  const shard = await readShard(assets, countryCode).catch(() => null);
  if (!shard) return "UNAVAILABLE";
  cache.set(countryCode, shard);
  if (cache.size > 2) cache.delete(cache.keys().next().value!);
  return shard;
}

export async function getMarketLocations(env: Bindings, countryCode: string): Promise<MarketLocations | LocationError> {
  const shard = await country(env, countryCode);
  return typeof shard === "string" ? shard : shard.locations;
}

export async function validateMarketRegion(env: Bindings, countryCode: string, regionId: string): Promise<LocationError | null> {
  const shard = await country(env, countryCode);
  if (typeof shard === "string") return shard;
  return shard.regions.has(regionId) ? null : "VALIDATION_FAILED";
}

export type ResolvedMarketCity = MarketLocation & UnitSpherePoint;

export async function resolveMarketCity(
  env: Bindings, input: { countryCode: string; cityId: string; regionId?: string },
): Promise<ResolvedMarketCity | LocationError> {
  const { countryCode, cityId } = input;
  const shard = await country(env, countryCode);
  if (typeof shard === "string") return shard;
  const index = shard.cityIndexes.get(cityId);
  if (index === undefined) return "VALIDATION_FAILED";
  const [, cityName, regionId] = shard.locations.cities[index]!;
  if (input.regionId !== undefined && regionId !== input.regionId) return "VALIDATION_FAILED";
  const latitude = shard.coordinates[2 * index];
  const longitude = shard.coordinates[2 * index + 1];
  if (typeof latitude !== "number" || Math.abs(latitude) > 90 ||
    typeof longitude !== "number" || Math.abs(longitude) > 180) return "UNAVAILABLE";
  return {
    countryCode, cityId, cityName, regionId, regionName: regionId ? shard.regions.get(regionId)! : null,
    ...unitSpherePoint({ latitude, longitude }),
  };
}
