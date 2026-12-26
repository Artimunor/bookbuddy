import { createMediaClient } from "@plannearby/api-client";
import type { MediaCaller, MediaReadGrant } from "@plannearby/api-contract";
import { useMemo, useState } from "react";
import { Button, Dialog, Glyph } from "../../ui";
import { usePortal } from "../now/common";
import "./styles.css";

export { MediaPicker } from "./MediaPicker";
export type { SelectedMedia } from "./MediaPicker";

type Attachment = { attachmentId: string; available: boolean; photo?: boolean; caption?: string };
type ReadyGrant = Extract<MediaReadGrant, { state: "ready" }>;
export function MediaViewer({ grant, caption, close }: { grant: ReadyGrant; caption?: string; close: () => void }) {
  const { t } = usePortal();
  const [zoom, setZoom] = useState(1);
  const photo = grant.file.kind === "photo";
  return <Dialog open onOpenChange={open => { if (!open) close(); }} title={photo ? t("web.portal.media.photo") : t("web.portal.media.voice")} closeLabel={t("web.portal.media.close")}
    footer={photo && <div className="flex flex-wrap justify-center gap-3">
      <Button variant="secondary" disabled={zoom <= 1} onClick={() => setZoom(value => Math.max(1, value - 0.5))}>{t("web.portal.media.zoomOut")}</Button>
      <Button variant="secondary" disabled={zoom >= 3} onClick={() => setZoom(value => Math.min(3, value + 0.5))}>{t("web.portal.media.zoomIn")}</Button>
    </div>}>
    {photo ? <div className="media-viewer"><img src={grant.url} alt={caption || t("web.portal.media.photo")} data-fit={zoom === 1 || undefined} style={zoom > 1 ? { width: `${zoom * 100}%` } : undefined} /></div>
      : <div className="space-y-2"><audio className="w-full" controls src={grant.url} /><p className="text-supporting text-muted">{t("web.portal.media.transcriptUnavailable")}</p></div>}
    {caption && <p className="mt-3" dir="auto">{caption}</p>}
  </Dialog>;
}

/** Fetch the whole visible group on the first open; capabilities stay in memory only. */
export function AttachmentThumb({ caller, parentScopeId, attachments }: { caller: MediaCaller; parentScopeId: string; attachments: Attachment[] }) {
  const { api, t } = usePortal();
  const client = useMemo(() => createMediaClient(api), [api]);
  const [grants, setGrants] = useState<MediaReadGrant[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function open(id: string) {
    if (busy) return;
    const current = grants.find(item => item.attachmentId === id && item.state === "ready" && item.expiresAt > Date.now());
    if (current) { setSelected(id); return; }
    setBusy(true); setFailed(false);
    const result = await client.createReadGrants({ scope: { caller, parentScopeId }, attachmentIds: attachments.filter(item => item.available).map(item => item.attachmentId) });
    setBusy(false);
    if (!result.ok) { setFailed(true); return; }
    setGrants(result.data.grants);
    if (result.data.grants.some(item => item.attachmentId === id && item.state === "ready")) setSelected(id); else setFailed(true);
  }
  if (!attachments.length) return null;
  const grant = grants.find((item): item is ReadyGrant => item.attachmentId === selected && item.state === "ready");
  const photos = attachments.filter(item => item.photo);
  const voices = attachments.filter(item => !item.photo);
  return <div className="media-thumbs">
    {photos.length > 0 && <ul className="media-photos">{photos.map((item, index) => {
      const preview = grants.find((value): value is ReadyGrant => value.state === "ready" && value.file.kind === "photo" && value.attachmentId === item.attachmentId && value.expiresAt > Date.now());
      const label = `${item.available ? t("web.portal.closeout.openPhoto") : t("web.portal.closeout.photoUnavailable")}${photos.length > 1 ? ` ${index + 1}` : ""}`;
      return <li key={item.attachmentId}>
        <button type="button" className="media-photo" aria-label={preview ? label : undefined} disabled={!item.available || busy} onClick={() => void open(item.attachmentId)}>
          {preview ? <img src={preview.url} alt="" /> : <><Glyph name="photo" /><span>{label}</span></>}
        </button>
      </li>;
    })}</ul>}
    {voices.map(item => <Button key={item.attachmentId} variant="secondary" disabled={!item.available || busy} onClick={() => void open(item.attachmentId)}>
      <Glyph name="mic" />{t("web.portal.media.playVoice")}
    </Button>)}
    {failed && <p className="text-supporting text-critical-ink" role="alert">{t("web.portal.closeout.photoUnavailable")}</p>}
    {grant && <MediaViewer key={grant.attachmentId} grant={grant} caption={attachments.find(item => item.attachmentId === grant.attachmentId)?.caption} close={() => setSelected(null)} />}
  </div>;
}
