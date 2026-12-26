import type { JobsPage } from "@plannearby/api-contract";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { ActionLink, Button, EmptyState, ErrorState, LoadingState, Row, RowList, Section, SegmentedControl } from "../../ui";
import { useUnreadFeed } from "../session/unread";
import { Frame, jobStatus, jobTitle, PortalClock, usePortal, useTimes } from "../now/common";
import { decisionDeadline, isDecision } from "../now/decision";
import { Dotted, TopHeader } from "../now/header";
import "./styles.css";

type Page = Extract<JobsPage, { audience: "customer" }>;
type Item = Page["items"][number];

function groupOf({ nextStep, nextVisit, live }: Item) {
  if (nextStep && (isDecision(nextStep.kind) || nextStep.kind === "open_case")) return "needsYou";
  return live ? "live" : nextVisit ? "upcoming" : "others";
}

function BookingRow({ item }: { item: Item }) {
  const { t } = usePortal();
  const times = useTimes();
  const { jobId, title, reference, place, providerName, nextStep, nextVisit, siteZone, finalAt, state, journey } = item;
  const deadline = nextStep && isDecision(nextStep.kind) ? decisionDeadline(t, times, nextStep.kind, nextStep.at, siteZone) : null;
  const end = state !== "open" || journey.cancelled ? finalAt !== null && <PortalClock at={finalAt} zone={siteZone} show="short" />
    : deadline ? deadline.length > 0 && <Dotted>{deadline}</Dotted>
    : nextVisit && <PortalClock at={nextVisit.window.startsAt} end={nextVisit.window.endsAt} zone={siteZone} />;
  return <Row to={`/portal/jobs/${encodeURIComponent(jobId)}`} title={[jobTitle(t, title, reference), place.alias].join(" · ")}
    detail={[providerName, reference].filter(Boolean).join(" · ")} status={jobStatus(t, item)} end={end} />;
}

export function Bookings() {
  const { jobs, t, locale, bootstrap, activeContext } = usePortal();
  const unread = useUnreadFeed();
  const [params, setParams] = useSearchParams();
  const segment = params.get("segment") === "past" ? "past" : "active";
  const [page, setPage] = useState<Page | null>(null);
  const [counts, setCounts] = useState<{ active: number; past: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setPage(null); setFailed(false);
    void jobs.getJobs({ segment }, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok && result.data.audience === "customer") {
        setPage(result.data); setCounts({ active: result.data.activeCount, past: result.data.pastCount }); unread.seed(result.data);
      } else { setFailed(true); setCounts(null); }
    });
    return () => controller.abort();
  }, [jobs, segment, generation, bootstrap?.sessionId, activeContext?.contextId]);
  async function more() {
    if (!page?.page.cursor || loadingMore) return;
    setLoadingMore(true);
    const result = await jobs.getJobs({ segment, cursor: page.page.cursor });
    if (result.ok && result.data.audience === "customer" && result.data.segment === segment) {
      const next = result.data;
      setPage((current) => current?.segment === segment ? { ...next, items: [...current.items, ...next.items] } : current);
    } else setFailed(true);
    setLoadingMore(false);
  }
  const title = t("web.portal.work.bookings");
  const tab = (label: string, count: number | undefined) => count ? `${label} (${count.toLocaleString(locale)})` : label;
  const rows = (items: Item[], label?: string) => <RowList label={label}>{items.map((item) => <BookingRow key={item.jobId} item={item} />)}</RowList>;
  const groups = [
    { id: "needsYou", title: t("web.portal.work.needsYou") },
    { id: "live", title: t("web.portal.work.live") },
    { id: "upcoming", title: t("web.portal.work.upcoming") },
    { id: "others", title: t("web.portal.work.waitingOthers") },
  ].map((group) => ({ ...group, items: page?.items.filter((item) => groupOf(item) === group.id) ?? [] })).filter(({ items }) => items.length);
  return <Frame current="bookings" title={title} header={<TopHeader t={t} title={title} action={segment === "past" || !page || page.items.length > 0} />}>
    <SegmentedControl hideLabel label={t("web.portal.work.segment")} value={segment}
      options={[{ value: "active", label: tab(t("web.portal.work.active"), counts?.active) }, { value: "past", label: tab(t("web.portal.work.past"), counts?.past) }]}
      onValueChange={(value) => setParams({ segment: value })} />
    {!page && !failed && <LoadingState shape="list" label={t("web.portal.work.loading")} />}
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration((n) => n + 1)} />}
    {page && page.items.length > 0 && <div className="bookings-list">
      {segment === "past" ? rows(page.items, t("web.portal.work.past"))
        : groups.map((group) => <Section key={group.id} title={group.title}>{rows(group.items)}</Section>)}
    </div>}
    {page && !page.items.length && (segment === "past"
      ? <EmptyState title={t("web.portal.work.noPastBookings")} glyph="calendar" action={<ActionLink variant="secondary" to="/portal/bookings">{t("web.portal.work.active")}</ActionLink>} />
      : <EmptyState title={t("web.portal.work.noActiveBookings")} glyph="calendar" action={<ActionLink to="/portal/new/describe">{t("web.portal.ps.describe")}</ActionLink>} />)}
    {page?.page.hasMore && <Button variant="secondary" onClick={more} pending={loadingMore}>{t("web.portal.work.more")}</Button>}
  </Frame>;
}
