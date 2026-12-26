import { getHomeRoute, listCrewRoute, type CrewRoster } from "@plannearby/api-contract";
import { useRouter, type Href } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import { useRemote } from "../../api";
import type { RemoteStatus } from "../../api/requests";
import { useT } from "../../i18n";
import { tradeName } from "../../i18n/trade";
import { Badge, Button, Card, Dock, IdentityChip, Screen, SegmentedControl, TextField } from "../../ui/controls";
import { Copy, type Tone } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { useSession } from "../../session";
import { visitLabel } from "../f-01/Screen";
import { useCrewLabels } from "../f-09/Screen";

type Filter = "all" | "free_now" | "open_to_cover";
const avatarTints = ["personA", "personB", "personC", "personD"] as const;

export default function CrewScreen() {
  const router = useRouter(); const t = useT(); const { bootstrap } = useSession(); const [search, setSearch] = useState(""); const [applied, setApplied] = useState(""); const [filter, setFilter] = useState<Filter>("all"); const [cursors, setCursors] = useState<string[]>([]);
  // Typing waits 300 ms for a pause before asking for results; emptying the field shows the full roster at once. A new search starts at its first page.
  useEffect(() => {
    const next = search.trim();
    const apply = () => { setApplied(next); setCursors(current => current.length ? [] : current); };
    if (!next) { apply(); return; }
    const timer = setTimeout(apply, 300);
    return () => clearTimeout(timer);
  }, [search]);
  const remote = useRemote(listCrewRoute, { query: { ...(applied ? { search: applied } : {}), filter, ...(cursors.length ? { cursor: cursors[cursors.length - 1] } : {}) } });
  const home = useRemote(getHomeRoute, { query: {} }, { cache: { kind: "home" } });
  const homeData = home.status === "ready" && home.data?.audience === "foreman" ? home.data : null; const live = homeData?.liveVisits[0]; const name = bootstrap?.account.displayName ?? "";
  const identity = <IdentityChip name={name || t("mobile.foremanHome.foreman")} initials={name.split(/\s+/).map(x => x[0]).join("").slice(0, 2)} person="personB" context={[t("mobile.foremanHome.foreman"), remote.data?.businessName].filter(Boolean).join(" · ")} accessibilityLabel={t("mobile.foremanHome.profile")} onPress={() => router.push("/you" as Href)} />;
  const bell = <Button variant="neutral" iconOnly glyph="bell" badgeCount={homeData?.unreadCount} label={t("mobile.foremanHome.bell", { count: homeData?.unreadCount ?? 0 })} onPress={() => router.push("/notifications" as Href)} />;
  const dock = live ? <Dock primary={{ label: `${live.reference} · ${visitLabel(t, live.visit.status)}`, onPress: () => router.push(`/f/jobs/${live.jobId}` as Href) }} /> : undefined;
  return <CrewView data={remote.data} status={remote.status} identity={identity} bell={bell} dock={dock} search={search} filter={filter} canPrevious={cursors.length > 0} onSearch={setSearch} onFilter={value => { setCursors([]); setFilter(value); }} onClear={() => { setCursors([]); setSearch(""); setFilter("all"); }} onNext={() => { if (remote.data?.page.cursor) setCursors(current => [...current, remote.data!.page.cursor!]); }} onPrevious={() => setCursors(current => current.slice(0, -1))} onMember={id => router.push(`/f/crew/${id}` as Href)} onRetry={() => void remote.refresh()} />;
}

export function CrewView({ data, status, identity, bell, dock, search, filter, canPrevious, onSearch, onFilter, onClear, onNext, onPrevious, onMember, onRetry }: { data: CrewRoster | null; status: RemoteStatus; identity?: ReactNode; bell?: ReactNode; dock?: ReactNode; search: string; filter: Filter; canPrevious: boolean; onSearch: (value: string) => void; onFilter: (value: Filter) => void; onClear: () => void; onNext: () => void; onPrevious: () => void; onMember: (id: string) => void; onRetry: () => void }) {
  const t = useT(); const labels = useCrewLabels(data?.siteZone ?? "UTC"); const { color, radius, space } = useBeaconTheme();
  const subtitle = data ? t("mobile.crew.count", { business: data.businessName, count: data.total, zone: labels.zoneName(Date.now(), data.siteZone) }) : undefined;
  return <Screen title={t("mobile.crew.title")} subtitle={subtitle} identity={identity} bell={bell} dock={dock}>
    {(status === "loading" || status === "idle") && <Copy>{t("mobile.crew.loading")}</Copy>}{(status === "error" || status === "offline") && <><Copy>{status === "offline" ? t("mobile.crew.offline") : t("mobile.crew.error")}</Copy><Button label={t("mobile.crew.retry")} onPress={onRetry} /></>}
    <TextField label={t("mobile.crew.search")} value={search} onChangeText={onSearch} autoCapitalize="none" />
    <SegmentedControl hideLabel label={t("mobile.crew.filters")} value={filter} onChange={onFilter} options={[{ value: "all", label: t("mobile.crew.all") }, { value: "free_now", label: t("mobile.crew.freeNow") }, { value: "open_to_cover", label: t("mobile.crew.openCover") }]} />
    {data && <>{!data.members.length && <><Copy>{search || filter !== "all" ? t("mobile.crew.noMatches") : t("mobile.crew.empty")}</Copy>{(!!search || filter !== "all") && <Button variant="quiet" label={t("mobile.crew.clear")} onPress={onClear} />}</>}
      {data.members.map((member, index) => {
        const s = member.status;
        const phase = s.state === "assigned" ? s.briefing === "due" ? t("mobile.crew.briefingDue") : s.phase === "confirmed" ? t("mobile.crew.confirmed") : s.phase === "on_the_way" ? t("mobile.crew.onWay") : s.phase === "on_site" ? t("mobile.crew.onSite") : s.phase === "working" ? t("mobile.crew.working") : t("mobile.crew.departed") : "";
        const state = s.state === "assigned" ? s.reference ? t("mobile.crew.assigned", { reference: s.reference, phase }) : phase : s.state === "free" ? s.until === null ? t("mobile.crew.free") : t("mobile.crew.freeUntil", { time: labels.time(s.until) }) : s.state === "unavailable" ? s.since === null ? t("mobile.crew.unavailable") : t("mobile.crew.unavailableSince", { time: labels.time(s.since) }) : labels.eligibility(s.eligibility);
        const eligibility = labels.eligibility(member.eligibility);
        const showEligibility = eligibility !== state;
        const badgeTone: Tone = s.state === "free" ? "success" : s.state === "assigned" ? (s.briefing === "due" ? "attention" : "info") : s.state === "not_assignable" ? "attention" : "neutral";
        const languages = member.workingLanguages.map(labels.language);
        const initials = member.displayName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
        const avatarTint = avatarTints[index % avatarTints.length] ?? "personA";
        return <Card dense key={member.membershipId} onPress={() => onMember(member.membershipId)} accessibilityLabel={[member.displayName, ...member.skills.map(skill => tradeName(t, skill)), ...languages, state, eligibility].join(", ")}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.grid[3] }}>
            <View aria-hidden style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: color[avatarTint], borderWidth: 1.5, borderColor: color.brandSoft, alignItems: "center", justifyContent: "center" }}>
              <Copy variant="supporting" style={{ fontWeight: "800", color: color.ink }}>{initials}</Copy>
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <Copy variant="label">{member.displayName}</Copy>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {member.skills.map(skill => (
                  <View key={skill} style={{ backgroundColor: color.brandSoft, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 2 }}>
                    <Copy variant="caption" style={{ color: color.brandInk, fontWeight: "600" }}>{tradeName(t, skill)}</Copy>
                  </View>
                ))}
                {languages.map(lang => (
                  <View key={lang} style={{ backgroundColor: color.infoSoft, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 2 }}>
                    <Copy variant="caption" style={{ color: color.infoInk, fontWeight: "600" }}>{lang}</Copy>
                  </View>
                ))}
              </View>
            </View>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.grid[2] }}>
            <Badge label={state} tone={badgeTone} />
            {showEligibility && <Copy variant="caption" style={{ color: color.muted }}>{eligibility}</Copy>}
          </View>
        </Card>;
      })}
      {canPrevious && <Button variant="neutral" label={t("mobile.crew.back")} onPress={onPrevious} />}{data.page.hasMore && data.page.cursor && <Button variant="neutral" label={t("mobile.crew.more")} onPress={onNext} />}</>}
  </Screen>;
}
