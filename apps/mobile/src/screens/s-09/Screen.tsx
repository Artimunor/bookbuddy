import { notificationReadRoute, notificationsRoute, type NotificationProjection } from "@plannearby/api-contract";
import { noticeLabelKey } from "@plannearby/domain";
import { sharedNoticeLabel } from "@plannearby/i18n/shared";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useCommand, useRemote } from "../../api";
import { useT, useFormat } from "../../i18n";
import { tradeName } from "../../i18n/trade";
import { useSession } from "../../session";
import { Badge, BeaconIcon, Button, Card, Screen, SegmentedControl, StatusBanner } from "../../ui/controls";
import { Copy, Target, controlMetrics } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { useRefreshable } from "../c-01/refreshable";

type Row = Omit<NotificationProjection, "linkToken"> & { linkToken?: NotificationProjection["linkToken"] };
export default function NotificationsScreen() {
  const router = useRouter(); const { session } = useSession(); const contextId = session?.activeContext?.contextId;
  const [cursor, setCursor] = useState<string>(); const [stack, setStack] = useState<(string | undefined)[]>([]);
  const remote = useRefreshable(useRemote(notificationsRoute, { query: { contextId: contextId!, include: "subject", ...(cursor ? { cursor } : {}) } }, { enabled: !!contextId, cache: { kind: "notification" } }), cursor ?? "");
  const read = useCommand(notificationReadRoute);
  const items = remote.data?.items ?? [];
  return <NotificationsView items={items} status={remote.status} confirmed={remote.lastConfirmedAt} hasNext={remote.data?.page.hasMore ?? false} hasPrevious={stack.length > 0}
    busy={read.state === "sending" || read.state === "checking"}
    onBack={() => router.canGoBack() ? router.back() : router.replace("/you" as Href)}
    onOpen={(item) => { if (item.linkToken && remote.status !== "offline") router.push({ pathname: "/l/[opaque]", params: { opaque: item.linkToken, notificationId: item.id } } as Href); else router.push("/help" as Href); }}
    onMarkAll={() => { const first = items[0]; if (!contextId || !first || remote.status === "offline") return; void read.run({ body: { contextId, payload: { mode: "all", through: { id: first.id, createdAt: first.createdAt } } } }).then((result) => { if (result.ok && result.data.status !== "rejected") void remote.refresh(); }); }}
    onNext={() => { const next = remote.data?.page.cursor; if (next) { setStack([...stack, cursor]); setCursor(next); } }}
    onPrevious={() => { setCursor(stack.at(-1)); setStack(stack.slice(0, -1)); }} onRetry={() => { void remote.refresh(); }} onRefresh={remote.refresh} />;
}

export function NotificationsView({ items, status, confirmed, hasNext = false, hasPrevious = false, busy = false, onBack, onOpen, onMarkAll, onNext, onPrevious, onRetry, onRefresh }: {
  items: Row[]; status: string; confirmed: number | null; hasNext?: boolean; hasPrevious?: boolean; busy?: boolean;
  onBack: () => void; onOpen: (item: Row) => void; onMarkAll: () => void; onNext: () => void; onPrevious: () => void; onRetry: () => void; onRefresh?: () => Promise<unknown>;
}) {
  const t = useT(); const format = useFormat(); const { color, radius, space, field } = useBeaconTheme();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const unread = items.filter((item) => item.readAt === null);
  const filtered = filter === "unread" ? unread : items;
  const groups = new Map<string, { item: Row; time: string }[]>();
  for (const item of filtered) {
    const clock = format.siteTime(item.createdAt, zone);
    const date = clock.kind === "available" ? clock.site.date : "";
    const row = { item, time: clock.kind === "available" ? clock.site.time : "" };
    const group = groups.get(date);
    if (group) group.push(row);
    else groups.set(date, [row]);
  }
  const confirmedTime = confirmed == null ? null : format.twoClock(confirmed, zone, zone);
  const mark = t("mobile.notifications.markAll");
  return <Screen title={t("mobile.notifications.title")} navigation={{ kind: "back", label: t("mobile.notifications.back"), onPress: onBack }}
    trailing={<Button variant="navigation" glyph="doubleCheck" iconOnly label={mark} disabled={!unread.length || status === "offline" || busy} onPress={onMarkAll} />}
    loading={(status === "loading" || status === "idle") && !items.length} onRefresh={onRefresh}>
    {status === "offline" && <StatusBanner state="offline" label={t("mobile.notifications.offline")} detail={confirmedTime?.kind === "available" ? `${confirmedTime.site.date} · ${confirmedTime.site.time} ${t("shared.time.viewerZone")}` : undefined} />}
    <SegmentedControl label={t("mobile.notifications.title")} hideLabel value={filter} onChange={setFilter} options={[
      { value: "all", label: t("mobile.notifications.all") },
      { value: "unread", label: status === "ready" && unread.length ? t("mobile.notifications.unreadCount", { count: unread.length }) : t("mobile.notifications.unread") },
    ]} />
    {status === "error" && <Button variant="neutral" label={t("mobile.notifications.retry")} onPress={onRetry} />}
    {status !== "loading" && status !== "idle" && !filtered.length && <Copy>{t("mobile.notifications.empty")}</Copy>}
    {filtered.length > 0 && <Copy variant="supporting" style={{ color: color.muted }}>{t("mobile.notifications.viewerTimes")}</Copy>}
    {[...groups].map(([date, rows]) => <View key={date} style={{ gap: space.grid[2] }}>
      <Copy variant="sectionTitle">{date}</Copy>
      <Card dense>
        {rows.map(({ item, time }, index) => {
          const isOffer = item.kind === "cover_offer" || item.kind === "assignment_offer";
          // The server writes chat notices as "chat_message".
          const isMessage = item.kind === "chat_message";
          const isUnread = item.readAt === null;
          const title = sharedNoticeLabel(t, noticeLabelKey(item.kind));
          const subject = item.subject ? [tradeName(t, item.subject.title), item.subject.reference].filter(Boolean).join(" · ") : "";
          const state = isUnread ? t("mobile.notifications.new") : "";
          const iconName = isOffer ? "calendar" : isMessage ? "chat" : "bell";
          return <Target key={item.id} accessibilityRole="button" accessibilityLabel={[title, subject, time, state].filter(Boolean).join(" · ")}
            onPress={() => onOpen(item)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center",
              gap: space.grid[3], minHeight: controlMetrics(field).rowMinHeight,
              paddingVertical: space.grid[2],
              backgroundColor: pressed ? color.subtle : "transparent",
              borderColor: color.separator, borderBottomWidth: index === rows.length - 1 ? 0 : 1 })}>
            <View aria-hidden style={{ backgroundColor: isUnread ? color.brandSoft : color.subtle, borderRadius: radius.smallTile, width: 36, height: 36, alignItems: "center", justifyContent: "center" }}>
              <BeaconIcon name={iconName} color={isUnread ? color.brandInk : color.ink} size={18} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Copy variant="label">{title}</Copy>
              {!!subject && <Copy variant="supporting">{subject}</Copy>}
              <Copy variant="supporting" style={{ color: color.muted, fontVariant: ["tabular-nums"] }}>{time}</Copy>
            </View>
            {state && <Badge label={state} tone="info" />}
          </Target>;
        })}
      </Card>
    </View>)}
    {hasPrevious && <Button variant="neutral" label={t("mobile.notifications.previous")} onPress={onPrevious} />}{hasNext && <Button variant="neutral" label={t("mobile.notifications.next")} onPress={onNext} />}
    <Copy variant="supporting" style={{ color: color.muted, textAlign: "center" }}>{t("mobile.notifications.nothingChanges")}</Copy>
  </Screen>;
}
