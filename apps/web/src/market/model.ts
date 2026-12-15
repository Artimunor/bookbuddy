import type { MarketClient } from "@plannearby/api-client";
import type { MarketLocations, MarketQuery, PublicMarketQuery } from "@plannearby/api-contract";
import type { Translator } from "@plannearby/i18n";

type LocationRequest = {
  controller: AbortController;
  listeners: Set<(data: MarketLocations | null) => void>;
};
export type MarketView = {
  client: Pick<MarketClient, "getMarketLocations">;
  t: Translator<"web">["t"];
  countries: Intl.DisplayNames;
  dates: Intl.DateTimeFormat;
  locations: {
    ready: Map<string, MarketLocations>;
    pending: Map<string, LocationRequest>;
  };
};

export type Place = {
  countryCode: string;
  region?: MarketLocations["regions"][number];
  city?: { cityId: string; label: string };
};
export type Area = "anywhere" | "country" | "region" | "city" | "radius";
export type Filters = {
  q: string;
  kind: "all" | "individual" | "team";
  area: Area;
  place: Place;
  radiusKm: string;
};
export const emptyFilters: Filters = { q: "", kind: "all", area: "anywhere", place: { countryCode: "" }, radiusKm: "" };

export function changeArea(filters: Filters, area: Area): Filters {
  const { countryCode, region } = filters.place;
  const place = area === "anywhere" ? emptyFilters.place : area === "country" ? { countryCode }
    : area === "region" ? { countryCode, region } : filters.place;
  return { ...filters, area, place, radiusKm: area === "radius" ? filters.radiusKm : "" };
}

export function marketQuery(market: MarketQuery["market"], filters: Filters): PublicMarketQuery | { market: "mine" } {
  if (market === "mine") return { market };
  const { kind, area, place, radiusKm } = filters;
  const q = filters.q.trim();
  return {
    market,
    ...(market === "workers" && kind !== "all" && { kind }),
    ...(q && { q }),
    ...(area !== "anywhere" && { countryCode: place.countryCode }),
    // Region narrows the city picker, not the circle around the chosen city.
    ...(area === "region" && { regionId: place.region?.regionId ?? "" }),
    ...((area === "city" || area === "radius") && { cityId: place.city?.cityId ?? "" }),
    ...(area === "radius" && { radiusKm: /^\d+$/.test(radiusKm) ? Number(radiusKm) : NaN }),
  };
}
