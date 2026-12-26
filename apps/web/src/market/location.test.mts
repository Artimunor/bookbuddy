import { marketCountries } from "@plannearby/domain";
import { expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { countryChoices, matchingPlaces } from "./location";

const countries = countryChoices(new Intl.DisplayNames("de", { type: "region", fallback: "none" }));
const found = (query: string) => matchingPlaces(countries, query).map(country => country.value);

test("a country is found by its local name, English name or code, with or without accents", () => {
  expect(found("Österreich")).toEqual(["AT"]);
  expect(found("osterreich")).toEqual(["AT"]);
  expect(found("Austria")).toEqual(["AT"]);
  expect(found("at")).toContain("AT");
  expect(found("zzz")).toEqual([]);
});

test("names that start with what was typed come before names that only contain it", () => {
  const ids = found("ger");
  expect(ids[0]).toBe("DE");
  expect(ids.indexOf("DZ")).toBeGreaterThan(0);
});

test("there is exactly one flag file for every market country, with its licence", async () => {
  const files = await readdir(new URL("../../public/flags/7.8.0/", import.meta.url));
  expect(files.sort()).toEqual(["LICENSE", ...marketCountries.map(({ countryCode }) => `${countryCode.toLowerCase()}.svg`)].sort());
});
