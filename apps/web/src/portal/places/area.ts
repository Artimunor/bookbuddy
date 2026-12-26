import { marketPlaceSearchKey } from "@plannearby/domain";
import type { MapView } from "../../ui";

type Area = readonly [zone: string, latitude: number, longitude: number, zoom: number, countryCode?: string];

// Rough middles for opening a map, never a position for a place. A place elsewhere opens on the whole world.
const areas: readonly Area[] = [
  ["Europe/Andorra", 42.55, 1.58, 10, "AD"],
  ["Europe/Vienna", 47.6, 13.4, 6, "AT"],
  ["Europe/Brussels", 50.6, 4.7, 7, "BE"],
  ["Europe/Sofia", 42.7, 25.4, 6, "BG"],
  ["Europe/Zurich", 46.8, 8.2, 7, "CH"],
  ["Asia/Nicosia", 35.05, 33.2, 8, "CY"],
  ["Europe/Prague", 49.8, 15.4, 6, "CZ"],
  ["Europe/Berlin", 51.2, 10.3, 5, "DE"],
  ["Europe/Copenhagen", 56, 10.6, 6, "DK"],
  ["Europe/Tallinn", 58.7, 25.4, 6, "EE"],
  ["Europe/Madrid", 40.2, -3.6, 5, "ES"],
  ["Atlantic/Canary", 28.3, -15.7, 7],
  ["Europe/Helsinki", 64.5, 26, 4, "FI"],
  ["Europe/Paris", 46.6, 2.4, 5, "FR"],
  ["Europe/London", 54.2, -2.8, 5, "GB"],
  ["Europe/Athens", 38.9, 23.6, 5, "GR"],
  ["Europe/Zagreb", 44.6, 16.3, 6, "HR"],
  ["Europe/Budapest", 47.2, 19.4, 6, "HU"],
  ["Europe/Dublin", 53.4, -7.9, 6, "IE"],
  ["Atlantic/Reykjavik", 64.9, -18.7, 5, "IS"],
  ["Europe/Rome", 42.3, 12.5, 5, "IT"],
  ["Europe/Vaduz", 47.15, 9.55, 10, "LI"],
  ["Europe/Vilnius", 55.3, 23.9, 6, "LT"],
  ["Europe/Luxembourg", 49.8, 6.1, 8, "LU"],
  ["Europe/Riga", 56.9, 24.9, 6, "LV"],
  ["Europe/Malta", 35.92, 14.4, 10, "MT"],
  ["Europe/Amsterdam", 52.2, 5.4, 6, "NL"],
  ["Europe/Oslo", 64.5, 13, 4, "NO"],
  ["Europe/Warsaw", 52, 19.3, 5, "PL"],
  ["Europe/Lisbon", 39.6, -8, 6, "PT"],
  ["Atlantic/Madeira", 32.75, -17, 9],
  ["Atlantic/Azores", 38.3, -27.5, 6],
  ["Europe/Bucharest", 45.9, 25, 5, "RO"],
  ["Europe/Stockholm", 62.2, 16.5, 4, "SE"],
  ["Europe/Ljubljana", 46.1, 14.8, 7, "SI"],
  ["Europe/Bratislava", 48.7, 19.5, 6, "SK"],
];

/** A country's names as the reader, an English speaker and its own people write them at the end of an address. */
function countryNames(code: string, locale: string): string[] {
  const own = new Intl.Locale(`und-${code}`).maximize().language;
  return [locale, "en", own].flatMap(language => {
    const name = new Intl.DisplayNames([language], { type: "region", fallback: "none" }).of(code);
    return name ? [marketPlaceSearchKey(name)] : [];
  });
}

/** Where to open the map for a place without a pin: the country its address ends with, otherwise the one the reader's clock is set to. */
export function knownArea(address: string | null, locale: string, zone: string): MapView | undefined {
  const written = marketPlaceSearchKey(address ?? "").replace(/[\s.)]+$/, "");
  const named = written && areas.find(([, , , , code]) => code && countryNames(code, locale).some(name =>
    written.endsWith(name) && !/[\p{L}\p{N}]/u.test(written.at(-name.length - 1) ?? "")));
  const area = named || areas.find(([name]) => name === zone);
  return area && { center: { latitude: area[1], longitude: area[2] }, zoom: area[3] };
}
