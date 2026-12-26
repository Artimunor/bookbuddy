import { createMarketClient } from "@plannearby/api-client";
import type { MarketQuery } from "@plannearby/api-contract";
import { useMemo, useState } from "react";
import { MarketBoard, useMarketView } from "../../market/board";
import { Button, StatusBanner } from "../../ui";
import { Frame, usePortal } from "../now/common";
import { PublishDialog } from "./commands";
import { MemberFeed } from "./feed";
import type { MarketNotice, MemberView } from "./model";

export function Market() {
  const { t, api, activeContext, locale, reload } = usePortal();
  const client = useMemo(() => createMarketClient(api), [api]);
  const view = useMarketView(locale, t, client);
  return <Frame current="market" title={t("shared.market.title")}>
    {activeContext ? <Board view={{ ...view, context: activeContext }} /> : <StatusBanner title={t("shared.market.loadError")} tone="critical" announce="assertive" action={
        <Button onClick={reload}>{t("shared.action.retry")}</Button>
      } />}
  </Frame>;
}

function Board({ view }: { view: MemberView }) {
  const { t } = view;
  const [market, setMarket] = useState<MarketQuery["market"]>("work");
  const [posting, setPosting] = useState(false);
  const [notice, setNotice] = useState<MarketNotice>();
  const [revision, setRevision] = useState(0);
  function published() {
    setPosting(false);
    setNotice("published");
    setMarket("mine");
    setRevision(n => n + 1);
  }
  function feed(query: MarketQuery) {
    return <MemberFeed key={revision} view={view} query={query} onNotice={setNotice} />;
  }
  return <>
    <div><Button onClick={() => setPosting(true)}>{t("shared.market.post")}</Button></div>
    <MarketBoard view={view} market={market} mine={feed}
      onMarketChange={tab => { setNotice(undefined); setMarket(tab); }} onApply={() => setNotice(undefined)}
      notice={notice && <StatusBanner announce="polite" tone={notice === "unavailable" ? "attention" : "success"}
        title={notice === "published" ? t("shared.market.published") : notice === "removed" ? t("shared.market.removed") : t("shared.market.unavailable")} />}>
      {feed}
    </MarketBoard>
    {posting && <PublishDialog view={view} initialKind={market === "workers" ? "individual" : "work"}
      onClose={() => setPosting(false)} onPublished={published} />}
  </>;
}
