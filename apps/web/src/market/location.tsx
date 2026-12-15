import type { MarketLocations } from "@plannearby/api-contract";
import { marketCityOptions, marketCountries, marketGeoAttribution } from "@plannearby/domain";
import { useEffect, useId, useMemo, useState } from "react";
import { Button, Select, StatusBanner, TextField } from "../ui";
import type { Area, MarketView, Place } from "./model";

type LocationProps = {
  view: MarketView;
  area: Exclude<Area, "anywhere">;
  place: Place;
  onChange: (place: Place) => void;
};

export function LocationFields(props: LocationProps) {
  const { view: { countries, t }, area, place, onChange } = props;
  const options = useMemo(() => {
    const collator = new Intl.Collator(countries.resolvedOptions().locale);
    return marketCountries.map(({ countryCode, name }) => ({ countryCode, label: countries.of(countryCode) ?? name }))
      .sort((a, b) => collator.compare(a.label, b.label))
      .map(({ countryCode, label }) => <option value={countryCode} key={countryCode}>{label} · {countryCode}</option>);
  }, [countries]);
  return <div className="grid min-w-0 gap-3 sm:grid-cols-2 [&_.bb-field]:min-w-0 [&_.bb-select]:min-w-0">
    <Select label={t("shared.market.country")} value={place.countryCode} required
      onChange={event => onChange({ countryCode: event.currentTarget.value })}>
      <option value="">{t("shared.market.chooseCountry")}</option>
      {options}
    </Select>
    {area !== "country" && place.countryCode && <CountryFields key={place.countryCode} {...props} />}
  </div>;
}

function CountryFields({ view, area, place, onChange }: LocationProps) {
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
  return <>
    {!!data.regions.length && <Select label={t("shared.market.region")} value={region?.regionId ?? ""} required={required}
      onChange={event => onChange({ countryCode, region: data.regions.find(item => item.regionId === event.currentTarget.value) })}>
      <option value="">{required ? t("shared.market.chooseRegion") : t("shared.market.anywhere")}</option>
      {data.regions.map(item => <option value={item.regionId} key={item.regionId}>{item.name}</option>)}
    </Select>}
    {required && !data.regions.length && <p role="status">{t("shared.market.noMatches")}</p>}
    {!required && <CityFields key={region?.regionId ?? ""} t={t} data={data} place={place} onChange={onChange} />}
  </>;
}

const cityBatch = 40;
function CityFields({ t, data, place, onChange }: Pick<LocationProps, "place" | "onChange"> & { t: MarketView["t"]; data: MarketLocations }) {
  const { city, region } = place;
  const choicesId = useId();
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(cityBatch);
  const { shown, more } = useMemo(() => {
    const shown = marketCityOptions(data, search, region?.regionId, limit + 1);
    const more = shown.length > limit;
    if (more) shown.pop();
    return { shown, more };
  }, [data, search, region, limit]);
  return <div role="group" aria-label={t("shared.market.city")} className="grid min-w-0 gap-3 sm:col-span-2 sm:grid-cols-2">
    <TextField type="search" autoComplete="off" enterKeyHint="next" label={t("shared.market.findCity")} value={search}
      aria-controls={shown.length ? choicesId : undefined}
      onKeyDown={event => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.currentTarget.ownerDocument.getElementById(choicesId)?.focus();
      }}
      onChange={event => {
        setSearch(event.currentTarget.value);
        setLimit(cityBatch);
        if (city) onChange({ countryCode: place.countryCode, region });
      }} />
    {shown.length ? <Select id={choicesId} label={t("shared.market.city")} value={city?.cityId ?? ""} required onChange={event => {
      const selected = shown.find(item => item.cityId === event.currentTarget.value);
      onChange({ ...place, city: selected && { cityId: selected.cityId, label: selected.label } });
    }}>
      <option value="">{t("shared.market.chooseCity")}</option>
      {city && !shown.some(item => item.cityId === city.cityId) && <option value={city.cityId}>{city.label}</option>}
      {shown.map(item => <option key={item.cityId} value={item.cityId}>{item.label}</option>)}
    </Select> : <p role="status" className="self-center text-supporting text-muted">{t("shared.market.noCities")}</p>}
    {city ? <p className="text-supporting sm:col-span-2"><bdi>{city.label}</bdi></p>
      : more && <div className="sm:col-span-2">
        <Button variant="text" onClick={() => setLimit(n => n + cityBatch)}>{t("shared.market.more")}</Button>
      </div>}
  </div>;
}

export function LocationCredit({ t }: Pick<MarketView, "t">) {
  const { sourceUrl, licenseUrl, date } = marketGeoAttribution;
  return <p className="text-caption text-muted">
    <a href={sourceUrl} target="_blank" rel="noreferrer">{t("shared.market.geoCredit", { date })}</a>
    {" · "}<a href={licenseUrl} target="_blank" rel="noreferrer">{t("shared.market.geoLicense")}</a>
  </p>;
}
