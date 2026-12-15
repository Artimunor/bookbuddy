import { marketQuerySchema, type MarketQuery } from "@plannearby/api-contract";
import type { Place } from "./LocationFields";

export type Market = MarketQuery["market"];
export type WorkerType = NonNullable<MarketQuery["kind"]> | "all";
export type Scope = "anywhere" | "country" | "region" | "city" | "radius";
export type Search = Pick<MarketQuery, "q" | "countryCode" | "regionId" | "cityId" | "radiusKm">;

export function searchFor(scope: Scope, place: Place, service: string, km: string):
  { query: Search } | { error: "location" | "radius" | "service" } {
  const city = scope === "city" || scope === "radius";
  if ((scope !== "anywhere" && !place.country) || (scope === "region" && !place.region) || (city && !place.city)) {
    return { error: "location" };
  }
  const q = service.trim();
  const parsed = marketQuerySchema.safeParse({
    market: "work", ...(q && { q }), ...(scope !== "anywhere" && { countryCode: place.country?.countryCode }),
    ...(scope === "region" && { regionId: place.region?.regionId }), ...(city && { cityId: place.city?.cityId }),
    ...(scope === "radius" && { radiusKm: km }),
  });
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return { error: field === "radiusKm" ? "radius" : field === "q" ? "service" : "location" };
  }
  const { market: _market, ...query } = parsed.data;
  return { query };
}

export function queryFor(market: Market, type: WorkerType, search: Search): MarketQuery {
  if (market === "mine") return { market };
  return market === "workers" && type !== "all" ? { market, ...search, kind: type } : { market, ...search };
}
