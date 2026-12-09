import { type LocaleTag } from "@plannearby/i18n/locales";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect } from "react";
import { View } from "react-native";
import { useLocale, useT } from "../../i18n";
import { BeaconIcon, Card, Dock, Screen, SegmentedControl, StatusBanner } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { LiveCapsule } from "../../ui/live/LiveCapsule";
import { useBeaconTheme } from "../../ui/theme";
import { authFlow } from "../s-02/flow";

export default function WelcomeScreen() {
  const router = useRouter();
  const { opaque, linkKind } = useLocalSearchParams<{ opaque?: string; linkKind?: string }>();
  useEffect(() => { if (opaque) authFlow.keepLink(opaque); }, [opaque]);
  return <WelcomeView link={opaque || authFlow.hasLink ? linkKind === "update" ? "update" : "invite" : undefined}
    onStart={() => { if (opaque) authFlow.keepLink(opaque); router.push("/sign-in"); }} />;
}

export function WelcomeView({ link, onStart }: { link?: "invite" | "update"; onStart: () => void }) {
  const { locale, deviceLanguageSupported, explicitChoice, chooseLocale, ready } = useLocale();
  const t = useT();
  const { color, scheme, space, radius, shadow, lighting } = useBeaconTheme();
  const arrival = "09:10–09:20";
  const provenance = t("mobile.auth.welcome.sharedBy", { name: "Mateo", time: "08:52" });
  const stage = t("mobile.auth.welcome.onWay");
  const label = t("mobile.auth.welcome.capsule", { source: provenance, time: arrival });
  const options = [
    { value: "en", label: t("mobile.auth.welcome.english") },
    { value: "pt-PT", label: t("mobile.auth.welcome.portuguese") },
  ] satisfies { value: LocaleTag; label: string }[];

  return (
    <Screen title={t("shared.app.name")} trailing={
      <View aria-hidden style={[{ backgroundColor: color.night, borderRadius: radius.pill, width: 42, height: 42, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(216, 250, 58, 0.34)" }, lighting.capsule, shadow.pill]}>
        <BeaconIcon name="radio" size={22} color={color.live} />
      </View>
    } dock={<Dock context={t("mobile.auth.welcome.next")}
      primary={{ label: t("mobile.auth.welcome.start"), disabled: !ready, onPress: onStart }} />}>
      <View style={{ gap: space.grid[2] }}>
        <View style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: color.brandSoft, borderWidth: 1, borderColor: scheme === "dark" ? "rgba(94, 228, 182, 0.32)" : "rgba(15, 94, 69, 0.22)", borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 5 }}>
          <BeaconIcon name="pin" size={13} color={color.brandInk} />
          <Copy variant="caption" style={{ color: color.brandInk, fontWeight: "700" }}>{t("mobile.liveMap.title")}</Copy>
        </View>
        <Copy variant="pageTitle" accessibilityRole="header">{t("mobile.auth.welcome.title")}</Copy>
        <Copy style={{ color: color.muted }}>{t("mobile.auth.welcome.intro")}</Copy>
      </View>
      <LiveCapsule state="onTheWay" pulse={false} source={t("mobile.auth.welcome.repair")}
        reference={t("mobile.auth.welcome.example")} stateLabel={stage} time={arrival}
        zoneLine={t("mobile.auth.welcome.arrival")} provenance={provenance} accessibilityLabel={label}
        line={{ kind: "visit", current: 1, accessibilityLabel: stage, steps: [t("mobile.auth.welcome.confirmed"), stage,
          t("mobile.auth.welcome.onSite"), t("mobile.auth.welcome.working"), t("mobile.auth.welcome.finished")] }} />
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space.grid[3], backgroundColor: color.successSoft, borderWidth: 1, borderColor: scheme === "dark" ? "rgba(104, 232, 165, 0.26)" : "rgba(14, 81, 50, 0.16)", borderRadius: radius.input, padding: space.grid[3] }}>
        <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: color.surface, alignItems: "center", justifyContent: "center", marginTop: 2 }}>
          <BeaconIcon name="shield" size={16} color={color.successInk} />
        </View>
        <View style={{ flex: 1, gap: space.grid[1] }}>
          <Copy variant="supporting" style={{ color: color.successInk, fontWeight: "600" }}>{t("mobile.auth.welcome.lockScreen")}</Copy>
          <Copy variant="caption" style={{ color: color.successInk }}>{t("mobile.auth.welcome.notification")}</Copy>
        </View>
      </View>
      <Card dense>
        <SegmentedControl label={t("mobile.auth.welcome.appLanguage")} options={options} value={locale}
          onChange={(next) => { void chooseLocale(next); }} />
        <Copy variant="supporting" style={{ color: color.muted }}>
          {deviceLanguageSupported || explicitChoice !== null ? t("mobile.auth.welcome.supported") : t("mobile.auth.welcome.unsupported")}
        </Copy>
      </Card>
      {link && <View style={{ borderRadius: radius.input }}>
        <StatusBanner state="last-confirmed" label={link === "invite" ? t("mobile.auth.welcome.invite") : t("mobile.auth.welcome.update")} />
      </View>}
    </Screen>
  );
}
