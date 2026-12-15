import { createApiClient, createMarketClient } from "@plannearby/api-client";
import type { MarketQuery } from "@plannearby/api-contract";
import { createWebTranslator } from "@plannearby/i18n/web";
import { useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router";
import { MarketBoard, useMarketView } from "../../market/board";
import { Feed } from "../../market/feed";
import type { WebLocale } from "../locale";

export function PublicMarket() {
  const { tag } = useOutletContext<WebLocale>();
  const { t } = createWebTranslator(tag);
  const client = useMemo(() => createMarketClient(createApiClient({
    baseUrl: "/api/v1", getSession: () => null, getLocale: () => tag,
  })), [tag]);
  const view = useMarketView(tag, t, client);
  const [market, setMarket] = useState<MarketQuery["market"]>("work");
  return <div className="pn-container pn-container--narrow pn-section--tight space-y-5 wrap-anywhere">
    <header className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="pn-h2">{t("shared.market.title")}</h1>
        <Link to="/portal/sign-in?next=%2Fportal%2Fmarket" className="pn-btn pn-btn--secondary">{t("web.public.nav.signIn")}</Link>
      </div>
      <p className="pn-lead">{t("shared.market.guestHint")}</p>
    </header>
    <MarketBoard view={view} market={market} onMarketChange={setMarket}>
      {query => <Feed view={view} query={query} load={client.listPublicMarketListings} />}
    </MarketBoard>
  </div>;
}
