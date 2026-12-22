import type { JobsPage } from "@plannearby/api-contract";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { ActionLink, Button, Card, EmptyState, ErrorState, LoadingState, SegmentedControl } from "../../ui";
import { useUnreadFeed } from "../session/unread";
import { Booking, Frame, usePortal, usePortalViewerZone } from "../now/common";

type Page = Extract<JobsPage, { audience: "customer" }>;
export function Bookings() {
  const { jobs, t, bootstrap, activeContext } = usePortal();
  const viewerZone = usePortalViewerZone();
  const unread = useUnreadFeed();
  const [params, setParams] = useSearchParams();
  const segment = params.get("segment") === "past" ? "past" : "active";
  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setPage(null); setFailed(false);
    void jobs.getJobs({ segment }, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok && result.data.audience === "customer") { setPage(result.data); unread.seed(result.data); } else setFailed(true);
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
  return <Frame current="bookings" title={t("web.portal.work.bookings")}><h1 className="text-page-title">{t("web.portal.work.bookings")}</h1>
    <SegmentedControl label={t("web.portal.work.segment")} value={segment} options={[{ value: "active", label: t("web.portal.work.active") }, { value: "past", label: t("web.portal.work.past") }]} onValueChange={(value) => setParams({ segment: value })} />
    {!page && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {failed && <ErrorState title={t("web.portal.work.failed")} retryLabel={t("web.portal.work.retry")} onRetry={() => setGeneration((n) => n + 1)} />}
    {page && <>{page.items.length
      ? <ul className="space-y-3">{page.items.map((item) => <li key={item.jobId}><Booking item={item} viewerZone={viewerZone} /></li>)}</ul>
      : <Card>{segment === "past"
        ? <EmptyState title={t("web.portal.work.noPastBookings")} glyph="calendar" action={<ActionLink variant="secondary" to="/portal/bookings">{t("web.portal.work.active")}</ActionLink>} />
        : <EmptyState title={t("web.portal.work.noActiveBookings")} glyph="calendar" action={<ActionLink to="/portal/new/describe">{t("web.portal.ps.describe")}</ActionLink>} />}</Card>}
      {page.page.hasMore && <Button variant="secondary" onClick={more} pending={loadingMore}>{t("web.portal.work.more")}</Button>}</>}
  </Frame>;
}
