import { listSessionsRoute, type CustomerSessionCard, type RouteResponse } from "@plannearby/api-contract";
import { sessionCategoryLabelKey } from "@plannearby/domain";
import { sharedEnumLabel } from "@plannearby/i18n/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useRemote } from "../../api";
import { useFormat, useT } from "../../i18n";
import { Badge, BeaconIcon, Button, Card, Dock, EmptyState, Screen, Sheet, TextField } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { ChoiceRadio } from "../s-12/ChoiceRadio";
import { detailHref, SessionSkeleton, useSessionDisplay, useSessionMarkets, useSessionsBack } from "./common";

const noMarkets: readonly string[] = [];
type Results = RouteResponse<typeof listSessionsRoute.output>;
type Filter = { areaId: string; locality: string; category?: string };
type BrowseProps = {
  sessions: readonly CustomerSessionCard[]; categories: readonly string[]; locality: string; category?: string;
  status: "loading" | "ready" | "offline" | "unavailable" | "error"; hasMore?: boolean; pageError?: boolean;
  onCategory: (category?: string) => void; onPlace?: () => void; onCard: (id: string) => void; onBack: () => void;
  onMore?: () => void; onRetry?: () => void;
};

export default function BrowseSessionsScreen() {
  const areas = useSessionMarkets() ?? noMarkets;
  const router = useRouter();
  const t = useT();
  const onBack = useSessionsBack();
  const [place, setPlace] = useState({ areaId: "", locality: "" });
  const [category, setCategory] = useState<string>();
  const [picker, setPicker] = useState<{ areaId: string; locality: string } | null>(null);
  const areaId = areas.includes(place.areaId) ? place.areaId : areas[0] ?? "";
  const locality = place.locality;
  return <>
    <BrowseResults key={JSON.stringify([areaId, locality, category])} filter={{ areaId, locality, category }} onCategory={setCategory}
      onCard={id => router.push(detailHref(id))} onBack={onBack} onPlace={areas.length ? () => setPicker({ areaId, locality }) : undefined} />
    {picker && <Sheet visible title={t("mobile.laterCustomer.changePlace")} closeLabel={t("mobile.laterCustomer.close")} onClose={() => setPicker(null)}
      dock={<Dock primary={{ label: t("mobile.laterCustomer.searchHere"), onPress: () => {
        setPlace({ areaId: picker.areaId, locality: picker.locality.trim() });
        if (picker.areaId !== areaId) setCategory(undefined);
        setPicker(null);
      } }} />}>
      {areas.length > 1 && <View accessibilityRole="radiogroup" accessibilityLabel={t("mobile.laterCustomer.marketGroup")} style={{ gap: 8 }}>
        {areas.map((id, index) => <ChoiceRadio key={id} label={t("mobile.laterCustomer.market", { number: index + 1 })}
          selected={picker.areaId === id} onPress={() => setPicker({ ...picker, areaId: id, locality: "" })} />)}
      </View>}
      <TextField label={t("mobile.laterCustomer.locality")} value={picker.locality} helper={t("mobile.laterCustomer.localityHelp")}
        maxLength={256} onChangeText={value => setPicker({ ...picker, locality: value })} />
    </Sheet>}
  </>;
}

function BrowseResults({ filter, onPlace, onCategory, onCard, onBack }: Pick<BrowseProps, "onPlace" | "onCategory" | "onCard" | "onBack"> & { filter: Filter }) {
  const { areaId, locality, category } = filter;
  const [page, setPage] = useState<{ cursor: string; prior: Results } | null>(null);
  const remote = useRemote(listSessionsRoute, { query: { areaId, ...(locality ? { locality } : {}), ...(category ? { category } : {}), ...(page ? { cursor: page.cursor } : {}) } }, { enabled: !!areaId });
  const root = useRemote(listSessionsRoute, { query: { areaId } }, { enabled: !!areaId && !!(locality || category), loadOnMount: false });
  const data = remote.status === "ready" ? remote.data : null;
  const prior = page?.prior;
  const sessions = data && prior ? [...prior.sessions, ...data.sessions] : (data ?? prior)?.sessions ?? [];
  const status = !areaId || remote.error?.code === "NOT_FOUND" ? "unavailable" : remote.status === "offline" ? "offline" :
    prior || data ? "ready" : remote.status === "error" ? "error" : "loading";
  const categories = (data ?? prior)?.categories ?? root.data?.categories ?? [];
  return <BrowseView status={status} locality={locality} category={category} categories={categories} sessions={status === "ready" ? sessions : []}
    onPlace={onPlace} onCard={onCard} onCategory={onCategory} onBack={onBack} onRetry={() => { void remote.refresh(); }}
    hasMore={!!data?.page.cursor} pageError={!!prior && remote.status === "error" && remote.error?.code !== "NOT_FOUND"}
    onMore={() => { if (data?.page.cursor) setPage({ cursor: data.page.cursor, prior: { ...data, sessions } }); }} />;
}

export function BrowseView({ sessions, categories, locality, category, status, hasMore, pageError, onCategory, onPlace, onCard, onBack, onMore, onRetry }: BrowseProps) {
  const t = useT();
  const format = useFormat();
  const display = useSessionDisplay();
  const { color, radius, space, scheme } = useBeaconTheme();
  const first = sessions[0];
  const place = locality || first?.version.venue.locality;
  const placeLabel = place ? t("mobile.laterCustomer.near", { place }) : t("mobile.laterCustomer.allLocalities");
  const siteZone = first?.version.venue.siteZone;
  const zone = first && siteZone && sessions.every(item => item.version.venue.siteZone === siteZone) ? display.instant(first.nextSlot.startsAt, siteZone).zone : "";
  const emptyAction = category ? { label: t("mobile.laterCustomer.showAll"), onPress: () => onCategory() } :
    onPlace ? { label: t("mobile.laterCustomer.changePlace"), onPress: onPlace } : undefined;
  return <Screen title={t("mobile.laterCustomer.sessions")} subtitle={placeLabel} navigation={{ kind: "back", label: t("mobile.laterCustomer.back"), onPress: onBack }}
    trailing={onPlace ? <Button label={t("mobile.laterCustomer.changePlace")} variant="neutral" glyph="⌖" iconOnly onPress={onPlace} /> : undefined}>
    {!!categories.length && <View accessibilityRole="radiogroup" accessibilityLabel={t("mobile.laterCustomer.categories")} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      <ChoiceRadio pill label={t("mobile.laterCustomer.all")} selected={!category} onPress={() => onCategory()} />
      {categories.map(slug => <ChoiceRadio key={slug} pill label={sharedEnumLabel(t, sessionCategoryLabelKey(slug))} selected={category === slug} onPress={() => onCategory(slug)} />)}
    </View>}
    {status === "loading" ? <SessionSkeleton /> : status !== "ready" ? <EmptyState
      title={status === "offline" ? t("mobile.laterCustomer.offline") : t("mobile.laterCustomer.unavailable")}
      description={status === "offline" ? t("mobile.laterCustomer.connect") : status === "error" ? t("mobile.laterCustomer.loadError") : t("mobile.laterCustomer.unavailableBody")}
      action={status === "error" && onRetry ? { label: t("mobile.laterCustomer.retry"), onPress: onRetry } : undefined} /> :
      !sessions.length ? <EmptyState title={place ? t("mobile.laterCustomer.noneNearby", { place }) : t("mobile.laterCustomer.none")}
        description={t("mobile.laterCustomer.noneBody")} action={emptyAction} /> : <>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", columnGap: 8 }}>
          <Copy variant="sectionTitle" accessibilityRole="header">{t("mobile.laterCustomer.resultCount", { count: sessions.length })}</Copy>
          <Copy variant="supporting" style={{ color: color.muted }}>{[t("mobile.laterCustomer.nextFirst"), zone].filter(Boolean).join(" · ")}</Copy>
        </View>
        {sessions.map(({ id, category: catSlug, version, nextSlot }) => {
          const venue = version.venue;
          const start = display.instant(nextSlot.startsAt, venue.siteZone);
          const next = t("mobile.laterCustomer.next", { time: [display.date(nextSlot.startsAt, venue.siteZone), start.time, zone ? null : start.zone].filter(Boolean).join(" · ") });
          const amount = format.money(version.price.unitMinor, version.price.currency);
          const unit = version.price.basis === "per_person" ? t("mobile.laterCustomer.perPersonUnit") : t("mobile.laterCustomer.perAppointmentUnit");
          const available = !nextSlot.placesLeft ? t("mobile.laterCustomer.full") : version.format === "private" ? t("mobile.laterCustomer.available") :
            t("mobile.laterCustomer.placesLeft", { count: nextSlot.placesLeft });
          const availTone = !nextSlot.placesLeft ? "critical" : version.format !== "private" && nextSlot.placesLeft <= 2 ? "attention" : "success";
          const catColors = catSlug === "pilates"
            ? { bg: scheme === "dark" ? "#261B44" : "#EFE8FF", fg: scheme === "dark" ? "#D5BCFF" : "#5527C9" }
            : catSlug === "massage"
              ? { bg: color.successSoft, fg: color.successInk }
              : catSlug === "tours"
                ? { bg: color.attentionSoft, fg: color.attentionInk }
                : { bg: color.brandSoft, fg: color.brandInk };
          const facts = [t("mobile.laterCustomer.shortMinutes", { count: Math.round(version.durationMs / 60_000) }), t("mobile.laterCustomer.taughtIn", { language: display.language(version.language) }), venue.accessNote].filter(Boolean);
          return <Card dense key={id} accessibilityLabel={[version.title, amount, unit, venue.name, next, available, ...facts].join(", ")} onPress={() => onCard(id)}>
            <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
              <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                <View style={{ alignSelf: "flex-start", backgroundColor: catColors.bg, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 3 }}>
                  <Copy variant="caption" style={{ color: catColors.fg, fontWeight: "700" }}>{sharedEnumLabel(t, sessionCategoryLabelKey(catSlug))}</Copy>
                </View>
                <Copy variant="label">{version.title}</Copy>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <BeaconIcon name="pin" size={12} color={color.muted} />
                  <Copy variant="supporting" style={{ color: color.muted, flexShrink: 1 }}>{venue.name} · {venue.locality}</Copy>
                </View>
              </View>
              <View style={{ alignItems: "flex-end", backgroundColor: color.brandSoft, borderRadius: radius.input, paddingHorizontal: 10, paddingVertical: 6 }}>
                <Copy variant="label" style={{ fontVariant: ["tabular-nums"], color: color.brandInk, fontWeight: "800" }}>{amount}</Copy>
                <Copy variant="caption" style={{ textAlign: "right", color: color.brandInk }}>{unit}</Copy>
              </View>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.grid[2], paddingTop: space.grid[1], borderTopWidth: 1, borderTopColor: color.separator }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 1 }}>
                <BeaconIcon name="clock" size={13} color={color.brandInk} />
                <Copy variant="supporting" style={{ fontWeight: "700", color: color.ink }}>{next}</Copy>
              </View>
              <Badge label={available} tone={availTone} />
            </View>
            <Copy variant="caption" style={{ color: color.muted }}>{facts.join(" · ")}</Copy>
          </Card>;
        })}
        {hasMore && onMore && <Button label={t("mobile.laterCustomer.more")} variant="neutral" onPress={onMore} />}
        {pageError && onRetry && <Button label={t("mobile.laterCustomer.retry")} variant="neutral" onPress={onRetry} />}
      </>}
  </Screen>;
}
