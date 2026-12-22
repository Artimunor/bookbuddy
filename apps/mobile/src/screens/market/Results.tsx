import type { MarketListing, MarketQuery, PublicMarketListing } from "@plannearby/api-contract";
import { useMemo, useState, type ReactElement } from "react";
import { FlatList, View } from "react-native";
import { useApiClient, useRemote } from "../../api";
import { useLocale, useT } from "../../i18n";
import { Button, Card } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { ContactSheet, ListingCard, RemoveDialog, type ListingAction } from "./Listing";
import { GeoCredit } from "./LocationFields";
import { marketDenial, type MarketAccess } from "./access";

type FeedRoute = MarketAccess["route"];
type Listing = MarketListing | PublicMarketListing;
type Page = { cursor: string; prior: Listing[] };
const empty: Listing[] = [];

export function Results({ query, access, controls, onGone }: {
  query: MarketQuery; access: MarketAccess; controls: ReactElement; onGone: (removed: boolean) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const { space } = useBeaconTheme();
  const client = useApiClient();
  const dates = useMemo(() => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }), [locale]);
  const [page, setPage] = useState<Page>();
  const [action, setAction] = useState<ListingAction>();
  const [excluded, setExcluded] = useState<Set<string>>();
  const [blocked, setBlocked] = useState(false);
  const identity = access.member?.identity;
  const remote = useRemote<FeedRoute["input"], FeedRoute["output"]>(access.route,
    { query: page ? { ...query, cursor: page.cursor } : query }, { isolatedFor: identity ?? "public" });
  const denied = blocked || marketDenial(remote.error) !== null;
  const data = remote.status === "ready" ? remote.data : null;
  const cursor = data?.page.cursor;
  const items = useMemo(() => {
    if (denied) return empty;
    const rows = page && data ? page.prior.concat(data.items) : page?.prior ?? data?.items ?? empty;
    return excluded ? rows.filter(item => !excluded.has(item.id)) : rows;
  }, [page, data, denied, excluded]);
  function dismiss() { setAction(undefined); }
  function hide(removed: boolean) {
    if (!action) return;
    setExcluded(previous => new Set(previous).add(action.item.id));
    dismiss();
    onGone(removed);
  }
  function refresh() {
    setBlocked(false);
    setExcluded(undefined);
    dismiss();
    if (page) setPage(undefined);
    else void remote.refresh();
  }
  const offline = remote.status === "offline";
  const error = blocked || !client || remote.status === "error";
  return <>
    <FlatList<Listing> data={items} keyExtractor={item => item.id} ListHeaderComponent={controls}
      contentContainerStyle={{ padding: space.contentInset, gap: space.grid[3] }}
      onRefresh={refresh} refreshing={!page && remote.status === "loading"}
      renderItem={({ item }) => <ListingCard item={item} date={dates.format(item.publishedAt)} onAction={identity ? setAction : undefined} />}
      ListFooterComponent={<View style={{ gap: space.grid[3] }}>
        {offline ? <Card><Copy accessibilityLiveRegion="polite">{t("mobile.auth.common.offline")}</Copy></Card> : error ? <Card>
          <Copy accessibilityLiveRegion="polite">{t("shared.market.loadError")}</Copy>
          <Button variant="neutral" label={t("shared.action.retry")} onPress={denied ? refresh : () => void remote.refresh()} />
        </Card> : !data ? <Copy accessibilityLiveRegion="polite">{t("shared.market.loading")}</Copy> :
          cursor ? <Button variant="neutral" label={t("shared.market.more")} onPress={() => setPage({ cursor, prior: items })} /> :
          !items.length && <Card><Copy accessibilityLiveRegion="polite">{query.market === "mine" ? t("shared.market.emptyMine") : t("shared.market.empty")}</Copy></Card>}
        <GeoCredit />
      </View>} />
    {identity && !denied && action?.kind === "contact" && <ContactSheet key={action.item.id} item={action.item} contextId={identity.contextId}
      onClose={dismiss} onGone={hide} onDenied={() => setBlocked(true)} />}
    {identity && !denied && action?.kind === "remove" && <RemoveDialog item={action.item} contextId={identity.contextId}
      onClose={dismiss} onGone={hide} onDenied={() => setBlocked(true)} />}
  </>;
}
