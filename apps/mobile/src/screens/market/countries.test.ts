import { expect, test } from "bun:test";
import { countryLabel, matchingCountries } from "./countries";

test("country display follows the UI language even after selecting in a different locale", () => {
  const choice = matchingCountries("de", "Deutschland").find(item => item.country.countryCode === "DE");
  expect(choice?.label).toBe("Deutschland");
  expect(countryLabel("es", "DE")).toBe("Alemania");
  expect(countryLabel("de", "DE")).toBe("Deutschland");
});

test("a localized country remains searchable by folded local spelling, English name and ISO code", () => {
  for (const search of ["Espana", "Spain"]) {
    const result = matchingCountries("es", search).find(item => item.country.countryCode === "ES");
    expect(result?.label).toBe("España");
  }
  expect(matchingCountries("es", "gb").some(item => item.country.countryCode === "GB")).toBe(true);
  expect(matchingCountries("pl", "Polska").some(item => item.country.countryCode === "PL")).toBe(true);
});
