import { marketLimits, publicMarketQuerySchema, type PublicMarketQuery } from "@plannearby/api-contract";
import { useId, useRef, useState } from "react";
import { Button, Glyph, Picker, SegmentedControl, TextField } from "../ui";
import { LocationFields } from "./location";
import { changeArea, emptyFilters, marketQuery, type Area, type Filters, type MarketView } from "./model";

type SearchProps = {
  view: MarketView;
  /** What the results show now. */
  query: PublicMarketQuery;
  applied: Filters;
  onApply: (filters: Filters) => void;
};

export function Search({ view, query, applied, onApply }: SearchProps) {
  const { t } = view;
  const { market } = query;
  const panelId = useId();
  const toggle = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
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
      setOpen(true);
      return;
    }
    show(draft);
  }
  function show(filters: Filters) {
    onApply(filters);
    setOpen(false);
    // On a phone the pressed button disappears with the panel, so focus moves to what opens it again.
    if (!(document.activeElement instanceof HTMLInputElement)) toggle.current?.querySelector("button")?.focus();
  }
  return <form className="market-search" role="search" aria-label={t("shared.market.filters")} autoComplete="off" noValidate
    data-open={open || undefined} data-dirty={draft !== applied || undefined} onSubmit={event => { event.preventDefault(); apply(); }}>
    <TextField type="search" label={t("shared.market.search")} placeholder={t("shared.market.examples")} maxLength={marketLimits.q} value={draft.q}
      onChange={event => update({ ...draft, q: event.currentTarget.value })} />
    <div className="market-bar">
      <span ref={toggle} className="contents"><Button variant="secondary" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        {t("shared.market.filters")}<Glyph name="chevron" />
      </Button></span>
      <SearchSummary view={view} query={query} place={applied.place} />
    </div>
    <div id={panelId} className="market-filters">
      {market === "workers" && <SegmentedControl<Filters["kind"]> label={t("shared.market.workerType")} value={draft.kind}
        onValueChange={kind => update({ ...draft, kind })} options={[
          { value: "all", label: t("shared.market.allWorkers") },
          { value: "individual", label: t("shared.market.individual") },
          { value: "team", label: t("shared.market.team") },
        ]} />}
      <Picker<Area> label={t("shared.market.area")} value={draft.area} onSelect={area => update(changeArea(draft, area))}
        options={[
          { value: "anywhere", name: t("shared.market.anywhere") },
          { value: "country", name: t("shared.market.country") },
          { value: "region", name: t("shared.market.region") },
          { value: "city", name: t("shared.market.city") },
          { value: "radius", name: t("shared.market.radius") },
        ]} />
      {draft.area !== "anywhere" && <LocationFields area={draft.area} view={view} place={draft.place}
        onChange={place => update({ ...draft, place })} />}
      {draft.area === "radius" && <TextField inputMode="numeric" label={t("shared.market.radiusKm")} value={draft.radiusKm}
        hint={t("shared.market.radiusHint")} required onChange={event => update({ ...draft, radiusKm: event.currentTarget.value })} />}
      {error && <p role="alert" className="text-supporting text-critical-ink">
        {error === "radius" ? t("shared.market.invalidRadius") : t("shared.market.invalidLocation")}
      </p>}
    </div>
    <div className="market-apply">
      <Button type="submit" variant="secondary">{t("shared.market.apply")}</Button>
      {(draft !== emptyFilters || applied !== emptyFilters) && <Button variant="text" onClick={() => { update(emptyFilters); show(emptyFilters); }}>{t("shared.market.reset")}</Button>}
    </div>
  </form>;
}

function SearchSummary({ view, query, place }: { view: MarketView; query: PublicMarketQuery; place: Filters["place"] }) {
  const { t, countries } = view;
  const country = query.countryCode && (countries.of(query.countryCode) ?? query.countryCode);
  const area = country ? [place.city?.label ?? place.region?.name, country].filter(Boolean).join(" · ") : t("shared.market.anywhere");
  const kind = query.kind === "team" ? t("shared.market.team") : query.kind === "individual" ? t("shared.market.individual") : null;
  return <p className="market-ad-where" role="status">
    <Glyph name="pin" />
    <span>{query.radiusKm ? t("shared.market.within", { km: query.radiusKm, city: area }) : <bdi>{area}</bdi>}
      {kind && ` · ${kind}`}{query.q && <> · <bdi>{query.q}</bdi></>}
    </span>
  </p>;
}
