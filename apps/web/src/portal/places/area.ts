import { marketPlaceSearchKey } from "@plannearby/domain";
import type { MapView } from "../../ui";

type Country = readonly [code: string, latitude: number, longitude: number, zoom: number];

// Rough middles for opening a map, never a position for a place.
const countries: readonly Country[] = [
  ["AD", 42.55, 1.58, 10],
  ["AT", 47.6, 13.4, 6],
  ["BE", 50.6, 4.7, 7],
  ["BG", 42.7, 25.4, 6],
  ["CH", 46.8, 8.2, 7],
  ["CY", 35.05, 33.2, 8],
  ["CZ", 49.8, 15.4, 6],
  ["DE", 51.2, 10.3, 5],
  ["DK", 56, 10.6, 6],
  ["EE", 58.7, 25.4, 6],
  ["ES", 40.2, -3.6, 5],
  ["FI", 64.5, 26, 4],
  ["FR", 46.6, 2.4, 5],
  ["GB", 54.2, -2.8, 5],
  ["GR", 38.9, 23.6, 5],
  ["HR", 44.6, 16.3, 6],
  ["HU", 47.2, 19.4, 6],
  ["IE", 53.4, -7.9, 6],
  ["IS", 64.9, -18.7, 5],
  ["IT", 42.3, 12.5, 5],
  ["LI", 47.15, 9.55, 10],
  ["LT", 55.3, 23.9, 6],
  ["LU", 49.8, 6.1, 8],
  ["LV", 56.9, 24.9, 6],
  ["MT", 35.92, 14.4, 10],
  ["NL", 52.2, 5.4, 6],
  ["NO", 64.5, 13, 4],
  ["PL", 52, 19.3, 5],
  ["PT", 39.6, -8, 6],
  ["RO", 45.9, 25, 5],
  ["SE", 62.2, 16.5, 4],
  ["SI", 46.1, 14.8, 7],
  ["SK", 48.7, 19.5, 6],
];

// Nearly all of Europe on a phone, the rest a short drag away.
const europe: MapView = { center: { latitude: 50, longitude: 11 }, zoom: 3 };

/** A country's names as the reader, an English speaker and its own people write them at the end of an address. */
function countryNames(code: string, locale: string): string[] {
  const own = new Intl.Locale(`und-${code}`).maximize().language;
  return [locale, "en", own].flatMap(language => {
    const name = new Intl.DisplayNames([language], { type: "region", fallback: "none" }).of(code);
    return name ? [marketPlaceSearchKey(name)] : [];
  });
}

/** Where to open the map for a place without a pin. The reader's own clock is no hint: many look after a place in another country. */
export function knownArea(address: string | null, locale: string): MapView {
  const written = marketPlaceSearchKey(address ?? "").replace(/[\s.)]+$/, "");
  const country = written && countries.find(([code]) => countryNames(code, locale).some(name =>
    written.endsWith(name) && !/[\p{L}\p{N}]/u.test(written.at(-name.length - 1) ?? "")));
  return country ? { center: { latitude: country[1], longitude: country[2] }, zoom: country[3] } : europe;
}
