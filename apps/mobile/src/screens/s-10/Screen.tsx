import { appendThreadEntriesRoute, getHomeRoute, getThreadEntriesRoute, getThreadRoute, markThreadReadRoute, reportTranslationRoute, requestTranslationRoute, type ChatEntryProjection, type ThreadDetails, type ThreadEntriesPage } from "@plannearby/api-contract";
import { uuid } from "expo";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useCommand, useRemote, useSeedRemote } from "../../api";
import { useLiveHints } from "../../api/live";
import { useApiAccess } from "../../api/provider";
import { useFormat, useT } from "../../i18n";
import { tradeName } from "../../i18n/trade";
import { useSession } from "../../session";
import { useAttach, useOpenMediaPreview, type MediaTransfer } from "../../media";
import { useMediaReadBatch } from "../../media/read-batch";
import type { MediaScope } from "../../media/types";
import { useDraft, useOutbox, useRepository } from "../../repository/hooks";
import type { OutboxEntry } from "../../repository/repository";
import { BeaconIcon, Button, Screen, ScreenSkeleton, Thumb } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { Stamp } from "../../ui/live/Stamp";
import { TwinBubble } from "../../ui/live/TwinBubble";
import { useRefreshable } from "../c-01/refreshable";
import { afterThreadRead } from "../s-08/unread";
import { readingLanguageLabel } from "../s-12/language";
import { roleLabel } from "../s-06/account";
import { useBeaconTheme } from "../../ui/theme";
import { chatEntryMedia } from "./entry-media";
import { ThreadScroll, type FeedEdges } from "./ThreadScroll";
import { useChatText } from "./thread-draft";

type OpenAttachment = (id: ChatEntryProjection["attachments"][number]["attachmentId"], scope: MediaScope) => void;
type PendingMessage = { id: string; text?: string; sourceLanguage: string; at: number; status: OutboxEntry["status"] };
type DraftAttachments = {
  items: readonly MediaTransfer[]; complete: boolean; enabled: boolean;
  onAttach: () => void; onOpen: (item: MediaTransfer) => void; onRetry: (item: MediaTransfer) => void; onDiscard: () => void;
};
export default function ChatScreen() {
  const { threadId } = useLocalSearchParams<{ threadId: string }>(); const id = threadId ?? ""; const router = useRouter();
  const { session } = useSession();
  const role = session?.activeContext?.role;
  const fallbackRoute: Href = role === "foreman" ? "/f/messages" : role === "worker" ? "/w/messages" : role === "provider_admin" ? "/p/now" : "/c/messages";
  const page = useRemote(getThreadEntriesRoute, { params: { id } }, { enabled: !!id, loadOnMount: false });
  const seed = useSeedRemote();
  // The Messages badge reads the home read; this only reseeds it, so opening a thread adds no request.
  const home = useRefreshable(useRemote(getHomeRoute, { query: {} }, { cache: { kind: "home" }, loadOnMount: false }));
  const homeRead = useRef(home);
  homeRead.current = home;
  const { client, offline } = useApiAccess(); const outbox = useOutbox(); const repo = useRepository();
  const mediaDraft = useDraft<string>(id ? `chat-media:${id}` : null);
  const stageId = mediaDraft.draft?.value;
  const media = useAttach(stageId ? "chat" : undefined, id, stageId);
  const openPreview = useOpenMediaPreview();
  const [discarded, setDiscarded] = useState<string | undefined>();
  const stageActive = !!stageId && discarded !== stageId;
  const draftItems = stageActive ? media.items : [];
  const selectedMedia = draftItems.filter(item => item.selected);
  const attachmentsReady = mediaDraft.loaded && (!stageActive || (media.loaded && selectedMedia.every(item => item.state === "ready")));
  const attachmentIds = selectedMedia.map(item => item.attachmentId);
  const read = useCommand(markThreadReadRoute); const report = useCommand(reportTranslationRoute); const translate = useCommand(requestTranslationRoute);
  const { text: draft, setText: setDraft } = useChatText(id);
  const [busy, setBusy] = useState(false); const [failed, setFailed] = useState(false); const [reported, setReported] = useState(false);
  const [history, setHistory] = useState<{ id: string; repo: typeof repo; entries: ChatEntryProjection[]; cursor: string | null }>({ id, repo, entries: [], cursor: null });
  const attempt = useRef<{ id: string; text: string; sourceLanguage: string; attachmentIds: readonly string[] } | null>(null);
  const previous = useRef<{ id: string; repo: typeof repo; page: ThreadEntriesPage | null }>({ id, repo, page: null });
  const refreshThread = () => { void page.refresh(); };
  const retryLive = useLiveHints(id ? { kind: "thread", opaqueId: id } : null, page.refresh, {
    onCatchUp: ({ at, details: thread, page: firstPage }) => page.seed({ ...firstPage, thread }, at),
    onUnavailable: refreshThread,
    onScopeClosed: () => {
      previous.current = { id, repo, page: null };
      setHistory({ id, repo, entries: [], cursor: null });
      refreshThread();
    },
  });
  if (previous.current.id !== id || previous.current.repo !== repo) previous.current = { id, repo, page: null };
  if (page.status === "ready") previous.current.page = page.data;
  const denied = page.status === "error";
  if (denied) previous.current = { id, repo, page: null };
  useEffect(() => {
    const error = page.status === "error" ? page.error : null;
    if (error?.code === "NOT_FOUND" || error?.code === "UNAUTHENTICATED") router.replace("/help" as Href);
  }, [page.status, page.error, router]);
  const currentPage = repo?.isActive && !denied ? page.data ?? (offline ? previous.current.page : null) : null;
  const data = currentPage?.thread ?? null;
  const older = history.id === id && history.repo === repo ? history.entries : [];
  const cursor = history.id === id && history.repo === repo && history.entries.length ? history.cursor : undefined;
  const entries = currentPage && { ...currentPage, entries: [...currentPage.entries, ...older.filter(old => !currentPage.entries.some(entry => entry.id === old.id))], page: cursor === undefined ? currentPage.page : { cursor, hasMore: cursor !== null } } as ThreadEntriesPage;
  const lastMarked = useRef(0);
  useEffect(() => { attempt.current = null; lastMarked.current = 0; }, [id, repo]);
  const position = entries?.entries.reduce((max, entry) => Math.max(max, entry.position), 0) ?? 0;
  useEffect(() => {
    if (offline || !data || position <= Math.max(data.readPosition, lastMarked.current)) return;
    lastMarked.current = position;
    // Home counts a thread while it holds a message from someone else beyond the saved position; the viewer's own sends never did.
    const counted = !!entries?.entries.some(entry => !entry.author.isViewer && entry.position > data.readPosition);
    void read.run({ params: { id }, body: { payload: { position } } }).then(result => {
      const current = homeRead.current;
      if (!result.ok || !counted || current.status !== "ready") return;
      const next = afterThreadRead(current.data, data.audience);
      if (next) current.seed(next, current.lastConfirmedAt);
    });
  }, [id, data, position, offline]);
  const pending: PendingMessage[] = outbox.entries.flatMap(({ operation, status, createdAt }) =>
    operation.kind === "chat_append" && operation.payload.threadId === id
      ? [{ id: operation.operationId, text: operation.payload.originalText, sourceLanguage: operation.payload.sourceLanguage, at: createdAt, status }]
      : []);
  async function discardAttachments() {
    if (!stageId || busy) return;
    await Promise.all(draftItems.filter(item => !item.started).map(item => media.remove(item.attachmentId)));
    await mediaDraft.remove();
    setDiscarded(stageId);
  }
  async function attach() {
    if (!data?.canSend || !repo?.isActive || busy || !mediaDraft.loaded) return;
    setBusy(true);
    try {
      const next = stageId && stageId !== discarded ? stageId : uuid.v4();
      if (next !== stageId) await mediaDraft.save(next);
      if (repo.isActive && previous.current.id === id && previous.current.repo === repo)
        router.push({ pathname: "/attach", params: { caller: "chat", parentScopeId: id, stageId: next } } as Href);
    } catch { setFailed(true); } finally { setBusy(false); }
  }
  async function send() {
    const text = draft;
    if ((!text.trim() && !attachmentIds.length) || !attachmentsReady || !data?.canSend || busy) return;
    const sourceLanguage = data.members.find(member => member.isViewer)?.writingLanguage ?? data.readingLocale ?? "en";
    const prior = attempt.current;
    const messageId = prior && prior.text === text && prior.sourceLanguage === sourceLanguage && prior.attachmentIds.length === attachmentIds.length
      && attachmentIds.every((value, index) => value === prior.attachmentIds[index]) ? prior.id : uuid.v4();
    const payload = { id: messageId, sourceLanguage, ...(text.trim() ? { originalText: text } : {}), ...(attachmentIds.length ? { attachmentIds } : {}) };
    attempt.current = { id: messageId, text, sourceLanguage, attachmentIds }; setBusy(true); setFailed(false);
    try {
      if (offline) {
        await outbox.enqueueOperation({ kind: "chat_append", operationId: messageId, payload: { ...payload, threadId: id } });
      } else if (client) {
        const result = await client.request(appendThreadEntriesRoute, { params: { id }, body: { operations: [{ operationId: messageId, payload }] } });
        if (!result.ok || !result.data.outcomes[0] || result.data.outcomes[0].status === "rejected") { setFailed(true); return; }
      } else { setFailed(true); return; }
      setDraft(""); attempt.current = null;
      if (attachmentIds.length) {
        setDiscarded(stageId);
        await mediaDraft.remove().catch(() => {});
      }
      if (!offline) refreshThread();
    } catch { setFailed(true); } finally { setBusy(false); }
  }
  async function loadMore() {
    if (!client || !entries?.page.cursor || offline || busy) return;
    setBusy(true);
    try {
      const result = await client.request(getThreadEntriesRoute, { params: { id }, query: { cursor: entries.page.cursor } });
      if (result.ok && result.data.threadId === id && previous.current.id === id && previous.current.repo === repo && repo?.isActive) setHistory(previous => ({ id, repo, entries: [...(previous.id === id && previous.repo === repo ? previous.entries : []), ...result.data.entries], cursor: result.data.page.cursor }));
    } finally { setBusy(false); }
  }
  return <ChatView data={data} page={entries} pending={pending} offline={offline} loadFailed={denied} draft={draft} busy={busy} failed={failed} reported={reported} onDraft={setDraft} onSend={() => { void send(); }} onMore={() => { void loadMore(); }} onBack={() => router.canGoBack() ? router.back() : router.replace(fallbackRoute)} onDetails={() => {
    if (data && page.status === "ready") seed(getThreadRoute, { params: { id } }, data, page.lastConfirmedAt);
    router.push(`/threads/${id}/details` as Href);
  }}
    loadAttachmentThumbnails
    attachmentDraft={{ items: draftItems, complete: attachmentsReady, enabled: mediaDraft.loaded && !!repo?.isActive,
      onAttach: () => { void attach(); },
      onOpen: item => router.push({ pathname: "/media/[attachmentId]", params: { attachmentId: item.attachmentId } } as Href),
      onRetry: item => { void media.retry(item.attachmentId); },
      onDiscard: () => { void discardAttachments().catch(() => setFailed(true)); },
    }}
    onOpenAttachment={openPreview}
    onRemovePending={operationId => { void outbox.remove(operationId); }}
    onRetryPending={operationId => { void outbox.retry(operationId).then(result => { if (result?.status === "confirmed") refreshThread(); }); }}
    onRetry={() => { if (!retryLive()) refreshThread(); }} onReport={entry => { const locale = entry.preferredTranslation?.targetLocale; if (locale) void report.run({ params: { id: entry.id }, body: { payload: { targetLocale: locale } } }).then(result => setReported(result.ok)); }} onTranslate={entry => { const locale = entry.preferredTranslation?.targetLocale; if (locale) void translate.run({ params: { id: entry.id }, body: { payload: { targetLocale: locale } } }).then(result => { if (result.ok) void page.refresh(); }); }} />;
}

function EntryPhotoBatch({ ids, scope, render }: { ids: readonly string[]; scope: MediaScope; render: (urls: ReadonlyMap<string, string>) => ReactNode }) {
  return render(useMediaReadBatch(ids, scope));
}

function EntryAttachments({ entry, offline, loadThumbnails, onOpen }: {
  entry: ChatEntryProjection; offline: boolean; loadThumbnails: boolean; onOpen: OpenAttachment;
}) {
  const t = useT(); const { space } = useBeaconTheme();
  const { scope, photoIds } = chatEntryMedia(entry);
  const render = (urls?: ReadonlyMap<string, string>) => <View style={{ flexDirection: "row", justifyContent: entry.author.isViewer ? "flex-end" : "flex-start", flexWrap: "wrap", gap: space.grid[2] }}>
    {entry.attachments.map(attachment => {
      const { attachmentId, kind, availability } = attachment;
      const disabled = offline || availability !== "available";
      const open = () => onOpen(attachmentId, scope);
      return kind === "photo"
        ? <Thumb key={attachmentId} uri={disabled ? undefined : urls?.get(attachmentId)}
          label={t("mobile.media.photo")} disabled={disabled} onPress={open} />
        : <Button key={attachmentId} variant="neutral" glyph="♫" label={t("mobile.media.voiceNote")} disabled={disabled} onPress={open} />;
    })}
  </View>;
  return loadThumbnails && !offline && photoIds.length
    ? <EntryPhotoBatch ids={photoIds} scope={scope} render={render} />
    : render();
}

type ChatViewProps = { data: ThreadDetails | null; page: ThreadEntriesPage | null; pending: PendingMessage[]; offline: boolean; loadFailed?: boolean; draft: string; busy: boolean; failed: boolean; reported: boolean; attachmentDraft?: DraftAttachments; loadAttachmentThumbnails?: boolean; onDraft: (value: string) => void; onSend: () => void; onMore: () => void; onBack: () => void; onDetails: () => void; onRetry: () => void; onRemovePending: (id: string) => void; onRetryPending: (id: string) => void; onOpenAttachment: OpenAttachment; onReport: (entry: ChatEntryProjection) => void; onTranslate: (entry: ChatEntryProjection) => void };
export function ChatView({ data, page, pending, offline, loadFailed = false, draft, busy, failed, reported, attachmentDraft, loadAttachmentThumbnails = false, onDraft, onSend, onMore, onBack, onDetails, onRetry, onRemovePending, onRetryPending, onOpenAttachment, onReport, onTranslate }: ChatViewProps) {
  const t = useT(); const format = useFormat(); const { color, space, radius, type } = useBeaconTheme();
  const [selected, setSelected] = useState<string | null>(null);
  const heading = data?.audience === "session" ? data.session : data?.job;
  const siteZone = heading?.siteZone ?? "UTC";
  const time = (at: number) => {
    const clock = format.siteTime(at, siteZone);
    return clock.kind === "available" ? clock.site.time : "";
  };
  const contact = data?.members.find(member => member.isContact) ?? data?.members.find(member => !member.isViewer);
  const items = useMemo(() => page
    ? [...page.entries.map(entry => ({ at: entry.receivedAt, entry })), ...page.stamps.map(stamp => ({ at: "update" in stamp ? stamp.update.recordedAt : stamp.at, stamp }))].sort((a, b) => a.at - b.at)
    : [], [page]);
  const feedKey = (item: (typeof items)[number]) => "entry" in item ? item.entry.id : "update" in item.stamp ? item.stamp.update.id : "id" in item.stamp ? item.stamp.id : String(item.at);
  const newest = items[items.length - 1]; const newestPending = pending[pending.length - 1];
  // A queued message of the viewer's own is always the newest row, so it outranks the confirmed feed.
  const edges: FeedEdges = {
    first: items[0] ? feedKey(items[0]) : pending[0]?.id ?? null,
    last: newestPending ? newestPending.id : newest ? feedKey(newest) : null,
    ownLast: !!newestPending || (!!newest && "entry" in newest && newest.entry.author.isViewer),
  };
  const first = items[0] && format.siteTime(items[0].at, siteZone);
  const last = items.length > 1 ? format.siteTime(items[items.length - 1]!.at, siteZone) : first;
  const threadDate = first?.kind === "available" && last?.kind === "available" && first.site.date === last.site.date
    ? t("mobile.chat.threadDate", { date: first.site.date, zone: format.zoneLabel(siteZone, first.site) }) : null;
  const composer = data && (data.canSend ? <View style={{ padding: space.contentInset, gap: space.grid[2], backgroundColor: color.surface, borderTopWidth: 1, borderTopColor: color.separator }}>
    <Copy variant="caption" style={{ color: color.muted, textAlign: "center" }}>{data.audience === "crew" ? t("mobile.chat.crewHint") : t("mobile.chat.writeHint")}</Copy>
    {!!attachmentDraft?.items.length && <>
      {attachmentDraft.items.map(item => {
        const label = item.file.kind === "photo" ? t("mobile.media.photo") : t("mobile.media.voiceNote");
        const status = !item.selected || item.state === "queued" ? t("mobile.media.savedPending") : item.state === "ready" ? t("mobile.media.ready")
          : item.state === "failed" ? t("mobile.media.uploadFailed") : t("mobile.media.uploading");
        return <View key={item.attachmentId} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.grid[2] }}>
          {item.fileUri ? <Button variant="quiet" label={label} onPress={() => attachmentDraft.onOpen(item)} /> : <Copy variant="label">{label}</Copy>}
          <Copy variant="supporting">{status}</Copy>
          {item.state === "failed" && !item.terminal && <Button variant="quiet" label={t("mobile.chat.retry")} disabled={offline || busy} onPress={() => attachmentDraft.onRetry(item)} />}
        </View>;
      })}
      <Button variant="quiet" label={t("mobile.chat.discardAttachments")} disabled={busy} onPress={attachmentDraft.onDiscard} />
    </>}
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.grid[2] }}>
      {attachmentDraft && <Button variant="neutral" label={t("mobile.media.attachTitle")} glyph="plus" iconOnly disabled={!attachmentDraft.enabled || busy} onPress={attachmentDraft.onAttach} />}
      <TextInput accessibilityLabel={t("mobile.chat.compose")} placeholder={t("mobile.chat.compose")} placeholderTextColor={color.muted}
        multiline numberOfLines={1} maxLength={16000} value={draft} onChangeText={onDraft} editable={!busy}
        style={[type.body, { flex: 1, minHeight: 46, maxHeight: 120, ...(draft.includes("\n") || draft.length > 34 ? {} : { height: 46 }), borderWidth: 1, borderColor: color.outline, backgroundColor: color.subtle,
          borderRadius: 23, paddingHorizontal: space.grid[4], paddingVertical: 11, color: color.ink }]} />
      <Button label={failed ? t("mobile.chat.retry") : t("mobile.chat.send")} glyph={failed ? undefined : "send"} iconOnly={!failed}
        disabled={busy || attachmentDraft?.complete === false || (!draft.trim() && !attachmentDraft?.items.some(item => item.selected && item.state === "ready"))}
        busy={busy} onPress={onSend} />
    </View>{failed && <Copy>{t("mobile.chat.failed")}</Copy>}</View> : <View style={{ padding: space.contentInset }}><Copy>{data.readOnlyReason === "job_closed" ? t("mobile.chat.closed") : t("mobile.chat.readOnly")}</Copy></View>);
  return <Screen title={data?.audience === "session" ? data.session.title : data?.audience === "crew" ? t("mobile.chat.crew") : t("mobile.chat.job")}
    subtitle={heading && [data?.audience !== "session" ? tradeName(t, heading.title) : undefined, heading.reference].filter(Boolean).join(" · ")}
    navigation={{ kind: "back", label: t("mobile.chat.back"), onPress: onBack }} dock={composer}
    trailing={<Button variant="navigation" label={t("mobile.chat.details")} glyph="info" iconOnly onPress={onDetails} />} scroll={false}>
    <ThreadScroll key={page?.threadId ?? ""} edges={edges} docked={!!composer} newLabel={t("mobile.chat.newMessages")}>
    {data && heading && <Pressable accessibilityRole="button" onPress={onDetails}
      style={{ flexDirection: "row", alignItems: "center", gap: space.grid[2], backgroundColor: color.brandSoft, paddingHorizontal: space.grid[3], paddingVertical: space.grid[2], borderRadius: radius.pill }}>
      <BeaconIcon name="globe" size={15} color={color.brandInk} />
      <Copy variant="supporting" style={{ color: color.brandInk, fontWeight: "600", flex: 1 }}>{t("mobile.chat.languageLine", { reading: readingLanguageLabel(t, data.readingLocale), name: contact?.displayName ?? "", writing: readingLanguageLabel(t, contact?.writingLanguage ?? null) })}</Copy>
    </Pressable>}
    {data?.audience === "crew" && data.safetyHold && <View role="status" accessibilityLiveRegion="polite" style={{ backgroundColor: color.attentionSoft, borderColor: color.attentionInk, borderWidth: 1, borderRadius: radius.card, padding: space.cardPadding }}>
      <Copy variant="sectionTitle" style={{ color: color.attentionInk }}>{t("mobile.liveShift.hold")}</Copy>
    </View>}
    {offline && <Copy>{t("mobile.chat.offline")}</Copy>}
    {!data && !offline && !loadFailed && <ScreenSkeleton />}
    {!data && (offline || loadFailed) && <><Copy>{offline ? t("mobile.chat.offline") : t("mobile.chat.unavailable")}</Copy><Button variant="neutral" label={t("mobile.chat.retry")} onPress={onRetry} /></>}
    {page?.page.hasMore && <Button variant="quiet" label={t("mobile.chat.more")} disabled={busy || offline} onPress={onMore} />}
    {page && items.length === 0 && pending.length === 0 && <Copy>{t("mobile.chat.emptyThread")}</Copy>}
    {!!threadDate && <Copy variant="caption" style={{ textAlign: "center", color: color.muted }}>{threadDate}</Copy>}
    {items.map(item => {
      if ("stamp" in item && item.stamp) {
        const stamp = item.stamp; const kind = "update" in stamp ? stamp.update.kind : stamp.kind;
        const title = kind === "no_crew_available" ? t("mobile.liveVisit.noCrew")
          : kind === "crew_confirmed" ? t("mobile.chat.eventCrewConfirmed") : kind === "crew_updated" ? t("mobile.chat.eventCrewUpdated") : kind === "on_the_way" ? t("mobile.chat.eventOnWay") : kind === "arrival_revised" ? t("mobile.chat.eventArrivalRevised") : kind === "arrival_withdrawn" ? t("mobile.chat.eventArrivalWithdrawn") : kind === "on_site" ? t("mobile.chat.eventOnSite") : kind === "cover_arranging" ? t("mobile.chat.eventCover") : kind === "paused" || kind === "work_paused" ? t("mobile.chat.eventPaused") : kind === "photo" ? t("mobile.chat.eventPhoto") : kind === "working" || kind === "work_started" ? t("mobile.chat.eventWorking") : kind === "finished" || kind === "work_finished" ? t("mobile.chat.eventFinished") : kind === "cover_confirmed" ? t("mobile.chat.eventCoverConfirmed") : kind === "checked_in" ? t("mobile.chat.eventCheckIn") : t("mobile.chat.eventCheckOut");
        const update = "update" in stamp ? stamp.update : null;
        const detail = update && "band" in update ? `${time(update.band.startsAt)} – ${time(update.band.endsAt)}` : undefined;
        return <Stamp key={update ? update.id : ("id" in stamp ? stamp.id : "")} compact
          kind={kind === "crew_confirmed" || kind === "crew_updated" || kind === "on_the_way" ? "crew" : "system"}
          title={title} detail={detail} time={time(item.at)} />;
      }
      if (!("entry" in item) || !item.entry) return null;
      const entry = item.entry; const tr = entry.preferredTranslation;
      const translation = tr?.state === "ready" ? { state: "translated" as const, text: tr.text, label: t("mobile.chat.translation", { language: readingLanguageLabel(t, tr.targetLocale) }), originalLabel: t("mobile.chat.original", { language: readingLanguageLabel(t, entry.sourceLanguage) }), languageTag: tr.targetLocale } : tr?.state === "pending" ? { state: "pending" as const, label: t("mobile.chat.translating") } : tr?.state === "unavailable" ? { state: "unavailable" as const, label: t("mobile.chat.translationUnavailable") } : { state: "sameLanguage" as const };
      return <View key={entry.id} style={{ gap: 4 }}><Pressable accessibilityRole="button" onPress={() => setSelected(selected === entry.id ? null : entry.id)}><TwinBubble side={entry.author.isViewer ? "outgoing" : "incoming"} attribution={`${entry.author.displayName} · ${roleLabel(t, entry.author.role)}`} time={time(entry.receivedAt)} original={{ text: entry.originalText ?? t("mobile.chat.attachment"), dir: /^(ar|he|fa|ur)(-|$)/i.test(entry.sourceLanguage ?? "") ? "rtl" : "ltr", languageTag: entry.sourceLanguage ?? undefined }} translation={translation} delivery={entry.author.isViewer ? { state: "received", label: entry.readingLocales?.length ? t("mobile.chat.sentReads", { languages: entry.readingLocales.map(tag => readingLanguageLabel(t, tag)).join(", ") }) : t("mobile.chat.sent") } : undefined} /></Pressable>
        {entry.attachments.length > 0 && <EntryAttachments entry={entry} offline={offline}
          loadThumbnails={loadAttachmentThumbnails} onOpen={onOpenAttachment} />}
        {selected === entry.id && tr?.state === "ready" && <Button variant="quiet" label={t("mobile.chat.report")} onPress={() => onReport(entry)} />}
        {tr?.state === "unavailable" && tr.canRetry && <Button variant="quiet" label={t("mobile.chat.retry")} onPress={() => onTranslate(entry)} />}
        {tr?.state === "unavailable" && <Button variant="quiet" label={t("mobile.chat.clarify")} onPress={() => onDraft(t("mobile.chat.clarification"))} />}
      </View>;
    })}
    {(data || offline) && pending.map(message => {
      const retryable = message.status === "queued" || message.status === "checking";
      return <View key={message.id} style={{ gap: space.grid[2] }}>
        <TwinBubble side="outgoing" attribution={t("mobile.chat.you")} time={time(message.at)} original={{ text: message.text ?? t("mobile.chat.attachment"), dir: /^(ar|he|fa|ur)(-|$)/i.test(message.sourceLanguage) ? "rtl" : "ltr", languageTag: message.sourceLanguage }} translation={{ state: "sameLanguage" }}
          delivery={!retryable ? { state: "failed", label: t("mobile.chat.failed") } : { state: "queued", label: message.status === "checking" ? t("mobile.chat.checkingSend") : `${t("mobile.chat.queued")} · ${t("mobile.chat.notReceived")}` }} />
        {retryable && <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: space.grid[2] }}>
          {message.status === "queued" && <Button variant="quiet" label={t("mobile.chat.removePending")} onPress={() => onRemovePending(message.id)} />}
          <Button variant="quiet" label={t("mobile.chat.retry")} disabled={offline || busy || (message.status === "queued" && !data?.canSend)} onPress={() => onRetryPending(message.id)} />
        </View>}
      </View>;
    })}
    {reported && <Copy>{t("mobile.chat.reported")}</Copy>}
    </ThreadScroll>
  </Screen>;
}
