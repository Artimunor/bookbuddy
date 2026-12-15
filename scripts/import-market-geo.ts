import { createReadStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";

const [directory, date, ...extra] = Bun.argv.slice(2);
if (!directory || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || extra.length) {
  throw new Error("Usage: bun scripts/import-market-geo.ts <directory containing cities500.txt, countryInfo.txt and admin1CodesASCII.txt> <snapshot YYYY-MM-DD>");
}
const root = join(import.meta.dir, "..");
const assets = join(root, "apps/api/market-geo");
const attribution = {
  source: "GeoNames",
  sourceUrl: "https://www.geonames.org/",
  license: "CC BY 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  date,
  extracts: ["cities500.zip", "countryInfo.txt", "admin1CodesASCII.txt"].map((file) => `https://download.geonames.org/export/dump/${file}`),
  changes: "Selected and normalized names, deduplicated search aliases, excluded city sections and unknown regions, sorted and grouped by country.",
};

function lines(file: string) {
  return createInterface({ input: createReadStream(join(directory!, file)), crlfDelay: Infinity });
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortKey(name: string) {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function byName(a: { name: string }, b: { name: string }) {
  return compare(sortKey(a.name), sortKey(b.name)) || compare(a.name, b.name);
}

const countries = new Map<string, string>();
for await (const line of lines("countryInfo.txt")) {
  if (!line || line.startsWith("#")) continue;
  const [code, , , , name] = line.split("\t", 5);
  if (!code || !/^[A-Z]{2}$/.test(code) || !name) throw new Error(`Invalid country ${code}`);
  countries.set(code, name.normalize("NFC"));
}

const admin1 = new Map<string, string>();
for await (const line of lines("admin1CodesASCII.txt")) {
  if (!line) continue;
  const [id, name] = line.split("\t", 2);
  if (!id || !/^[A-Z]{2}\.[A-Za-z0-9]+$/.test(id) || !name) throw new Error(`Invalid region ${id}`);
  // GeoNames uses 00 for an unspecified subdivision, even where an admin1 label exists.
  if (!id.endsWith(".00")) admin1.set(id, name.normalize("NFC"));
}

function cityAliases(primaryKey: string, ascii: string | undefined, alternatives: string | undefined) {
  const names = new Map<string, string>();
  if (ascii) names.set(sortKey(ascii), ascii);
  if (alternatives) {
    for (const raw of alternatives.split(",")) {
      const name = raw.trim();
      // The untagged alternate list mixes place names with airport codes and lowercase phonetic transcriptions.
      if (/^[A-Z]{3}$|^[a-z '’-]+$/.test(name) || !/\p{L}/u.test(name) ||
        !/^(?:[\p{L}\p{M}\p{Pd} '’]|\.(?= ))+$/u.test(name)) continue;
      names.set(sortKey(name), name.normalize("NFC"));
    }
  }
  names.delete(primaryKey);
  return names.size ? Array.from(names.values()).join("|") : null;
}

type City = [id: string, name: string, regionId: string | null, aliases: string | null];
type Row = { key: string; city: City; latitude: number; longitude: number };
const shards = new Map<string, Row[]>();
const seen = new Set<string>();
for await (const line of lines("cities500.txt")) {
  if (!line) continue;
  const [id, rawName, ascii, alternatives, lat, lon, , feature, code, , subdivision] = line.split("\t", 11);
  if (feature === "PPLX") continue;
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!code || !countries.has(code) || !id || !/^[1-9]\d*$/.test(id) || seen.has(id) || !rawName ||
    !lat || !lon || !(Math.abs(latitude) <= 90) || !(Math.abs(longitude) <= 180)) {
    throw new Error(`Invalid or duplicate city ${id}`);
  }
  seen.add(id);
  const name = rawName.normalize("NFC");
  const key = sortKey(name);
  const regionId = `${code}.${subdivision}`;
  const city: City = [id, name, admin1.has(regionId) ? regionId : null, cityAliases(key, ascii, alternatives)];
  let rows = shards.get(code);
  if (!rows) shards.set(code, rows = []);
  rows.push({ key, city, latitude, longitude });
}
if (!shards.size || !admin1.size) throw new Error("Empty GeoNames extract");

const directoryEntries = [];
let total = 0;
let largest = 0;
let largestCode = "";
await mkdir(assets, { recursive: true });
for (const [countryCode, rows] of shards) {
  directoryEntries.push({ countryCode, name: countries.get(countryCode)! });
  rows.sort((a, b) => compare(a.key, b.key) || compare(a.city[1], b.city[1]) ||
    compare(a.city[2] ?? "", b.city[2] ?? "") || Number(a.city[0]) - Number(b.city[0]));
  const referenced = new Set<string>();
  const cities: City[] = [];
  const coordinates: number[] = [];
  for (const { city, latitude, longitude } of rows) {
    if (city[2]) referenced.add(city[2]);
    cities.push(city);
    coordinates.push(latitude, longitude);
  }
  const regions = Array.from(referenced, (regionId) => ({ regionId, name: admin1.get(regionId)! })).sort(byName);
  const locations = { countryCode, regions, cities };
  const json = JSON.stringify({ attribution, locations, coordinates }) + "\n";
  const bytes = Buffer.byteLength(json);
  if (bytes > 25 * 1024 * 1024) throw new Error(`${countryCode} exceeds the Workers static asset size limit`);
  if (bytes > largest) {
    largestCode = countryCode;
    largest = bytes;
  }
  total += await Bun.write(join(assets, `${countryCode}.json`), json);
}
const directoryBytes = await Bun.write(join(root, "packages/domain/src/market-countries.json"),
  JSON.stringify({ attribution, countries: directoryEntries.sort(byName) }) + "\n");
console.log(`${seen.size} cities, ${shards.size} assets (${total} bytes, largest ${largestCode} ${largest} bytes), directory ${directoryBytes} bytes.`);
