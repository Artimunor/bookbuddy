import type { MarketClient } from "@plannearby/api-client";
import type { MarketQuery, PublicMarketQuery } from "@plannearby/api-contract";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { SegmentedControl } from "../ui";
import { Search } from "./filters";
import { LocationCredit } from "./location";
import { emptyFilters, marketQuery, type MarketView } from "./model";
import "./styles.css";

export function useMarketView(locale: string, t: MarketView["t"], client: MarketClient) {
  const [locations] = useState<MarketView["locations"]>(() => ({ ready: new Map(), pending: new Map() }));
  const countries = useMemo(() => new Intl.DisplayNames(locale, { type: "region", fallback: "none" }), [locale]);
  const dates = useMemo(() => new Intl.DateTimeFormat(/^en(?:-|$)/i.test(locale) ? "en-GB" : locale, { dateStyle: "medium" }), [locale]);
  return { client, t, locations, countries, dates };
}

type BoardProps = {
  view: MarketView;
  market: MarketQuery["market"];
  onMarketChange: (market: MarketQuery["market"]) => void;
  onApply?: () => void;
  notice?: ReactNode;
  mine?: (query: { market: "mine" }) => ReactNode;
  children: (query: PublicMarketQuery) => ReactNode;
};

export function MarketBoard({ view, market, onMarketChange, onApply, notice, mine, children }: BoardProps) {
  const { t } = view;
  const [filters, setFilters] = useState(emptyFilters);
  const query = useMemo(() => marketQuery(market, filters), [market, filters]);
  return <div className="market"><div className="market-layout" data-filters={query.market !== "mine" || undefined}>
    <div className="market-tabs">
      <SegmentedControl<MarketQuery["market"]> hideLabel label={t("shared.market.title")} value={market}
        onValueChange={onMarketChange} options={[
          { value: "work", label: t("shared.market.work") },
          { value: "workers", label: t("shared.market.workers") },
          ...(mine ? [{ value: "mine" as const, label: t("shared.market.mine") }] : []),
        ]} />
      <p className="text-supporting text-muted">
        {market === "work" ? t("shared.market.workHint") : market === "workers" ? t("shared.market.workersHint") : t("shared.market.mineHint")}
      </p>
    </div>
    {query.market !== "mine" && <Search key={query.market} view={view} query={query} applied={filters}
      onApply={value => { onApply?.(); setFilters(value); }} />}
    <div className="market-results">
      {notice}
      <Fragment key={JSON.stringify(query)}>
        {query.market === "mine" ? mine?.(query) : children(query)}
      </Fragment>
      <LocationCredit t={t} />
    </div>
  </div></div>;
}
