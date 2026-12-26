import type { MarketLocations } from "@plannearby/api-contract";
import { marketCityLabel, marketCityOptions, marketCountries, marketGeoAttribution, marketPlaceSearchKey } from "@plannearby/domain";
import { useEffect, useMemo, useState } from "react";
import { Button, Picker, StatusBanner } from "../ui";
import type { Area, MarketView, Place } from "./model";

type LocationProps = {
  view: MarketView;
  area: Exclude<Area, "anywhere">;
  place: Place;
  onChange: (place: Place) => void;
  /** The location field a failed submit points at. */
  invalid?: string;
};

/** Accents and case are ignored; names that start with what was typed come first. */
export function matchingPlaces<T extends { key: string }>(places: readonly T[], query: string): T[] {
  const needle = marketPlaceSearchKey(query);
  const starts: T[] = [];
  const within: T[] = [];
  for (const place of places) {
    if (!place.key.includes(needle)) continue;
    (place.key.startsWith(needle) || place.key.includes(`\0${needle}`) ? starts : within).push(place);
  }
  return starts.concat(within);
}

export function countryChoices(countries: Intl.DisplayNames) {
  const collator = new Intl.Collator(countries.resolvedOptions().locale);
  return marketCountries.map(({ countryCode, name }) => {
    const label = countries.of(countryCode) ?? name;
    return {
      value: countryCode,
      name: label,
      // Files, not imports: a bundler would inline the small flags into the script.
      flag: <img className="pn-flag" src={`/flags/7.8.0/${countryCode.toLowerCase()}.svg`} alt="" width={24} height={18} loading="lazy" />,
      key: marketPlaceSearchKey(`${label}\0${name}\0${countryCode}`),
    };
  }).sort((a, b) => collator.compare(a.name, b.name));
}

export function LocationFields(props: LocationProps) {
  const { view: { countries, t }, area, place, onChange, invalid } = props;
  const options = useMemo(() => countryChoices(countries), [countries]);
  return <div className="grid min-w-0 gap-3 sm:grid-cols-2 [&_.bb-field]:min-w-0">
    <Picker label={t("shared.market.country")} name="countryCode" invalid={invalid === "countryCode"}
      placeholder={t("shared.market.chooseCountry")} value={place.countryCode} options={options}
      search={{ label: t("shared.market.findCountry"), empty: t("shared.market.noMatches"), find: query => matchingPlaces(options, query) }}
      onSelect={countryCode => onChange({ countryCode })} />
    {area !== "country" && place.countryCode && <CountryFields key={place.countryCode} {...props} />}
  </div>;
}

function CountryFields({ view, area, place, onChange, invalid }: LocationProps) {
  const { t, client, locations } = view;
  const { countryCode, region } = place;
  const [data, setData] = useState<MarketLocations | null | undefined>(() => locations.ready.get(countryCode));
  useEffect(() => {
    if (data !== undefined) return;
    const { ready, pending } = locations;
    const cached = ready.get(countryCode);
    if (cached) { setData(cached); return; }
    // Both the filter and the publication dialog can be waiting on the same country.
    let request = pending.get(countryCode);
    if (!request) {
      const controller = new AbortController();
      const listeners = new Set<(value: MarketLocations | null) => void>();
      request = { controller, listeners };
      pending.set(countryCode, request);
      void client.getMarketLocations(countryCode, { signal: controller.signal }).then(result => {
        if (controller.signal.aborted) return;
        pending.delete(countryCode);
        const directory = result.ok && result.data.countryCode === countryCode ? result.data : null;
        if (directory) {
          if (ready.size >= 4) {
            const oldest = ready.keys().next().value;
            if (oldest) ready.delete(oldest);
          }
          ready.set(countryCode, directory);
        }
        for (const notify of listeners) notify(directory);
      });
    }
    const { controller, listeners } = request;
    listeners.add(setData);
    return () => {
      listeners.delete(setData);
      if (!listeners.size && pending.get(countryCode) === request) {
        pending.delete(countryCode);
        controller.abort();
      }
    };
  }, [client, locations, countryCode, data]);

  if (data === null) return <div className="sm:col-span-2">
    <StatusBanner title={t("shared.market.locationsError")} tone="critical" announce="assertive" action={
      <Button variant="secondary" onClick={() => setData(undefined)}>{t("shared.action.retry")}</Button>
    } />
  </div>;
  if (!data) return <p role="status" className="self-center text-muted">{t("shared.market.loading")}</p>;
  const required = area === "region";
  const regions = [
    ...(required ? [] : [{ value: "", name: t("shared.market.anywhere") }]),
    ...data.regions.map(item => ({ value: item.regionId, name: item.name })),
  ].map(option => ({ ...option, key: marketPlaceSearchKey(option.name) }));
  return <>
    {!!data.regions.length && <Picker label={t("shared.market.region")} value={region?.regionId ?? ""} options={regions}
      placeholder={required ? t("shared.market.chooseRegion") : undefined}
      search={{ label: t("shared.market.findRegion"), empty: t("shared.market.noMatches"), find: query => matchingPlaces(regions, query) }}
      onSelect={regionId => onChange({ countryCode, region: data.regions.find(item => item.regionId === regionId) })} />}
    {required && !data.regions.length && <p role="status">{t("shared.market.noMatches")}</p>}
    {!required && <CityField t={t} data={data} place={place} onChange={onChange} invalid={invalid} />}
  </>;
}

const cityBatch = 40;
function CityField({ t, data, place, onChange, invalid }: Pick<LocationProps, "place" | "onChange" | "invalid"> & { t: MarketView["t"]; data: MarketLocations }) {
  const { city, region } = place;
  const chosen = city && { value: city.cityId, name: city.label };
  return <Picker label={t("shared.market.city")} name="cityId" invalid={invalid === "cityId"}
    placeholder={t("shared.market.chooseCity")} value={city?.cityId ?? ""} options={chosen ? [chosen] : []}
    search={{
      label: t("shared.market.findCity"), empty: t("shared.market.noCities"), step: { size: cityBatch, more: t("shared.market.more") },
      find: (query, limit) => {
        const found = marketCityOptions(data, query, region?.regionId, limit).map(({ cityId, label }) => ({ value: cityId, name: label }));
        // With nothing typed the chosen city leads, so it is never hidden behind "more".
        return chosen && !query.trim() ? [chosen, ...found.filter(option => option.value !== chosen.value)] : found;
      },
    }}
    onSelect={cityId => onChange({ ...place, city: { cityId, label: marketCityLabel(data, cityId)! } })} />;
}

export function LocationCredit({ t }: Pick<MarketView, "t">) {
  const { sourceUrl, licenseUrl, date } = marketGeoAttribution;
  return <p className="text-caption text-muted">
    <a href={sourceUrl} target="_blank" rel="noreferrer">{t("shared.market.geoCredit", { date })}</a>
    {" · "}<a href={licenseUrl} target="_blank" rel="noreferrer">{t("shared.market.geoLicense")}</a>
  </p>;
}
