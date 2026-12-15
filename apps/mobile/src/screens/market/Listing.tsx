import { removeMarketListingRoute, revealMarketContactRoute, type MarketContact, type MarketListing, type PublicMarketListing } from "@plannearby/api-contract";
import { uuid } from "expo";
import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, View } from "react-native";
import { useCommand } from "../../api";
import { useApiAccess } from "../../api/provider";
import { useLocale, useT } from "../../i18n";
import { useRepository } from "../../repository/hooks";
import { Badge, Button, Card, Dialog, Sheet } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { contactFailure, marketDenial, type ContactFailure } from "./access";
import { countryLabel } from "./countries";

export type ListingAction = { kind: "contact" | "remove"; item: MarketListing };

export function ListingCard({ item, date, onAction }: {
  item: PublicMarketListing | MarketListing; date: string; onAction?: (action: ListingAction) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const { color } = useBeaconTheme();
  const kind = item.kind === "work" ? t("shared.market.work") : item.kind === "team" ? t("shared.market.team") : t("shared.market.individual");
  const { cityName, regionName, countryCode } = item.location;
  const memberItem = onAction && "visible" in item ? item : null;
  return <Card dense>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
      <Badge label={kind} tone={item.kind === "work" ? "attention" : "info"} />
      <Copy variant="caption" style={{ color: color.muted }}>{date}</Copy>
    </View>
    <Copy variant="sectionTitle" accessibilityRole="header">{item.service}</Copy>
    {memberItem && <Copy variant="label">{memberItem.displayName}</Copy>}
    <Copy variant="supporting" style={{ color: color.muted }}>{[cityName, regionName, countryLabel(locale, countryCode)].filter(Boolean).join(", ")}</Copy>
    {item.distanceMeters !== null && <Copy variant="supporting" style={{ color: color.brandInk }}>
      {t("shared.market.distance", { km: Math.round(item.distanceMeters / 100) / 10 })}
    </Copy>}
    <Copy selectable>{item.description}</Copy>
    {memberItem && onAction && <>
      {memberItem.visible ? <Button label={t("shared.market.contact")} variant="neutral" onPress={() => onAction({ kind: "contact", item: memberItem })}
        accessibilityLabel={[t("shared.market.contact"), memberItem.displayName, memberItem.service].join(", ")} /> :
        <Copy variant="label" style={{ color: color.attentionInk }}>{t("shared.market.hidden")}</Copy>}
      {memberItem.canRemove && <Button label={t("shared.market.remove")} variant="quiet" onPress={() => onAction({ kind: "remove", item: memberItem })}
        accessibilityLabel={[t("shared.market.remove"), memberItem.service, memberItem.displayName].join(", ")} />}
    </>}
  </Card>;
}

type ActionProps = { item: MarketListing; onClose: () => void; onGone: (removed: boolean) => void; onDenied: () => void };

export function ContactSheet({ item, contextId, onClose, onGone, onDenied }: ActionProps & { contextId: string }) {
  const t = useT();
  const [manual, setManual] = useState(false);
  const { client, requests, isOffline } = useApiAccess();
  const repo = useRepository();
  const [contact, setContact] = useState<MarketContact | ContactFailure | "loading">("loading");
  // Unlike an edit, a reveal must leave no durable retry intent after the sheet closes.
  const operation = useRef<string | null>(null);
  const busy = useRef(false);
  const reveal = useCallback(async () => {
    if (busy.current) return;
    const operationId = operation.current ??= uuid.v4();
    if (!client || !requests.allows("context", repo) || isOffline()) { setContact("retry"); return; }
    busy.current = true;
    setContact("loading");
    try {
      const result = await client.request(revealMarketContactRoute, {
        params: { id: item.id }, body: { operationId, payload: { expectedContextId: contextId } },
      });
      if (requests.allows("context", repo) && !isOffline()) setContact(result.ok ? result.data : contactFailure(result.error));
    } finally { busy.current = false; }
  }, [client, requests, isOffline, repo, item.id, contextId]);
  useEffect(() => { if (!operation.current) void reveal(); }, [reveal]);
  useEffect(() => { if (contact === "denied") onDenied(); }, [contact, onDenied]);
  const email = typeof contact === "object" ? contact.replyEmail : null;
  function close() {
    if (contact === "missing") onGone(false);
    else onClose();
  }
  return <Sheet visible title={item.displayName} subtitle={item.service} closeLabel={t("shared.action.close")} onClose={close}>
    {email ? <>
      <Copy variant="label">{t("shared.market.replyEmail")}</Copy>
      <Copy selectable style={{ writingDirection: "ltr" }}>{email}</Copy>
      <Button label={t("shared.market.sendEmail")} onPress={() => {
        const address = encodeURIComponent(email).replace("%40", "@");
        void Linking.openURL(`mailto:${address}`).catch(() => setManual(true));
      }} />
      <Copy accessibilityLiveRegion="polite" variant={manual ? "label" : "supporting"}>{t("shared.market.emailFallback")}</Copy>
    </> : contact === "limited" ? <Copy accessibilityLiveRegion="polite">{t("shared.market.contactLimited")}</Copy> : contact === "missing" ? <>
      <Copy accessibilityLiveRegion="polite">{t("shared.market.unavailable")}</Copy>
      <Button label={t("shared.action.close")} onPress={close} />
    </> : contact === "retry" ? <>
      <Copy accessibilityLiveRegion="polite">{t("shared.market.contactError")}</Copy>
      <Button label={t("shared.action.retry")} onPress={() => void reveal()} />
    </> : <Copy accessibilityLiveRegion="polite">{t("shared.market.loading")}</Copy>}
  </Sheet>;
}

export function RemoveDialog({ item, contextId, onClose, onGone, onDenied }: ActionProps & { contextId: string }) {
  const t = useT();
  const remove = useCommand(removeMarketListingRoute, { resourceId: item.id });
  const busy = remove.state === "sending";
  const checking = remove.state === "checking";
  async function confirm() {
    const result = await remove.run({ params: { id: item.id }, body: { payload: { expectedContextId: contextId } } });
    if (result.ok) onGone(true);
    else {
      const denial = marketDenial(result.error);
      if (denial === "missing") onGone(false);
      if (denial === "denied") onDenied();
    }
  }
  return <Dialog visible title={t("shared.market.removeConfirm")} onClose={() => { if (!busy) onClose(); }}
    cancel={{ label: t("shared.action.cancel"), disabled: busy, onPress: onClose }}
    confirm={{ label: checking ? t("mobile.case.checkAgain") : t("shared.market.remove"), variant: "destructive", busy, disabled: busy, onPress: () => void confirm() }}>
    <Copy variant="label">{item.service}</Copy>
    <Copy>{item.displayName}</Copy>
    {(checking || remove.error) && <Copy accessibilityLiveRegion="polite">{t("shared.market.removeError")}</Copy>}
  </Dialog>;
}
