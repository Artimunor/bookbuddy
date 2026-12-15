import { marketLimits, publicMarketQuerySchema, type PublicMarketQuery } from "@plannearby/api-contract";
import { useState } from "react";
import { Button, Glyph, SegmentedControl, Select, TextField } from "../ui";
import { LocationFields } from "./location";
import { changeArea, emptyFilters, marketQuery, type Area, type Filters, type MarketView } from "./model";

type SearchProps = {
  view: MarketView;
  market: PublicMarketQuery["market"];
  applied: Filters;
  onApply: (filters: Filters) => void;
};

export function Search({ view, market, applied, onApply }: SearchProps) {
  const { t } = view;
  const [draft, setDraft] = useState(applied);
  const [error, setError] = useState<"location" | "radius" | null>(null);
  function update(filters: Filters) {
    setDraft(filters);
    setError(null);
  }
  function apply() {
    const result = publicMarketQuerySchema.safeParse(marketQuery(market, draft));
    if (!result.success) {
      setError(result.error.issues[0]?.path[0] === "radiusKm" ? "radius" : "location");
      return;
    }
    onApply(draft);
  }
  return <form className="bb-card" role="search" aria-label={t("shared.market.filters")} autoComplete="off" noValidate
    onSubmit={event => { event.preventDefault(); apply(); }}>
    {market === "workers" && <SegmentedControl<Filters["kind"]> label={t("shared.market.workerType")} value={draft.kind}
      onValueChange={kind => update({ ...draft, kind })} options={[
        { value: "all", label: t("shared.market.allWorkers") },
        { value: "individual", label: t("shared.market.individual") },
        { value: "team", label: t("shared.market.team") },
      ]} />}
    <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2 [&_.bb-field]:min-w-0 [&_.bb-select]:min-w-0">
      <TextField type="search" label={t("shared.market.search")} hint={t("shared.market.examples")} maxLength={marketLimits.q} value={draft.q}
        onChange={event => update({ ...draft, q: event.currentTarget.value })} />
      <Select label={t("shared.market.area")} value={draft.area}
        onChange={event => update(changeArea(draft, event.currentTarget.value as Area))}>
        <option value="anywhere">{t("shared.market.anywhere")}</option>
        <option value="country">{t("shared.market.country")}</option>
        <option value="region">{t("shared.market.region")}</option>
        <option value="city">{t("shared.market.city")}</option>
        <option value="radius">{t("shared.market.radius")}</option>
      </Select>
    </div>
    {draft.area !== "anywhere" && <LocationFields area={draft.area} view={view} place={draft.place}
      onChange={place => update({ ...draft, place })} />}
    {draft.area === "radius" && <TextField inputMode="numeric" label={t("shared.market.radiusKm")} value={draft.radiusKm}
      hint={t("shared.market.radiusHint")} required onChange={event => update({ ...draft, radiusKm: event.currentTarget.value })} />}
    {error && <p role="alert" className="text-supporting text-critical-ink">
      {error === "radius" ? t("shared.market.invalidRadius") : t("shared.market.invalidLocation")}
    </p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Button type="submit" variant="secondary">{t("shared.market.apply")}</Button>
      <Button variant="text" onClick={() => { update(emptyFilters); onApply(emptyFilters); }}>{t("shared.market.reset")}</Button>
    </div>
  </form>;
}

export function SearchSummary({ view, query, place }: { view: MarketView; query: PublicMarketQuery; place: Filters["place"] }) {
  const { t, countries } = view;
  const country = query.countryCode && (countries.of(query.countryCode) ?? query.countryCode);
  const area = country ? [place.city?.label ?? place.region?.name, country].filter(Boolean).join(" · ") : t("shared.market.anywhere");
  const kind = query.kind === "team" ? t("shared.market.team") : query.kind === "individual" ? t("shared.market.individual") : null;
  return <p className="flex items-center gap-2 text-supporting text-muted" role="status">
    <Glyph name="pin" />
    <span>{query.radiusKm ? t("shared.market.within", { km: query.radiusKm, city: area }) : <bdi>{area}</bdi>}
      {kind && ` · ${kind}`}{query.q && <> · <bdi>{query.q}</bdi></>}
    </span>
  </p>;
}
