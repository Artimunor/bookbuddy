import { marketDraftSchema, marketLimits, publishMarketListingRoute, type MarketKind } from "@plannearby/api-contract";
import { useReducer, useState } from "react";
import { View } from "react-native";
import { useCommand } from "../../api";
import { useT } from "../../i18n";
import { useSession } from "../../session";
import { Card, Dock, ListRow, Sheet, SwitchRow, TextField } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { ChoiceRadio } from "../s-12/ChoiceRadio";
import { GeoCredit, LocationFields } from "./LocationFields";
import { settlePublish, type PostFields } from "./draft";
import { initialSharing, updateSharing, type SharingChange } from "./sharing";
import { usePostDraft } from "./usePostDraft";

export function PublishSheet({ visible, contextId, teamName, offline, onClose, onPublished }: {
  visible: boolean; contextId: string; teamName?: string; offline: boolean;
  onClose: (pending: boolean) => void; onPublished: (id: string) => void;
}) {
  const t = useT();
  const signInEmail = useSession().bootstrap?.account.email;
  const publish = useCommand(publishMarketListingRoute);
  const post = usePostDraft({ team: !!teamName, signInEmail });
  const { kind, displayName, service, description, place, replyEmail } = post.fields;
  const [{ audience, consent }, dispatch] = useReducer(updateSharing, initialSharing);
  const [invalid, setInvalid] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const sending = publish.state === "sending";
  const checking = publish.state === "checking";
  const locked = sending || checking || !post.ready;
  const problem = offline ? t("mobile.auth.common.offline") : invalid ? t("shared.market.invalidDraft") :
    checking || (attempted && publish.error) ? t("shared.market.publishError") : undefined;
  function changeSharing(change: SharingChange) {
    dispatch(change);
    setInvalid(false);
    setAttempted(false);
  }
  function edit<Field extends keyof PostFields>(field: Field) {
    return (value: PostFields[Field]) => {
      void post.change({ ...post.fields, [field]: value });
      changeSharing("edit");
    };
  }
  async function submit() {
    const draft = marketDraftSchema.safeParse({
      expectedContextId: contextId, kind, ...(kind === "team" ? {} : { displayName }), service, description,
      countryCode: place.country?.countryCode, cityId: place.city?.cityId, replyEmail, ...consent,
    });
    if (!draft.success || (signInEmail !== undefined && draft.data.replyEmail !== signInEmail)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setAttempted(true);
    const result = await publish.run({ body: { payload: draft.data } });
    await settlePublish(result, post.clear);
    if (result.ok) onPublished(result.data.id);
  }
  const choose = edit("kind");
  return <Sheet visible={visible} title={t("shared.market.post")} closeLabel={t("shared.action.close")}
    onClose={() => { if (!sending) onClose(checking); }}
    dock={<Dock context={problem} primary={{ label: checking ? t("mobile.case.checkAgain") : t("shared.market.publish"),
      onPress: () => void submit(), busy: sending, disabled: sending || !post.ready || offline || !consent }} />}>
    <Copy variant="label">{t("shared.market.adType")}</Copy>
    <View accessibilityRole="radiogroup" accessibilityLabel={t("shared.market.adType")} style={{ gap: 8 }}>
      <ChoiceRadio label={t("shared.market.need")} selected={kind === "work"} disabled={locked} onPress={() => choose("work")} />
      <ChoiceRadio label={t("shared.market.offer")} selected={kind === "individual"} disabled={locked} onPress={() => choose("individual")} />
      {!!teamName && <ChoiceRadio label={t("shared.market.teamOffer")} description={teamName} selected={kind === "team"}
        disabled={locked} onPress={() => choose("team")} />}
    </View>
    {kind === "team" ? <Card dense><ListRow label={t("shared.market.teamName")} description={teamName} /></Card> :
      <TextField label={t("shared.market.displayName")} value={displayName} maxLength={marketLimits.displayName}
        autoComplete="off" onChangeText={edit("displayName")} readOnly={locked} />}
    <TextField label={t("shared.market.service")} helper={t("shared.market.examples")} value={service}
      maxLength={marketLimits.service} onChangeText={edit("service")} readOnly={locked} />
    <TextField label={t("shared.market.description")} value={description} multiline maxLength={marketLimits.description}
      onChangeText={edit("description")} readOnly={locked} />
    <LocationFields level="city" place={place} onChange={edit("place")} disabled={locked || !visible} />
    <TextField label={t("shared.market.replyEmail")} value={replyEmail} maxLength={marketLimits.replyEmail}
      inputMode="email" autoComplete="off" autoCapitalize="none" autoCorrect={false} writingDirection="ltr"
      onChangeText={edit("replyEmail")} readOnly={locked} />
    <Copy variant="label">{t("shared.market.audience")}</Copy>
    <View accessibilityRole="radiogroup" accessibilityLabel={t("shared.market.audience")} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      <ChoiceRadio pill label={t("shared.market.public")} selected={audience === "public"}
        disabled={locked} onPress={() => changeSharing({ audience: "public" })} />
      <ChoiceRadio pill label={t("shared.market.membersOnly")} selected={audience === "membersOnly"}
        disabled={locked} onPress={() => changeSharing({ audience: "membersOnly" })} />
    </View>
    <Card dense><SwitchRow label={audience === "public" ? t("shared.market.publicConsent") : t("shared.market.consent")}
      value={!!consent} disabled={locked} onValueChange={confirmed => changeSharing({ confirmed })} /></Card>
    <GeoCredit />
  </Sheet>;
}
