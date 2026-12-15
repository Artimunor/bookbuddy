import { expect, test } from "bun:test";
import type { MarketLocations } from "../packages/api-contract/src/market";
import { marketCityLabel, marketCityOptions } from "../packages/domain/src/market-geo";

async function locations(countryCode: string): Promise<MarketLocations> {
  const file = Bun.file(new URL(`../apps/api/market-geo/${countryCode}.json`, import.meta.url));
  return (await file.json()).locations;
}

test("same-region homonyms remain distinct even when the picker shows just one result", async () => {
  const us = await locations("US");
  const options = marketCityOptions(us, "Springfield", "US.PA");
  const first = options.find(({ cityId }) => cityId === "4561407");
  const second = options.find(({ cityId }) => cityId === "7259029");
  expect(first?.label).toContain("Pennsylvania");
  expect(second?.label).toContain("Pennsylvania");
  expect(first?.label).not.toEqual(second?.label);
  expect(marketCityOptions(us, "Springfield", "US.PA", 1)[0]).toEqual(first);
  expect(marketCityLabel(us, "7259029")).toBe(second?.label);
  expect(options.some(({ cityId }) => cityId === "4250542")).toBe(false);
  expect(marketCityLabel(us, "4250542")).toContain("Illinois");
});

test("ASCII aliases select the same GeoNames ID as the Unicode city name", async () => {
  const poland = await locations("PL");
  for (const search of ["Lodz", "łódź", "Ło\u0301dz\u0301"]) {
    const cities = marketCityOptions(poland, search, "PL.74");
    expect(cities.find(({ cityId }) => cityId === "3093133")?.name).toBe("Łódź");
  }
});

test("local names and exonyms find the same city in the first page of choices", async () => {
  for (const [countryCode, searches] of [
    ["CZ", [["Praha", "3067696"]]],
    ["DE", [["München", "2867714"], ["Muenchen", "2867714"], ["Cologne", "2886242"]]],
    ["ES", [["Xàbia", "2516336"]]],
    ["GR", [["Αθήνα", "264371"]]],
    ["IT", [["Milano", "3173435"]]],
    ["PT", [["Lisboa", "2267057"]]],
    ["PL", [["Warszawa", "756135"]]],
  ] as const) {
    const data = await locations(countryCode);
    for (const [search, cityId] of searches) {
      const choices = marketCityOptions(data, search, null, 20);
      expect(choices.some((city) => city.cityId === cityId)).toBe(true);
    }
  }
});

test("sections of a city cannot split its exact-city results", async () => {
  const germany = await locations("DE");
  expect(marketCityLabel(germany, "2950159")).toContain("Berlin");
  expect(marketCityLabel(germany, "2940187")).toBeUndefined();
  expect(marketCityLabel(await locations("GB"), "12048423")).toBeUndefined();
});

test("an unspecified admin code does not become a selectable region", async () => {
  const monaco = await locations("MC");
  expect(monaco.regions.some(({ regionId }) => regionId === "MC.00")).toBe(false);
  expect(marketCityOptions(monaco, "Monaco").find(({ cityId }) => cityId === "2993458")).toMatchObject({
    regionId: null, label: "Monaco",
  });
});
