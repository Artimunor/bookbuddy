import { Redirect, useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useApiAccess } from "../../api/provider";
import { useLocale, useT } from "../../i18n";
import { roleRoots } from "../../navigation/access";
import { useRepository, useVisibilityGeneration } from "../../repository/hooks";
import { useSession } from "../../session";
import { Button, Card, ListRow, Screen, SegmentedControl } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { anywhere, FilterSheet, filterSummary } from "./Filters";
import { PublishSheet } from "./PublishSheet";
import { Results } from "./Results";
import { marketAccess, type MarketAccess } from "./access";
import { queryFor, type Market, type WorkerType } from "./query";
import { recallView, rememberView } from "./view-memory";

export default function MarketScreen() {
  const t = useT();
  const focused = useIsFocused();
  const { session, status } = useSession();
  const repo = useRepository();
  const visibility = useVisibilityGeneration(repo);
  if (!focused) return null;
  if (status === "loading" || status === "unlocking") return <Screen title={t("shared.market.title")}><Copy>{t("shared.market.loading")}</Copy></Screen>;
  const access = marketAccess(session, repo, visibility);
  if (typeof access === "string") return <Redirect href={access} />;
  return <MarketView key={access.key} access={access} />;
}

function MarketView({ access }: { access: MarketAccess }) {
  const { member } = access;
  const router = useRouter();
  function onBack() {
    if (router.canGoBack()) router.back();
    else router.replace(member ? roleRoots[member.role] : "/welcome");
  }
  const t = useT();
  const { locale } = useLocale();
  const { color, space } = useBeaconTheme();
  const { connection } = useApiAccess();
  const [saved] = useState(() => recallView(access.viewScope, { market: "work", workerType: "all", filters: anywhere }, !!member));
  const [market, setMarket] = useState<Market>(saved.market);
  const [workerType, setWorkerType] = useState<WorkerType>(saved.workerType);
  const [filters, setFilters] = useState(saved.filters);
  useEffect(() => { rememberView(access.viewScope, { market, workerType, filters }); }, [access.viewScope, market, workerType, filters]);
  const [filtering, setFiltering] = useState(false);
  const [composer, setComposer] = useState<"open" | "pending">();
  const [notice, setNotice] = useState<string>();
  const [revision, setRevision] = useState(0);
  const query = queryFor(market, workerType, filters.query);
  function showMine(pending: boolean) {
    setComposer(pending ? "pending" : undefined);
    setNotice(pending ? t("shared.market.publishError") : t("shared.market.published"));
    setMarket("mine");
    setRevision(value => value + 1);
  }
  const controls = <View style={{ gap: space.grid[3] }}>
    <SegmentedControl<Market> hideLabel label={t("shared.market.title")} value={market}
      onChange={value => { setNotice(undefined); setMarket(value); }} options={[
        { value: "work", label: t("shared.market.work") }, { value: "workers", label: t("shared.market.workers") },
        ...(member ? [{ value: "mine" as const, label: t("shared.market.mine") }] : []),
      ]} />
    <Copy variant="supporting" style={{ color: color.muted }}>{market === "work" ? t("shared.market.workHint") :
      market === "workers" ? t("shared.market.workersHint") : t("shared.market.mineHint")}</Copy>
    {market === "workers" && <SegmentedControl<WorkerType> label={t("shared.market.workerType")} value={workerType}
      onChange={value => { setNotice(undefined); setWorkerType(value); }} options={[
        { value: "all", label: t("shared.market.allWorkers") }, { value: "individual", label: t("shared.market.individual") },
        { value: "team", label: t("shared.market.team") },
      ]} />}
    {market !== "mine" && <Card dense>
      <ListRow label={t("shared.market.filters")} description={filterSummary(t, filters, locale)} glyph="pin" onPress={() => setFiltering(true)} />
      {filters.scope === "radius" && <Copy variant="supporting" style={{ color: color.muted }}>{t("shared.market.radiusHint")}</Copy>}
    </Card>}
    {member ? <Button label={composer === "pending" ? t("mobile.case.checkAgain") : t("shared.market.post")}
      glyph="plus" onPress={() => setComposer("open")} /> :
      <Card dense><ListRow label={t("mobile.auth.email.title")} description={t("shared.market.guestHint")}
        onPress={() => router.push("/sign-in")} /></Card>}
  </View>;
  return <Screen title={t("shared.market.title")} scroll={false} navigation={{ kind: "back", label: t("shared.action.back"), onPress: onBack }}>
    {!!notice && <View style={{ paddingHorizontal: space.contentInset, alignItems: "center", flexDirection: "row", gap: space.grid[2] }}>
      <Copy accessibilityLiveRegion="polite" variant="label" style={{ flex: 1 }}>{notice}</Copy>
      <Button iconOnly glyph="close" variant="quiet" label={t("shared.action.close")} onPress={() => setNotice(undefined)} />
    </View>}
    <Results key={JSON.stringify([query, connection.generation, connection.offline, revision])} query={query} access={access} controls={controls}
      onGone={removed => setNotice(removed ? t("shared.market.removed") : t("shared.market.unavailable"))} />
    {filtering && <FilterSheet applied={filters} onClose={() => setFiltering(false)}
      onApply={value => { setNotice(undefined); setFilters(value); setFiltering(false); }}
      onReset={() => { setNotice(undefined); setFilters(anywhere); setWorkerType("all"); setFiltering(false); }} />}
    {member && composer && <PublishSheet visible={composer === "open"} contextId={member.identity.contextId} teamName={member.teamName} offline={connection.offline}
      onClose={pending => { if (pending) showMine(true); else setComposer(undefined); }} onPublished={() => showMine(false)} />}
  </Screen>;
}
