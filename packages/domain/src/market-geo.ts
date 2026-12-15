import directory from "./market-countries.json";

export const marketCountries: readonly { countryCode: string; name: string }[] = directory.countries;
export const marketGeoAttribution = directory.attribution;
const countryCodes = new Set(marketCountries.map(({ countryCode }) => countryCode));

export function isMarketCountry(code: string): boolean {
  return countryCodes.has(code);
}

export function marketPlaceSearchKey(text: string): string {
  return text.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

type City = readonly [cityId: string, name: string, regionId: string | null, aliases: string | null];
type Directory = {
  readonly regions: readonly { regionId: string; name: string }[];
  readonly cities: readonly City[];
};

type CityOption = { cityId: string; name: string; regionId: string | null; label: string };

// The importer keeps homonyms together even when only part of the list is visible.
function cityOption(directory: Directory, index: number): CityOption {
  const [cityId, name, regionId] = directory.cities[index]!;
  const region = regionId && directory.regions.find((entry) => entry.regionId === regionId)?.name;
  const before = directory.cities[index - 1];
  const after = directory.cities[index + 1];
  const duplicate = (before?.[1] === name && before[2] === regionId) || (after?.[1] === name && after[2] === regionId);
  const place = region ? `${name}, ${region}` : name;
  return { cityId, name, regionId, label: duplicate ? `${place} · ${cityId}` : place };
}

export function marketCityLabel(directory: Directory, cityId: string): string | undefined {
  const index = directory.cities.findIndex(([id]) => id === cityId);
  return index < 0 ? undefined : cityOption(directory, index).label;
}

// Fold aliases once per loaded directory, not once per keystroke. A released country keeps no search index.
const searchKeys = new WeakMap<Directory, string[]>();

export function marketCityOptions(directory: Directory, search: string, regionId?: string | null, limit = Infinity): CityOption[] {
  const query = marketPlaceSearchKey(search);
  if (query.includes("|")) return [];
  let keys = searchKeys.get(directory);
  if (query && !keys) {
    keys = directory.cities.map(([, name, , aliases]) => marketPlaceSearchKey(aliases ? `|${name}|${aliases}|` : `|${name}|`));
    searchKeys.set(directory, keys);
  }
  const prefix = `|${query}`;
  const exact = `${prefix}|`;
  const options: CityOption[] = [];
  const exactAliases: number[] = [];
  const prefixes: number[] = [];
  const aliasPrefixes: number[] = [];
  const substrings: number[] = [];
  for (let i = 0; i < directory.cities.length && options.length < limit; i++) {
    const city = directory.cities[i]!;
    if (regionId && city[2] !== regionId) continue;
    if (query && keys && city[0] !== query) {
      const key = keys[i]!;
      if (!key.includes(query)) continue;
      if (!key.startsWith(exact)) {
        const bucket = key.includes(exact) ? exactAliases : key.startsWith(prefix) ? prefixes
          : key.includes(prefix) ? aliasPrefixes : substrings;
        if (bucket.length < limit) bucket.push(i);
        continue;
      }
    }
    options.push(cityOption(directory, i));
  }
  for (const bucket of [exactAliases, prefixes, aliasPrefixes, substrings]) {
    for (const index of bucket) {
      if (options.length >= limit) return options;
      options.push(cityOption(directory, index));
    }
  }
  return options;
}
