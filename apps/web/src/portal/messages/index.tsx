import { appendThreadEntriesRoute, getThreadEntriesRoute, listThreadsRoute, markThreadReadRoute, type ThreadDetails, type ThreadSummary } from "@plannearby/api-contract";
import { useEffect, useLayoutEffect, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { Link, useParams } from "react-router";
import { ActionLink, Button, EmptyState, ErrorState, Glyph, LoadingState, Row, RowList, Section, Sheet, StatusBanner, TextField } from "../../ui";
import { Frame, jobTitle, type T } from "../now/common";
import { CommandState, useCloseout, useScopeKey } from "../completion/common";
import { initials } from "../live/status";
import { useOffline } from "../offline";
import { usePendingOperation } from "../session/pending-operation";
import { useUnreadFeed } from "../session/unread";
import { languageLabel } from "../time";
import { Conversation, messageElementId, type JobPage, type SentMessage } from "./conversation";
import "./styles.css";

type MessageOperation = { operationId: string; payload: { id: string; sourceLanguage: string; originalText: string } };
type JobThread = Extract<ThreadSummary, { audience: "job" }>;
type JobThreadDetails = Extract<ThreadDetails, { audience: "job" }>;

// Below this many conversations the whole list is in view, and a search box would only push it down.
const searchFrom = 6;

export function Messages() { const scope = useScopeKey(); return <MessagesPage key={scope} />; }
function MessagesPage() {
  const { api, t, locale, times } = useCloseout();
  const [threads, setThreads] = useState<JobThread[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setThreads(null); setError(false);
    void api.request(listThreadsRoute, {}, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok) { setThreads(result.data.threads.filter(thread => thread.audience === "job")); setCursor(result.data.page.cursor); }
      else setError(true);
    });
    return () => controller.abort();
  }, [api, generation]);
  async function more() {
    if (!cursor || loading) return;
    setError(false); setLoading(true);
    const result = await api.request(listThreadsRoute, { query: { cursor } });
    if (result.ok) { setThreads(items => [...(items ?? []), ...result.data.threads.filter(thread => thread.audience === "job")]); setCursor(result.data.page.cursor); }
    else setError(true);
    setLoading(false);
  }
  const wanted = search.trim().toLocaleLowerCase();
  const shown = threads?.filter(({ contact, job }) =>
    `${contact?.displayName ?? ""} ${job.reference} ${jobTitle(t, job.title, job.reference)}`.toLocaleLowerCase().includes(wanted));
  return <Frame current="messages" title={t("web.portal.closeout.messages")}>
    {threads && (threads.length >= searchFrom || cursor) && <TextField type="search" label={t("web.portal.closeout.search")} value={search} onChange={event => setSearch(event.target.value)} />}
    {!threads && (error ? <ErrorState title={t("web.portal.closeout.unavailable")} retryLabel={t("web.portal.closeout.retry")} onRetry={() => setGeneration(n => n + 1)} />
      : <LoadingState shape="list" label={t("web.portal.closeout.loading")} />)}
    {threads && !shown?.length && (threads.length
      ? <EmptyState title={t("web.portal.closeout.noMatch")} glyph="message" />
      : <EmptyState title={t("web.portal.closeout.emptyMessages")} detail={t("web.portal.closeout.emptyMessagesDetail")} glyph="message"
        action={<ActionLink variant="secondary" to="/portal/bookings">{t("web.portal.work.bookings")}</ActionLink>} />)}
    {shown && shown.length > 0 && <ul className="bb-rows">{shown.map(thread => <InboxRow key={thread.id} thread={thread} t={t} locale={locale}
      time={thread.latest ? times.text(thread.latest.receivedAt, thread.job.siteZone, { show: "short" }) : ""} />)}</ul>}
    {threads && error && <ErrorState title={t("web.portal.closeout.unavailable")} retryLabel={t("web.portal.closeout.retry")} onRetry={() => void more()} />}
    {cursor && !error && <Button variant="secondary" disabled={loading} onClick={() => void more()}>{t("web.portal.closeout.more")}</Button>}
  </Frame>;
}

function InboxRow({ thread: { id, contact, job, latest, unreadCount }, time, t, locale }: { thread: JobThread; time: string; t: T; locale: string }) {
  const title = jobTitle(t, job.title, job.reference);
  const name = contact?.displayName;
  const translation = latest?.preferredTranslation;
  const translationNote = translation?.state === "ready" ? t("web.portal.closeout.translation", { language: languageLabel(translation.targetLocale, locale) })
    : translation?.state === "pending" ? t("web.portal.closeout.pendingTranslation")
      : translation?.state === "unavailable" ? t("web.portal.closeout.unavailableTranslation") : null;
  const text = latest && ((translation?.state === "ready" ? translation.text : latest.originalText)
    ?? (latest.attachmentKind === "photo" ? t("web.portal.media.photo") : latest.attachmentKind === "voice" ? t("web.portal.media.voice") : t("web.portal.closeout.attachment")));
  return <li><Link to={`/portal/messages/${encodeURIComponent(id)}`} className="bb-row inbox-row" data-unread={unreadCount > 0 || undefined}>
    <span className="bb-avatar" data-tone="b" aria-hidden="true"><bdi>{initials(name ?? title)}</bdi></span>
    <span className="inbox-line">
      <bdi className="inbox-name">{name ?? title}</bdi>
      <span className="inbox-time">{time}</span>
    </span>
    <span className="inbox-line">
      <span className="inbox-text" dir="auto">{text === null ? t("web.portal.closeout.emptyThread") : latest?.author.isViewer ? t("web.portal.closeout.lastFromYou", { text }) : text}</span>
      {unreadCount > 0 && <span className="inbox-count"><span aria-hidden="true">{unreadCount}</span><span className="sr-only">{t("web.portal.closeout.unread", { count: unreadCount })}</span></span>}
    </span>
    <span className="inbox-line inbox-meta">
      <span className="inbox-job"><bdi>{name ? `${title} · ${job.reference}` : job.reference}</bdi></span>
      {translationNote && <span className="inbox-translation">{translationNote}</span>}
    </span>
  </Link></li>;
}

export function Thread() { const { id = "" } = useParams(); const scope = useScopeKey(); return <ThreadPage key={`${scope}:${id}`} id={id} />; }
function ThreadPage({ id }: { id: string }) {
  const { api, t, locale } = useCloseout();
  const [page, setPage] = useState<JobPage | null>(null);
  const [error, setError] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<SentMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [notSent, setNotSent] = useState(false);
  const [showPeople, setShowPeople] = useState(false);
  const offline = useOffline();
  const unread = useUnreadFeed();
  const details = page?.thread?.audience === "job" ? page.thread : null;
  useEffect(() => {
    const controller = new AbortController();
    setError(false); setPage(null);
    void api.request(getThreadEntriesRoute, { params: { id } }, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      if (!result.ok || result.data.audience !== "job" || !result.data.thread) { setError(true); return; }
      setPage(result.data);
      const position = result.data.entries.reduce((max, entry) => Math.max(max, entry.position), 0);
      if (position > result.data.thread.readPosition) void api.request(markThreadReadRoute, { params: { id },
        body: { operationId: crypto.randomUUID(), payload: { position } } }).then(read => { if (read.ok) unread.threadRead(); });
    });
    return () => controller.abort();
  }, [api, id, generation]);
  const command = usePendingOperation(`thread-send:${id}`, async (op: MessageOperation) => {
    const result = await api.request(appendThreadEntriesRoute, { params: { id }, body: { operations: [op] } });
    if (!result.ok) return result;
    const outcome = result.data.outcomes.find(item => item.operationId === op.operationId);
    if (!outcome) return { ok: false as const, error: { code: "INVALID_RESPONSE", delivery: "unknown" } };
    if (outcome.status === "rejected") return { ok: false as const, error: outcome.error };
    return { ok: true as const, data: outcome.receipt };
  }, (receipt, input) => {
    setSent(items => [...items, { id: input.payload.id, text: input.payload.originalText, at: receipt.receivedAt }]);
    setDraft("");
  }, undefined, {
    onCommitted: () => { setDraft(""); setPage(null); setGeneration(n => n + 1); },
  });
  const busy = command.state === "sending" || command.state === "checking";
  const loaded = page !== null;
  // A conversation opens at its newest message. Going back to one is left to the scroll memory, which acts after this.
  useLayoutEffect(() => { if (loaded) window.scrollTo(0, document.documentElement.scrollHeight); }, [loaded, sent.length]);
  // Turning a tablet makes the conversation longer or shorter; whoever was at its end stays there.
  useEffect(() => {
    if (!loaded) return;
    const page = document.documentElement;
    let end = page.scrollHeight - window.innerHeight;
    const observer = new ResizeObserver(() => {
      const next = page.scrollHeight - window.innerHeight;
      if (next > end && window.scrollY >= end - 1) window.scrollTo(0, next);
      end = next;
    });
    observer.observe(page);
    return () => observer.disconnect();
  }, [loaded]);
  function send(event: FormEvent) {
    event.preventDefault();
    if (!draft.trim() || !details?.canSend || busy) return;
    if (!navigator.onLine) { setNotSent(true); return; }
    setNotSent(false);
    command.start({ operationId: crypto.randomUUID(), payload: { id: crypto.randomUUID(), originalText: draft,
      sourceLanguage: details.members.find(member => member.isViewer)?.writingLanguage ?? locale } });
  }
  async function more() {
    const cursor = page?.page.cursor;
    if (!cursor || loading) return;
    setError(false); setLoading(true);
    const result = await api.request(getThreadEntriesRoute, { params: { id }, query: { cursor } });
    if (result.ok && result.data.audience === "job") {
      const next = result.data;
      const first = page.entries.reduce((oldest, entry) => entry.receivedAt < oldest.receivedAt ? entry : oldest, page.entries[0]!);
      const top = () => first && document.getElementById(messageElementId(first.id))?.getBoundingClientRect().top;
      const before = top();
      flushSync(() => setPage(previous => previous && { ...previous, page: next.page, entries: [...previous.entries, ...next.entries], stamps: [...previous.stamps, ...next.stamps] }));
      const after = top();
      // Older messages arrive above, so the one being read is put back where it was.
      if (before !== undefined && after !== undefined) window.scrollBy(0, after - before);
    } else setError(true);
    setLoading(false);
  }
  const readers = details?.members.filter(member => !member.isViewer) ?? [];
  const lead = (readers.find(member => member.isContact) ?? readers[0])?.displayName;
  // The heading counts everyone else who reads along, so a shared conversation never looks like a private one.
  const title = !lead ? t("web.portal.closeout.jobChat") : readers.length > 1 ? t("web.portal.closeout.withOthers", { name: lead, count: readers.length - 1 }) : lead;
  const jobPath = details && `/portal/jobs/${encodeURIComponent(details.job.id)}`;
  const noMessages = page && !page.entries.length && !sent.length;
  const empty = noMessages && !page.stamps.length;
  const delivery = <>
    <CommandState status={command.state} check={command.check} />
    {notSent && offline && <StatusBanner tone="attention" announce="assertive" title={t("web.portal.closeout.failed")} detail={t("web.portal.closeout.offline")} />}
  </>;
  return <Frame current="messages" title={title} back={{ to: "/portal/messages", label: t("web.portal.closeout.messages") }}
    context={details && jobPath && <span className="chat-context">
      <Link className="chat-job" to={jobPath}><span className="chat-trade">{jobTitle(t, details.job.title, details.job.reference)}</span><span className="chat-reference"> · <bdi>{details.job.reference}</bdi></span></Link>
      <button type="button" className="chat-people" aria-label={t("web.portal.closeout.people")} aria-haspopup="dialog" onClick={() => setShowPeople(true)}><Glyph name="crew" /></button>
    </span>}
    aside={details && <Members details={details} hint={details.canSend && !noMessages} t={t} />}>
    {!details && <>
      {delivery}
      {error ? <ErrorState title={t("web.portal.closeout.unavailable")} retryLabel={t("web.portal.closeout.retry")} onRetry={() => setGeneration(n => n + 1)} />
        : <ConversationLoading label={t("web.portal.closeout.loading")} />}
    </>}
    {page && details && jobPath && <>
      <Sheet open={showPeople} onOpenChange={setShowPeople} title={t("web.portal.closeout.people")} closeLabel={t("web.portal.closeout.close")}><MemberRows members={details.members} t={t} /></Sheet>
      {error && <ErrorState title={t("web.portal.closeout.unavailable")} retryLabel={t("web.portal.closeout.retry")} onRetry={() => void more()} />}
      {page.page.cursor && !error && <div className="chat-earlier"><Button variant="text" disabled={loading} onClick={() => void more()}>{t("web.portal.closeout.earlier")}</Button></div>}
      <Conversation page={page} sent={sent} zone={details.job.siteZone} viewerName={details.members.find(member => member.isViewer)?.displayName ?? ""} />
      {noMessages && (details.canSend || empty) && <div className="chat-empty"><EmptyState title={t("web.portal.closeout.emptyThread")} detail={details.canSend ? t("web.portal.closeout.writeHint") : undefined} glyph="message" /></div>}
      {details.canSend ? <form className="bb-dock chat-form" onSubmit={send}>
        <div className="bb-dock-bar chat-composer">
          {delivery}
          {offline && !notSent && <p className="text-supporting text-muted">{t("web.portal.closeout.offline")}</p>}
          <div className="chat-composer-row">
            <textarea className="bb-input" dir="auto" rows={1} maxLength={16000} aria-label={t("web.portal.closeout.compose")} placeholder={t("web.portal.closeout.writeHere")}
              value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} />
            <Button type="submit" disabled={!draft.trim() || busy}>{t("web.portal.closeout.send")}</Button>
          </div>
        </div>
      </form> : <>
        {delivery}
        <div className="chat-closed">
          <Glyph name="info" />
          <div>
            <p className="text-label">{details.readOnlyReason === "job_closed" ? t("web.portal.closeout.closedWithJob") : t("web.portal.closeout.readOnly")}</p>
            {details.readOnlyReason === "job_closed" && !empty && <p className="text-supporting text-muted">{t("web.portal.closeout.closedDetail")}</p>}
          </div>
          <ActionLink variant="secondary" to={jobPath}>{t("web.portal.closeout.openJob")}</ActionLink>
        </div>
      </>}
    </>}
  </Frame>;
}

function Members({ details: { members }, hint, t }: { details: JobThreadDetails; hint: boolean; t: T }) {
  return <div className="chat-members">
    <Section title={t("web.portal.closeout.people")}>
      <MemberRows members={members} t={t} />
    </Section>
    {hint && <p className="bb-note"><Glyph name="message" />{t("web.portal.closeout.writeHint")}</p>}
  </div>;
}

function MemberRows({ members, t }: { members: JobThreadDetails["members"]; t: T }) {
  return <RowList>
    {members.map((member, index) => <Row key={index} lead={{ initials: initials(member.displayName), tone: member.isViewer ? "a" : "b" }} title={member.displayName} detail={roleLabel(member.role, t)} />)}
  </RowList>;
}

function roleLabel(role: JobThreadDetails["members"][number]["role"], t: T) {
  switch (role) {
    case "customer": return t("shared.liveMap.customer");
    case "foreman": return t("web.portal.work.crew");
    case "worker": return t("shared.liveMap.worker");
    case "provider_admin": return t("web.portal.closeout.providerAdmin");
    default: return undefined;
  }
}

function ConversationLoading({ label }: { label: string }) {
  return <div className="bb-loading" role="status">
    <span className="sr-only">{label}</span>
    <div className="bb-skeleton chat-skeleton" aria-hidden="true"><i /><i data-own="" /><i /></div>
  </div>;
}
