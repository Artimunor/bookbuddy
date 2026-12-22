import { marketLimits } from "@plannearby/api-contract";
import type { Translator } from "@plannearby/i18n";
import type { LocaleTag } from "@plannearby/i18n/locales";
import { useState } from "react";
import { View } from "react-native";
import { useT } from "../../i18n";
import { Dock, Sheet, TextField } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { ChoiceRadio } from "../s-12/ChoiceRadio";
import { GeoCredit, LocationFields, type Place } from "./LocationFields";
import { countryLabel } from "./countries";
import { searchFor, type Scope, type Search } from "./query";

export type Filters = { scope: Scope; place: Place; query: Search };
export const anywhere: Filters = { scope: "anywhere", place: {}, query: {} };

export function filterSummary(t: Translator<"mobile">["t"], { place, query, scope }: Filters, locale: LocaleTag) {
  const country = place.country && countryLabel(locale, place.country.countryCode);
  const location = [place.city?.label ?? place.region?.name, country].filter(Boolean).join(", ");
  const area = scope === "anywhere" ? t("shared.market.anywhere") : query.radiusKm === undefined ? location :
    t("shared.market.within", { km: query.radiusKm, city: location });
  return [query.q, area].filter(Boolean).join(" · ");
}

export function FilterSheet({ applied, onApply, onReset, onClose }: {
  applied: Filters; onApply: (next: Filters) => void; onReset: () => void; onClose: () => void;
}) {
  const t = useT();
  const [scope, setScope] = useState(applied.scope);
  const [place, setPlace] = useState(applied.place);
  const [q, setQ] = useState(applied.query.q ?? "");
  const [km, setKm] = useState(applied.query.radiusKm?.toString() ?? "");
  const [problem, setProblem] = useState<"location" | "radius" | "service">();
  const scopes: Record<Scope, string> = {
    anywhere: t("shared.market.anywhere"), country: t("shared.market.country"), region: t("shared.market.region"),
    city: t("shared.market.city"), radius: t("shared.market.radius"),
  };
  function changeScope(next: Scope) {
    setProblem(undefined);
    setScope(next);
    if (next === "anywhere") setPlace({});
    else if (next === "country") setPlace({ country: place.country });
    else if (next === "region") setPlace({ country: place.country, region: place.region });
  }
  function apply() {
    const result = searchFor(scope, place, q, km);
    if ("error" in result) setProblem(result.error);
    else onApply({ scope, place, query: result.query });
  }
  const error = problem === "location" ? t("shared.market.invalidLocation") : problem === "radius" ? t("shared.market.invalidRadius") :
    problem === "service" ? t("shared.market.examples") : undefined;
  return <Sheet visible title={t("shared.market.filters")} closeLabel={t("shared.action.close")} onClose={onClose}
    dock={<Dock context={error} primary={{ label: t("shared.market.apply"), onPress: apply }}
      secondary={{ label: t("shared.market.reset"), onPress: onReset }} />}>
    <TextField label={t("shared.market.search")} helper={t("shared.market.examples")} value={q} inputMode="search"
      onChangeText={value => { setProblem(undefined); setQ(value); }} maxLength={marketLimits.q} error={problem === "service" ? error : undefined} />
    <Copy variant="label">{t("shared.market.area")}</Copy>
    <View accessibilityRole="radiogroup" accessibilityLabel={t("shared.market.area")} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {(Object.keys(scopes) as Scope[]).map(value => <ChoiceRadio key={value} pill label={scopes[value]}
        selected={scope === value} onPress={() => changeScope(value)} />)}
    </View>
    {scope !== "anywhere" && <LocationFields key={scope} level={scope === "radius" ? "city" : scope} place={place}
      onChange={value => { setProblem(undefined); setPlace(value); }} />}
    {scope === "radius" && <TextField label={t("shared.market.radiusKm")} helper={t("shared.market.radiusHint")} inputMode="numeric"
      value={km} onChangeText={value => { setProblem(undefined); setKm(value); }} error={problem === "radius" ? error : undefined} />}
    <GeoCredit />
  </Sheet>;
}
