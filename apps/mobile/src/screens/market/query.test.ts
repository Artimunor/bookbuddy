import { expect, test } from "bun:test";
import { queryFor, searchFor } from "./query";

const place = {
  country: { countryCode: "US", name: "United States" },
  region: { regionId: "US.MI", name: "Michigan" },
  city: { cityId: "4990729", label: "Detroit, Michigan" },
};

test("a region used to find the centre does not restrict a city or cross-border radius search", () => {
  const centre = { countryCode: "US", cityId: "4990729" };
  expect(searchFor("radius", place, " Pilates ", "12")).toEqual({ query: { ...centre, q: "Pilates", radiusKm: 12 } });
  expect(searchFor("city", place, "", "12")).toEqual({ query: centre });
  expect(searchFor("region", place, "", "12")).toEqual({ query: { countryCode: "US", regionId: "US.MI" } });
  expect(searchFor("country", place, "", "12")).toEqual({ query: { countryCode: "US" } });
  expect(searchFor("anywhere", place, "", "12")).toEqual({ query: {} });
});

test("an incomplete selection or malformed radius cannot silently broaden a search", () => {
  expect(searchFor("city", { country: place.country }, "", "")).toEqual({ error: "location" });
  expect(searchFor("region", { country: place.country }, "", "")).toEqual({ error: "location" });
  for (const km of ["", "0", "25.5", "1e2", "1001"]) expect(searchFor("radius", place, "", km)).toEqual({ error: "radius" });
});

test("worker type stays out of work requests and My ads remains unfiltered", () => {
  const search = { q: "haircut", countryCode: "US" };
  expect(queryFor("workers", "team", search)).toEqual({ market: "workers", ...search, kind: "team" });
  expect(queryFor("work", "team", search)).toEqual({ market: "work", ...search });
  expect(queryFor("mine", "team", search)).toEqual({ market: "mine" });
});
