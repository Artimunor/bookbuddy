import { createMarketClient } from "@plannearby/api-client";
import type { MarketQuery } from "@plannearby/api-contract";
import { useMemo, useState } from "react";
import { MarketBoard, useMarketView } from "../../market/board";
import { Button, ErrorState, StatusBanner } from "../../ui";
import { Frame, usePortal } from "../now/common";
import { PublishDialog } from "./commands";
import { MemberFeed } from "./feed";
import type { MarketNotice, MemberView } from "./model";

export function Market() {
  const { t, api, activeContext, locale, reload } = usePortal();
  const client = useMemo(() => createMarketClient(api), [api]);
  const view = useMarketView(locale, t, client);
  const [posting, setPosting] = useState(false);
  return <Frame current="market" title={t("shared.market.title")} header={<header className="market-header">
    <h1 className="text-page-title">{t("shared.market.title")}</h1>
    {activeContext && <Button onClick={() => setPosting(true)}>{t("shared.market.post")}</Button>}
  </header>}>
    {activeContext ? <Board view={{ ...view, context: activeContext }} posting={posting} onPostingEnd={() => setPosting(false)} />
      : <ErrorState title={t("shared.market.loadError")} retryLabel={t("shared.action.retry")} onRetry={reload} />}
  </Frame>;
}

function Board({ view, posting, onPostingEnd }: { view: MemberView; posting: boolean; onPostingEnd: () => void }) {
  const { t } = view;
  const [market, setMarket] = useState<MarketQuery["market"]>("work");
  const [notice, setNotice] = useState<MarketNotice>();
  const [revision, setRevision] = useState(0);
  function published() {
    onPostingEnd();
    setNotice("published");
    setMarket("mine");
    setRevision(n => n + 1);
  }
  function feed(query: MarketQuery) {
    return <MemberFeed key={revision} view={view} query={query} onNotice={setNotice} />;
  }
  return <>
    <MarketBoard view={view} market={market} mine={feed}
      onMarketChange={tab => { setNotice(undefined); setMarket(tab); }} onApply={() => setNotice(undefined)}
      notice={notice && <StatusBanner announce="polite" tone={notice === "unavailable" ? "attention" : "success"}
        title={notice === "published" ? t("shared.market.published") : notice === "removed" ? t("shared.market.removed") : t("shared.market.unavailable")} />}>
      {feed}
    </MarketBoard>
    {posting && <PublishDialog view={view} initialKind={market === "workers" ? "individual" : "work"}
      onClose={onPostingEnd} onPublished={published} />}
  </>;
}
