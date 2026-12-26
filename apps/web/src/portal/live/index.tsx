import { idSchema, type CustomerLiveVisit } from "@plannearby/api-contract";
import { withinVisitTrip } from "@plannearby/domain";
import { useParams, useSearchParams } from "react-router";
import { Button, Glyph, LiveArrivalMap, LoadingState, Row, RowList, Section, StatusBanner, type DockProps } from "../../ui";
import { Authored } from "../completion/common";
import { jobTitle, Frame, momentGlyph, momentLabel, usePortal, useTimes } from "../now/common";
import { useSession } from "../session";
import { useLiveHints } from "../session/live";
import { AttachmentThumb } from "../media";
import { useArrivalExpired } from "./arrival";
import { liveMapCopy } from "./copy";
import { manageVisitPath } from "./navigation";
import { useLiveVisitRead } from "./read";
import { VisitCrew, VisitStatus } from "./status";
import { dayLabel, groupByDay, siteDay, TimeOfDay } from "./timeline";
import { useLocationSharing } from "./useLocationSharing";
import "./styles.css";

export function Live() {
  const { id = "" } = useParams();
  const [search] = useSearchParams();
  const visitId = idSchema.safeParse(search.get("visit")).data ?? null;
  const { bootstrap, activeContext } = useSession();
  return <LiveVisit key={JSON.stringify([id, visitId, bootstrap?.sessionId, activeContext?.contextId])} id={id} visitId={visitId} />;
}

function LiveVisit({ id, visitId }: { id: string; visitId: string | null }) {
  const { t, locale, api } = usePortal();
  const [{ visit, failed, loading, canSubscribe, serverAhead = 0 }, read, live] = useLiveVisitRead(api, id, visitId);
  useLiveHints(visitId && canSubscribe ? { kind: "customer-visit", opaqueId: visitId } : null, {
    onHint: read.hint, onPosition: read.live.receive, onUnavailable: read.hint, onScopeClosed: read.reauthorize,
  });
  const times = useTimes();
  const locationShare = useLocationSharing({
    api,
    visitId,
    serverSharing: visit && (live.map?.viewerSharing ?? false),
    refusedText: t("web.portal.map.permissionError"),
    notRemovedText: t("web.portal.map.removeFailed"),
  });
  const status = visit?.live.status;
  const open = !!visit && withinVisitTrip(visit.window, live.now);
  // The server decides by its own clock, so the booked start is waited for at the moment the device's clock will show then.
  const started = useArrivalExpired(visit ? visit.window.startsAt - serverAhead : undefined);
  const manage = visit?.actions && manageVisitPath(id, visit, started);
  const jobPath = `/portal/jobs/${encodeURIComponent(id)}`;
  const message = visit?.jobThreadId ? `/portal/messages/${encodeURIComponent(visit.jobThreadId)}` : null;
  const completion = status === "finished" ? `${jobPath}/completion` : null;
  const windows = status === "no_crew_available" && visit ? `${jobPath}/windows?visit=${encodeURIComponent(visit.visitId)}` : null;
  const messageRow = !!message && !!(completion || windows);
  const map = visit && (live.map || locationShare.sharing || (open && (status === "on_the_way" || status === "confirmed"))) && (
    <LiveArrivalMap
      map={live.map}
      now={live.now}
      estimates={{ [`crew:${visit.visitId}`]: visit.live.arrival?.band }}
      sharing={locationShare.sharing}
      busy={locationShare.busy}
      error={locationShare.error}
      onToggleShare={locationShare.sharing || (open && status !== "finished") ? locationShare.toggle : undefined}
      copy={liveMapCopy(t, locale, visit.siteZone)}
    />
  );
  const actions: DockProps | undefined = completion ? { primary: { to: completion, label: t("web.portal.closeout.review") } }
    : windows ? { primary: { to: windows, label: t("web.portal.schedule.windows") } }
      : message ? { primary: { to: message, label: t("web.portal.work.messages") } } : undefined;
  return <Frame title={t("web.portal.schedule.live")} back={{ to: jobPath, label: t("web.portal.closeout.back") }} actions={actions}
    context={visit && [jobTitle(t, visit.job.title, visit.job.reference), visit.job.placeAlias].filter(Boolean).join(" · ")}>
    {(failed || !visitId) && <StatusBanner title={t("web.portal.work.failed")} tone="critical"
      action={visitId && <Button variant="secondary" disabled={loading} onClick={() => void read.load()}>{t("web.portal.work.retry")}</Button>} />}
    {visitId && !visit && !failed && <LoadingState label={t("web.portal.work.loading")} />}
    {!visit && locationShare.sharing && <StatusBanner title={locationShare.error ?? t("web.portal.map.sharingLabel")} tone={locationShare.error ? "critical" : "info"} announce={locationShare.error ? "assertive" : undefined}
      action={<Button variant="secondary" disabled={locationShare.busy} onClick={() => locationShare.toggle(false)}>{t("web.portal.map.stopAction")}</Button>} />}
    {visit && <div className="live-visit" data-map={!!map || undefined}>
      <VisitStatus visit={visit} t={t} times={times} />
      {map}
      <VisitCrew visit={visit} t={t} />
      <VisitUpdates visit={visit} loading={loading} load={read.load} />
      {(messageRow || manage) && <RowList>
        {messageRow && <Row lead="message" to={message} title={t("web.portal.work.messages")} />}
        {manage && <Row lead="calendar" to={manage} title={t("web.portal.schedule.manage")} />}
      </RowList>}
    </div>}
  </Frame>;
}

function VisitUpdates({ visit: { moments, page, siteZone }, loading, load }: { visit: CustomerLiveVisit; loading: boolean; load: (cursor?: string) => Promise<void> }) {
  const { t } = usePortal();
  const times = useTimes();
  const { cursor } = page;
  return <div className="live-updates"><Section title={t("web.portal.schedule.moments")}
    action={<Button variant="text" className="live-refresh" disabled={loading} onClick={() => void load()}>{t("web.portal.schedule.refresh")}</Button>}>
    <div aria-live="polite">
      {groupByDay(moments.map(moment => ({ at: moment.recordedAt, moment })), siteDay(times, siteZone)).map(({ day, at, items }) => <section key={day} aria-label={day} className="live-day">
        <h3 className="text-supporting text-muted">{dayLabel(times, at, siteZone)}</h3>
        <ol className="bb-rows live-events">{items.map(({ moment: item }) => <li key={item.id}>
          <span className="bb-stamp-icon"><Glyph name={momentGlyph(item.kind)} /></span>
          <div className="live-event-copy">
            <p className="live-event-title">{momentLabel(t, item.kind)}</p>
            <p className="live-event-meta">{"sharedByName" in item && <bdi>{item.sharedByName}</bdi>}<span className="live-event-time"><TimeOfDay at={item.recordedAt} zone={siteZone} /></span></p>
            {item.kind === "photo" && <>
              {item.caption && <Authored value={item.caption} />}
              <AttachmentThumb caller="update" parentScopeId={item.id} attachments={[{ attachmentId: item.photo.attachmentId, available: item.photo.availability === "available", photo: true, caption: item.caption?.original.text }]} />
            </>}
          </div>
        </li>)}</ol>
      </section>)}
      {!moments.length && <p className="text-muted">{t("web.portal.schedule.noMoments")}</p>}
    </div>
    {page.hasMore && cursor && <div><Button variant="secondary" disabled={loading} onClick={() => void load(cursor)}>{t("web.portal.schedule.more")}</Button></div>}
  </Section></div>;
}
