import type { ChatEntryProjection, ThreadEntriesPage } from "@plannearby/api-contract";
import { memo, useMemo } from "react";
import { Glyph, TwinText, type TwinContent } from "../../ui";
import { useCloseout } from "../completion/common";
import { dayLabel, siteDay, TimeOfDay } from "../live/timeline";
import { AttachmentThumb } from "../media";
import { momentGlyph, momentLabel, type T } from "../now/common";
import { languageLabel } from "../time";
import { chatDays, type ChatMessage } from "./blocks";

export type SentMessage = { id: string; text: string; at: number };
export type JobPage = Extract<ThreadEntriesPage, { audience: "job" }>;
export const messageElementId = (id: string) => `message-${id}`;

/** Memoised, so typing in the composer does not rebuild a long conversation. */
export const Conversation = memo(function Conversation({ page, sent, viewerName, zone }: { page: JobPage; sent: readonly SentMessage[]; viewerName: string; zone: string }) {
  const { t, locale, times } = useCloseout();
  const items = useMemo(() => {
    const received = new Set<string>(page.entries.map(entry => entry.id));
    return [
      ...page.entries.map(entry => ({ kind: "message" as const, id: entry.id, at: entry.receivedAt, author: { name: entry.author.displayName, own: entry.author.isViewer }, entry })),
      ...page.stamps.map(({ update }) => ({ kind: "update" as const, id: update.id, at: update.recordedAt, update })),
      ...sent.filter(({ id }) => !received.has(id)).map(({ id, text, at }) => ({ kind: "message" as const, id, at, author: { name: viewerName, own: true }, text })),
    ].sort((a, b) => a.at - b.at);
  }, [page, sent, viewerName]);
  const last = items.filter(item => item.kind === "message").at(-1);
  return <div className="chat" aria-live="polite">
    {chatDays(items, siteDay(times, zone)).map(({ day, at, blocks }) => <section key={day} className="chat-day" aria-label={day}>
      <h2 className="chat-date"><span>{dayLabel(times, at, zone)}</span></h2>
      {blocks.map(block => block.kind === "updates"
        ? <ul key={block.updates[0]!.id} className="chat-updates">{block.updates.map(({ id, at, update }) => <li key={id}>
          <Glyph name={momentGlyph(update.kind)} />
          <span><strong>{momentLabel(t, update.kind)}</strong>&nbsp;· <TimeOfDay at={at} zone={zone} /></span>
        </li>)}</ul>
        : <article key={block.message.id} className="chat-message" data-own={block.message.author.own || undefined} data-first={block.first || undefined} data-last={block.last || undefined}
          aria-label={block.message.author.name}>
          {block.first && !block.message.author.own && <p className="chat-author"><bdi>{block.message.author.name}</bdi></p>}
          <div id={messageElementId(block.message.id)} className="chat-bubble">
            <Body message={block.message} t={t} locale={locale} />
            <p className="chat-time"><TimeOfDay at={block.message.at} zone={zone} />{block.message === last && block.message.author.own && <> · {t("web.portal.closeout.sent")}</>}</p>
          </div>
        </article>)}
    </section>)}
  </div>;
});

function Body({ message: { entry, text }, t, locale }: { message: ChatMessage; t: T; locale: string }) {
  if (!entry) return <TwinText original={{ text: text ?? "" }} reading={{ state: "original" }} />;
  return <>
    {entry.originalText !== null && <TwinText original={{ text: entry.originalText, lang: entry.sourceLanguage ?? undefined }} reading={reading(entry, t, locale)} />}
    {entry.attachments.length > 0 && <div className="chat-attachments"><AttachmentThumb caller="chat" parentScopeId={entry.id} attachments={entry.attachments.map(item => ({
      attachmentId: item.attachmentId, available: item.availability === "available", photo: item.kind === "photo",
    }))} /></div>}
  </>;
}

function reading({ preferredTranslation: translation, sourceLanguage }: ChatEntryProjection, t: T, locale: string): TwinContent["reading"] {
  switch (translation?.state) {
    case "ready": return {
      state: "translated", passage: { text: translation.text, lang: translation.targetLocale },
      translationLabel: t("web.portal.closeout.translation", { language: languageLabel(translation.targetLocale, locale) }),
      originalLabel: sourceLanguage ? t("web.portal.closeout.original", { language: languageLabel(sourceLanguage, locale) }) : t("web.portal.auth.original"),
    };
    case "pending": return { state: "pending", label: t("web.portal.closeout.pendingTranslation") };
    case "unavailable": return { state: "unavailable", label: t("web.portal.closeout.unavailableTranslation") };
    default: return { state: "original" };
  }
}
