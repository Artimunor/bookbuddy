import { expect, test } from "bun:test";
import { knownArea } from "./area";

const madrid = "Europe/Madrid";
const middle = (address: string | null, locale = "en", zone = madrid) => knownArea(address, locale, zone)?.center;

test("the country an address ends with wins over the reader's clock", () => {
  const spain = middle(null);
  expect(spain).toBeDefined();
  for (const address of ["Carrer Major 8, 03700 Dénia, Spain", "Carrer Major 8, 03700 Dénia, España", "Carrer Major 8, 03700 Dénia (Spain)", "Calle Mayor 8\nESPANA"]) {
    expect(middle(address, "en", "Europe/London")).toEqual(spain);
  }
  expect(middle("Carrer Major 8, Dénia, Spanien", "de", "Europe/Berlin")).toEqual(spain);
});

test("a country name inside a street or a longer word decides nothing", () => {
  const spain = middle(null);
  expect(middle("Avenida de Francia 12, 46023 València")).toEqual(spain);
  expect(middle("12 Newfrance")).toEqual(spain);
});

test("the islands open on themselves and an unlisted zone opens on nothing", () => {
  expect(middle("Calle Triana 4, Las Palmas", "es", "Atlantic/Canary")).not.toEqual(middle(null));
  expect(knownArea("12 Main Street", "en", "America/Chicago")).toBeUndefined();
});
