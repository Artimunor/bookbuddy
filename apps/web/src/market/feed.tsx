import type { ApiResult, RequestOptions } from "@plannearby/api-client";
import type { MarketQuery, PublicMarketList, PublicMarketListing } from "@plannearby/api-contract";
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { Badge, Button, Card, Glyph, StatusBanner } from "../ui";
import type { MarketView } from "./model";

type ListingProps = {
  view: Pick<MarketView, "t" | "dates" | "countries">;
  listing: PublicMarketListing;
  name?: string;
  hidden?: boolean;
  children?: (titleId: string) => ReactNode;
};

export function ListingCard({ view, listing, name, hidden, children }: ListingProps) {
  const { t, countries, dates } = view;
  const { kind, location, distanceMeters, description } = listing;
  const titleId = useId();
  const label = kind === "work" ? t("shared.market.work") : kind === "team" ? t("shared.market.team") : t("shared.market.individual");
  const address = [location.cityName, location.regionName, countries.of(location.countryCode) ?? location.countryCode].filter(Boolean).join(" · ");
  const descriptionText = <p className="whitespace-pre-line" dir="auto">{description}</p>;
  return <article className="bb-card" aria-labelledby={titleId}>
    <div className="flex flex-wrap items-center gap-2">
      <Badge label={label} glyph={kind === "work" ? "decision" : "crew"} tone={kind === "work" ? "info" : "neutral"} />
      {hidden && <Badge label={t("shared.market.hidden")} tone="attention" />}
      <time className="ms-auto text-caption text-muted" dateTime={new Date(listing.publishedAt).toISOString()}>
        {dates.format(listing.publishedAt)}
      </time>
    </div>
    <div>
      <h2 className="text-section-title" id={titleId} dir="auto">{listing.service}</h2>
      {name && <p className="mt-1 text-label" dir="auto">{name}</p>}
      <p className="mt-1 flex items-center gap-2 text-supporting text-muted"><Glyph name="pin" /><bdi>{address}</bdi></p>
      {distanceMeters !== null && <p className="mt-1 text-supporting text-muted">
        {t("shared.market.distance", { km: Math.round(distanceMeters) / 1000 })}
      </p>}
    </div>
    {description.length > 240 || /^(?:[^\n]*\n){3}/.test(description) ? <details className="group">
      <summary className="cursor-pointer text-supporting">
        <span className="underline underline-offset-4">{t("shared.market.description")}</span>
        <span dir="auto" className="mt-1 line-clamp-2 text-body group-open:hidden">{description}</span>
      </summary>
      {descriptionText}
    </details> : descriptionText}
    {children && <div className="bb-card-footer">{children(titleId)}</div>}
  </article>;
}

type Page<Item> = { items: Item[]; page: PublicMarketList["page"] };
type FeedProps<Query extends MarketQuery, Item extends PublicMarketListing> = {
  view: MarketView;
  query: Query;
  load: (query: Query, options: RequestOptions) => Promise<ApiResult<Page<Item>>>;
  onUnauthenticated?: () => void;
  children?: (listing: Item, drop: (id: string) => void) => ReactNode;
};

export function Feed<Query extends MarketQuery, Item extends PublicMarketListing>({
  view, query, load, onUnauthenticated, children,
}: FeedProps<Query, Item>) {
  const { t } = view;
  const [page, setPage] = useState<Page<Item>>();
  const [request, setRequest] = useState<Query | null>(query);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    void load(request, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      if (!result.ok) {
        if (onUnauthenticated && result.error.code === "UNAUTHENTICATED" && !result.error.current) onUnauthenticated();
        else setFailed(true);
        return;
      }
      const next = result.data;
      setPage(current => current && request.cursor ? { ...next, items: [...current.items, ...next.items] } : next);
      setRequest(null);
    });
    return () => controller.abort();
  }, [load, request, onUnauthenticated]);

  const drop = useCallback((id: string) => {
    setPage(current => current && { ...current, items: current.items.filter(item => item.id !== id) });
  }, []);
  const cursor = page?.page.cursor;
  return <>
    {page && (page.items.length ? <ul className="space-y-4">
      {page.items.map(listing => <li key={listing.id}>
        {children ? children(listing, drop) : <ListingCard view={view} listing={listing} />}
      </li>)}
    </ul> : !cursor && <Card><p role="status">{query.market === "mine" ? t("shared.market.emptyMine") : t("shared.market.empty")}</p></Card>)}
    {failed && request ? <StatusBanner title={t("shared.market.loadError")} announce="assertive" tone="critical" action={
      <Button variant="secondary" onClick={() => { setFailed(false); setRequest({ ...request }); }}>{t("shared.action.retry")}</Button>
    } /> : cursor ? <Button variant="secondary" pending={!!request} onClick={() => setRequest({ ...query, cursor })}>
      {t("shared.market.more")}
    </Button> : request && <p role="status">{t("shared.market.loading")}</p>}
  </>;
}
