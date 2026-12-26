import { expect, test } from "bun:test";
import { knownArea } from "./area";

const europe = knownArea(null, "en");
const spain = knownArea("Dénia, Spain", "en");

test("the map opens on the country an address ends with, in the reader's, English or the country's own words", () => {
  expect(spain).not.toEqual(europe);
  for (const address of ["Carrer Major 8, 03700 Dénia, España", "Carrer Major 8, 03700 Dénia (Spain)", "Calle Mayor 8\nESPANA"]) {
    expect(knownArea(address, "en")).toEqual(spain);
  }
  expect(knownArea("Carrer Major 8, Dénia, Spanien", "de")).toEqual(spain);
});

test("a country name inside a street or a longer word decides nothing", () => {
  expect(knownArea("Avenida de Francia 12, 46023 València", "en")).toEqual(europe);
  expect(knownArea("12 Newfrance", "en")).toEqual(europe);
});

test("a reader in another time zone does not move the map away from the place", () => {
  const zone = process.env.TZ;
  try {
    process.env.TZ = "Atlantic/Madeira";
    expect(knownArea("Avinguda del Port 3, 03730 Xàbia", "en")).toEqual(europe);
    expect(knownArea("Avinguda del Port 3, 03730 Xàbia, Spain", "en")).toEqual(spain);
  } finally {
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  }
});
