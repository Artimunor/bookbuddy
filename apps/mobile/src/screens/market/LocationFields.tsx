import { getMarketLocationsRoute, type MarketLocations } from "@plannearby/api-contract";
import { marketCityOptions, marketGeoAttribution, marketPlaceSearchKey } from "@plannearby/domain";
import { useEffect, useState } from "react";
import { Keyboard, Linking, View } from "react-native";
import { useRemote } from "../../api";
import { useLocale, useT } from "../../i18n";
import { Button, Card, ListRow, TextField } from "../../ui/controls";
import { Copy, Target } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { countryLabel, matchingCountries, type Country, type CountryChoice } from "./countries";

type Region = MarketLocations["regions"][number];
type City = { cityId: string; label: string };
export type Place = { country?: Country; region?: Region; city?: City };
type Level = "country" | "region" | "city";

export function LocationFields({ level, place, onChange, disabled }: {
  level: Level; place: Place; onChange: (place: Place) => void; disabled?: boolean;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [picker, setPicker] = useState<Level>();
  const { country, region, city } = place;
  const countryCode = country?.countryCode;
  const enabled = !!countryCode && level !== "country" && !disabled;
  const { data, status, refresh } = useRemote(getMarketLocationsRoute, { params: { countryCode: countryCode ?? "" } },
    { enabled, loadOnMount: false });
  // The country directory is immutable for this release. Reuse it even on a long editing session.
  useEffect(() => { if (enabled && status === "idle") void refresh(); }, [enabled, status, refresh]);
  function select(next: Place) {
    Keyboard.dismiss();
    setPicker(undefined);
    onChange(next);
  }
  function toggle(field: Level) {
    setPicker(picker === field ? undefined : field);
  }
  return <Card dense>
    <ListRow label={t("shared.market.country")} description={countryCode ? countryLabel(locale, countryCode) : t("shared.market.chooseCountry")}
      selected={picker === "country"} disabled={disabled} onPress={() => toggle("country")} />
    {picker === "country" && !disabled && <SearchList<CountryChoice> label={t("shared.market.findCountry")} selected={countryCode}
      options={query => matchingCountries(locale, query)} id={item => item.country.countryCode}
      labelOf={item => `${item.label} · ${item.country.countryCode}`}
      onSelect={item => select(item.country.countryCode === countryCode ? place : { country: item.country })} />}
    {country && level !== "country" && picker !== "country" && <>
      <ListRow label={t("shared.market.region")} description={region?.name ?? (level === "city" ? t("shared.market.anywhere") : t("shared.market.chooseRegion"))}
        disabled={disabled} selected={picker === "region"} onPress={() => toggle("region")} />
      {picker === "region" && data && <>
        {level === "city" && <ListRow label={t("shared.market.anywhere")} selected={!region} onPress={() => select(region ? { country } : place)} />}
        <SearchList<Region> label={t("shared.market.findRegion")} selected={region?.regionId}
          options={query => matching(data.regions, query, item => item.regionId)} id={item => item.regionId}
          labelOf={item => `${item.name} · ${item.regionId}`}
          onSelect={item => select(item.regionId === region?.regionId ? place : { country, region: item })} />
      </>}
      {level === "city" && picker !== "region" && <>
        <ListRow label={t("shared.market.city")} description={city?.label ?? t("shared.market.chooseCity")}
          selected={picker === "city"} disabled={disabled} onPress={() => toggle("city")} />
        {picker === "city" && data && <SearchList<City> label={t("shared.market.findCity")} selected={city?.cityId}
          options={(query, limit) => marketCityOptions(data, query, region?.regionId, limit)} id={item => item.cityId}
          labelOf={item => item.label} empty={t("shared.market.noCities")} onSelect={item => select({ country, region, city: item })} />}
      </>}
      {enabled && !data && (status === "error" ? <>
        <Copy accessibilityLiveRegion="polite">{t("shared.market.locationsError")}</Copy>
        <Button label={t("shared.action.retry")} variant="neutral" onPress={() => void refresh()} />
      </> : <Copy accessibilityLiveRegion="polite">{status === "offline" ? t("shared.status.offline") : t("shared.market.loading")}</Copy>)}
    </>}
  </Card>;
}

function matching<T extends { name: string }>(items: readonly T[], query: string, key: (item: T) => string) {
  if (!query) return items;
  const needle = marketPlaceSearchKey(query);
  return items.filter(item => marketPlaceSearchKey(item.name).includes(needle) || key(item).toLowerCase().includes(needle));
}

const pageSize = 20;
function SearchList<T>({ label, options, selected, id, labelOf, onSelect, empty }: {
  label: string; options: (query: string, limit: number) => readonly T[]; selected?: string;
  id: (item: T) => string; labelOf: (item: T) => string; onSelect: (item: T) => void; empty?: string;
}) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const choices = options(search.trim(), limit + 1);
  return <View style={{ gap: 8 }}>
    <TextField label={label} value={search} autoCorrect={false} inputMode="search"
      onChangeText={value => { setSearch(value); setLimit(pageSize); }} />
    {!choices.length && <Copy accessibilityLiveRegion="polite">{empty ?? t("shared.market.noMatches")}</Copy>}
    {choices.slice(0, limit).map(item => <ListRow key={id(item)} label={labelOf(item)} selected={id(item) === selected} onPress={() => onSelect(item)} />)}
    {choices.length > limit && <Button variant="quiet" label={t("shared.market.more")} onPress={() => setLimit(limit + pageSize)} />}
  </View>;
}

export function GeoCredit() {
  const t = useT();
  const { color } = useBeaconTheme();
  const [fallback, setFallback] = useState<string>();
  const { date, sourceUrl, licenseUrl } = marketGeoAttribution;
  return <View>
    {[{ label: t("shared.market.geoCredit", { date }), url: sourceUrl }, { label: t("shared.market.geoLicense"), url: licenseUrl }].map(({ label, url }) =>
      <Target key={url} accessibilityRole="link" accessibilityLabel={label} style={{ justifyContent: "center" }}
        onPress={() => { void Linking.openURL(url).catch(() => setFallback(url)); }}>
        <Copy variant="caption" style={{ color: color.brandInk, textDecorationLine: "underline" }}>{label}</Copy>
      </Target>)}
    {!!fallback && <Copy selectable>{fallback}</Copy>}
  </View>;
}
