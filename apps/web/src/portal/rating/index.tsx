import { getJobRatingEligibilityRoute, submitRatingRoute, type RatingEligibility, type RatingReceipt } from "@plannearby/api-contract";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { Card, EmptyState, ErrorState, Glyph, LoadingState, StarRating } from "../../ui";
import { jobTitle, Frame } from "../now/common";
import { Authored, CommandState, useCloseout, useScopeKey } from "../completion/common";
import { usePendingOperation } from "../session/pending-operation";
import "./styles.css";

type RatingOperation = { operationId: string; payload: { id: string; stars: number; comment?: { language: string; text: string } } };
export function Rating() { const { id = "" } = useParams(); const scope = useScopeKey(); return <RatingPage key={`${scope}:${id}`} id={id} />; }
function RatingPage({ id }: { id: string }) {
  const { api, t, locale, times } = useCloseout(); const [data, setData] = useState<RatingEligibility | null>(null); const [receipt, setReceipt] = useState<RatingReceipt | null>(null); const [error, setError] = useState(false); const [generation, setGeneration] = useState(0); const [stars, setStars] = useState(0); const [comment, setComment] = useState("");
  useEffect(() => { const controller = new AbortController(); setError(false); setData(null); void api.request(getJobRatingEligibilityRoute, { params: { j: id } }, { signal: controller.signal }).then(result => { if (controller.signal.aborted) return; if (result.ok) setData(result.data); else setError(true); }); return () => controller.abort(); }, [api, id, generation]);
  const command = usePendingOperation(`rating:${id}`, (body: RatingOperation) => api.request(submitRatingRoute, { params: { j: id }, body }), setReceipt, undefined, {
    onCommitted: () => { setData(null); setGeneration(n => n + 1); },
  });
  const sent = receipt ?? (data?.status === "submitted" ? data.rating : null); const busy = command.state === "sending" || command.state === "checking";
  function send() { if (data?.status !== "eligible" || !stars || busy) return; command.start({ operationId: crypto.randomUUID(), payload: { id: crypto.randomUUID(), stars, ...(comment.trim() ? { comment: { language: locale, text: comment } } : {}) } }); }
  const jobPath = `/portal/jobs/${encodeURIComponent(id)}`;
  const provider = data?.job.providerDisplayName ?? "";
  const form = !sent && data?.status === "eligible";
  const sentComment = sent?.comment;
  return <Frame width="form" title={sent ? t("web.portal.hub.rating") : t("web.portal.closeout.rating")} back={{ to: jobPath, label: t("web.portal.closeout.back") }}
    context={data && [data.job.reference, jobTitle(t, data.job.title, data.job.reference), data.job.placeAlias].filter(Boolean).join(" · ")}
    actions={form ? { note: t("web.portal.closeout.private"), primary: { label: t("web.portal.closeout.sendRating"), disabled: !stars || busy, onClick: send } } : undefined}>
    <CommandState status={command.state} check={command.check} />
    {!data && (error ? <ErrorState title={t("web.portal.closeout.unavailable")} retryLabel={t("web.portal.closeout.retry")} onRetry={() => setGeneration(n => n + 1)} /> : <LoadingState label={t("web.portal.closeout.loading")} />)}
    {data && (sent ? <Card><div className="rating-sent">
        <span className="rating-stars" aria-hidden="true">{[1, 2, 3, 4, 5].map(star => <span key={star} data-on={star <= sent.stars || undefined}><Glyph name="star" /></span>)}</span>
        <div role="status">
          <h2 className="text-page-title">{t("web.portal.closeout.thanks", { provider })}</h2>
          <p className="mt-2 text-muted">{t("web.portal.closeout.sentRating", { count: sent.stars, time: times.text(sent.submittedAt, data.job.siteZone) })}</p>
        </div>
        {sentComment && <div className="rating-comment"><p className="mb-1 text-label">{t("web.portal.closeout.yourComment")}</p><Authored value={sentComment} /></div>}
        <p className="text-supporting text-muted">{t("web.portal.closeout.private")}</p>
      </div></Card>
      : data.status === "unavailable" ? <EmptyState glyph="star" title={data.reason === "expired" ? t("web.portal.closeout.ratingExpired") : data.reason === "already_rated" ? t("web.portal.closeout.ratingDone") : t("web.portal.closeout.ratingUnavailable")} />
      : <Card><div className="space-y-6">
          <div className="rating-choice"><StarRating label={t("web.portal.closeout.howWas", { provider })} value={stars} disabled={busy}
            starLabel={count => t("web.portal.closeout.stars", { count })} onValueChange={setStars} />
            <p className="mt-2 text-supporting text-muted">{t("web.portal.closeout.ratingOptional")}</p></div>
          <label className="bb-field"><span className="text-label">{t("web.portal.closeout.comment")}</span><textarea className="bb-input" dir="auto" maxLength={4000} value={comment} disabled={busy} rows={5} onChange={event => setComment(event.target.value)} /></label>
        </div></Card>)}
  </Frame>;
}
