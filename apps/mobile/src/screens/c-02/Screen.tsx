import { listPlacesRoute, localeTagSchema } from "@plannearby/api-contract";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useRef, useState, type ComponentRef } from "react";
import { View } from "react-native";
import { useRemote } from "../../api";
import type { MediaTransfer } from "../../media";
import { useLocale, useT } from "../../i18n";
import { useSession } from "../../session";
import { Button, Dock, ListRow, Screen, Sheet, StatusBanner, TextField } from "../../ui/controls";
import { Copy, controlMetrics } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { useOffline } from "../s-02/flow";
import { confirmAction } from "../s-17/confirmAction";
import { AttachmentTiles } from "./attachments";
import { requestDraftHref, type RequestDraft, useRequestDraft } from "./draft";
import { sourceLanguage, sourceLanguageOptions } from "./language";
import { useRequestMedia } from "./request-media";

export default function DescribeScreen() {
  const router = useRouter(); const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();
  const local = useRequestDraft(); const offline = useOffline(); const t = useT(); const { preferences } = useSession();
  const places = useRemote(listPlacesRoute, { query: {} }, { enabled: local.loaded && !local.value.placeId && !local.value.pendingOperation });
  const defaultPlace = places.data?.places.find(place => place.state === "active")?.id;
  const media = useRequestMedia(local, defaultPlace);
  const [mediaFailed, setMediaFailed] = useState(false);
  const action = (task: Promise<unknown>) => { setMediaFailed(false); void task.catch(() => setMediaFailed(true)); };
  const add = (mode: "photo" | "voice") => {
    if (media.placeId) action(media.add(mode));
    else router.push(requestDraftHref("place", local.draftId));
  };
  const remove = (item: MediaTransfer) => {
    if (item.file.kind !== "voice" || local.value.description.trim()) { action(media.remove(item)); return; }
    const label = t("mobile.media.remove");
    confirmAction(router, { title: t("mobile.photos.removeOnlyVoice"), actionLabel: label, actionLabelKey: "mobile.media.remove", item: t("mobile.media.voiceNote"), actor: "", role: "", effects: [], serverAction: false, destructive: true, onReview: () => {}, onConfirm: async () => {
      try { await media.remove(item); return "confirmed"; } catch { return "invalidated"; }
    } });
  };
  const next = returnTo === "review" ? "review" : "place";
  if (!local.loaded) return <Screen title={t("mobile.request.describeTitle")}><Copy>{local.failed ? t("mobile.request.saveFailed") : t("mobile.request.loading")}</Copy></Screen>;
  if (local.value.pendingOperation) return <Screen title={t("mobile.request.describeTitle")}><Copy>{t("mobile.request.checking")}</Copy><Button label={t("mobile.request.review")} onPress={() => router.replace(requestDraftHref("review", local.draftId))} /></Screen>;
  return <DescribeView draft={local.value} readingLocale={preferences?.readingLocale} saved={local.saved} failed={local.failed || mediaFailed} warn={local.warn} offline={offline} items={media.items} wrongPlace={media.wrongPlace} choosePlace={!media.placeId} onAdd={add} onOpen={media.preview} onRemove={remove} onRetry={id => action(media.retry(id))} onChange={draft => { void local.change(draft).catch(() => {}); }} onBack={() => router.back()} onContinue={resolved => { void local.change({ ...resolved, step: next, ...(media.placeId && { placeId: media.placeId }) }).then(() => router.push(requestDraftHref(next, local.draftId))).catch(() => {}); }} />;
}

export function DescribeView({ draft, readingLocale, saved, failed, warn = false, offline, items = [], wrongPlace = false, choosePlace = false, onAdd, onOpen, onRemove, onRetry, onChange, onBack, onContinue }: { draft: RequestDraft; readingLocale?: string | null; saved: boolean; failed: boolean; warn?: boolean; offline: boolean; items?: readonly MediaTransfer[]; wrongPlace?: boolean; choosePlace?: boolean; onAdd: (mode: "photo" | "voice") => void; onOpen?: (id: string) => void; onRemove?: (item: MediaTransfer) => void; onRetry?: (id: string) => void; onChange: (draft: RequestDraft) => void; onBack: () => void; onContinue: (draft: RequestDraft) => void }) {
  const t = useT();
  const { locale } = useLocale();
  const { color, field, space } = useBeaconTheme();
  const [choosingLanguage, setChoosingLanguage] = useState(false);
  const languageTrigger = useRef<ComponentRef<typeof View>>(null);
  const voice = items.some(item => item.file.kind === "voice");
  const current = sourceLanguage(draft, readingLocale, locale);
  const options = useMemo(() => sourceLanguageOptions(locale, current), [locale, current]);
  const languageLabel = current ? options.find(option => option.tag === current)?.label ?? current : t("mobile.request.languageUnsure");
  const valid = (!!draft.description.trim() || voice) && !wrongPlace && (!current || localeTagSchema.safeParse(current).success);
  const pick = (tag: string | null) => { onChange({ ...draft, language: tag ?? "", languageChosen: true }); setChoosingLanguage(false); };
  const reason = wrongPlace ? t("mobile.photos.placeChanged") : valid ? t("mobile.request.nextPlace") : t("mobile.request.describeRequired");
  const photos = items.filter(item => item.file.kind === "photo").length;
  const addActions = choosePlace ? <Button variant="neutral" label={t("mobile.photos.pickPlace")} onPress={() => onAdd("photo")} /> : <>
    <Button variant="neutral" glyph="▣" label={t("mobile.photos.addPhoto")} onPress={() => onAdd("photo")} disabled={wrongPlace || photos >= 5} />
    <Button variant="neutral" glyph="♪" label={t("mobile.photos.addVoice")} onPress={() => onAdd("voice")} disabled={wrongPlace || voice} />
  </>;
  return <Screen title={t("mobile.request.describeTitle")} subtitle={t("mobile.request.stepOne")} navigation={{ kind: "back", label: t("mobile.request.back"), onPress: onBack }} dock={<Dock context={reason} primary={{ label: t("mobile.request.continue"), onPress: () => onContinue({ ...draft, language: current ?? "", languageChosen: true }), disabled: !valid }} />}>
    <Copy variant="supporting" style={{ color: color.muted }}>{voice ? t("mobile.request.speakLanguageLine") : t("mobile.request.languageLine")}</Copy>
    {warn && <Copy>{t("mobile.request.expiryWarning")}</Copy>}
    <TextField label={t("mobile.request.description")} multiline maxLength={16000} placeholder={t("mobile.request.example")} value={draft.description}
      helper={voice ? t("mobile.request.voiceOptional") : undefined} onChangeText={description => onChange({ ...draft, description })} />
    <Copy variant="supporting" style={{ color: color.muted }}>{t("mobile.request.translationNotice")}</Copy>
    <View style={{ gap: space.grid[2] }}>
      <Copy variant="label">{t("mobile.request.language")}</Copy>
      <Button ref={languageTrigger} variant="neutral" arrow="next" label={languageLabel}
        accessibilityLabel={`${t("mobile.request.language")} · ${languageLabel}`} onPress={() => setChoosingLanguage(true)} />
    </View>
    <Sheet visible={choosingLanguage} title={t("mobile.request.language")} closeLabel={t("shared.action.close")}
      onClose={() => setChoosingLanguage(false)} returnFocusRef={languageTrigger}>
      <ListRow label={t("mobile.request.languageUnsure")} selected={current === null} onPress={() => pick(null)} />
      {options.map(option => <ListRow key={option.tag} label={option.label} selected={option.tag === current} onPress={() => pick(option.tag)} />)}
    </Sheet>
    {saved && <Copy variant="supporting" accessibilityLiveRegion="polite" style={{ color: color.muted }}>{offline ? t("mobile.request.savedOffline") : t("mobile.request.saved")}</Copy>}
    {failed && <StatusBanner state="not-sent" label={t("mobile.request.saveFailed")} />}
    <Copy variant="sectionTitle" accessibilityRole="header">{t("mobile.photos.photosAndVoice")}</Copy>
    <AttachmentTiles items={items} offline={offline} onOpen={onOpen} onRemove={onRemove} onRetry={onRetry} actions={addActions} />
    <View style={{ gap: controlMetrics(field).controlGap }}>
      <Copy variant="supporting" style={{ color: color.muted }}>{t("mobile.request.visibility")}</Copy>
    </View>
  </Screen>;
}
