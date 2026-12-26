import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button, Glyph } from "../../ui";
import { usePortal } from "../now/common";
import { canRecordVoice, captureVoice } from "./capture";
import { preparePhoto, prepareVoice, uploadMedia, type PendingMedia } from "./upload";

export type SelectedMedia = { id: string; kind: "photo" | "voice" };
export function MediaPicker({ caller, parentScopeId, stageId, value, onChange, onBusyChange, disabled = false }: { caller: "request" | "case"; parentScopeId: string; stageId: string; value: SelectedMedia[]; onChange: (value: SelectedMedia[]) => void; onBusyChange?: (busy: boolean) => void; disabled?: boolean }) {
  const { api, t } = usePortal();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [stopRecording, setStopRecording] = useState<(() => void) | null>(null);
  const [previews, setPreviews] = useState(() => new Map<string, Blob>());
  const input = useRef<HTMLInputElement>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const pending = useRef<PendingMedia[]>([]);
  const batchStage = useRef<string | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => { onBusyChange?.(busy || (failed && pending.current.length > 0)); }, [busy, failed, onBusyChange]);
  useLayoutEffect(() => () => { active.current?.abort(); }, []);

  async function run(prepare: (signal: AbortSignal) => Promise<PendingMedia[]>) {
    if (active.current || disabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setBusy(true); setFailed(false);
    try {
      const items = await prepare(signal);
      signal.throwIfAborted();
      if (!items.length) return;
      pending.current = items;
      const stage = batchStage.current ??= `${stageId}_${crypto.randomUUID()}`;
      const ids = await uploadMedia(api, stage, { caller, parentScopeId }, items, signal);
      signal.throwIfAborted();
      const attached = items.filter(item => ids.includes(item.attachmentId));
      const photos = attached.filter(item => item.file.kind === "photo");
      if (photos.length) setPreviews(previous => {
        const next = new Map(previous);
        for (const photo of photos) next.set(photo.attachmentId, photo.blob);
        return next;
      });
      onChange([...valueRef.current, ...attached.map(item => ({ id: item.attachmentId, kind: item.file.kind }))]);
      pending.current = []; batchStage.current = null;
    } catch {
      if (!signal.aborted) setFailed(true);
    } finally {
      if (!signal.aborted) { active.current = null; setBusy(false); setStopRecording(null); }
    }
  }
  function photos(list: FileList | null) {
    if (!list?.length) return;
    const selected = Array.from(list).slice(0, Math.max(0, 5 - value.filter(item => item.kind === "photo").length));
    void run(() => Promise.all(selected.map(preparePhoto)));
  }
  function start() {
    void run(async signal => {
      const voice = await captureVoice(signal, stop => setStopRecording(() => stop));
      signal.throwIfAborted();
      setStopRecording(null);
      return [prepareVoice(voice.blob, voice.durationMs)];
    });
  }
  const titleId = useId();
  const photoItems = value.filter(item => item.kind === "photo");
  const voice = value.find(item => item.kind === "voice");
  const held = pending.current.length > 0;
  const photoDisabled = disabled || busy || held || photoItems.length >= 5;
  function removeLabel(title: string) { return `${t("web.portal.media.remove")}: ${title}`; }
  function remove(id: string) {
    setPreviews(previous => { const next = new Map(previous); next.delete(id); return next; });
    onChange(value.filter(entry => entry.id !== id));
  }
  return <div className="media-picker" role="group" aria-labelledby={titleId}>
    <div>
      <p className="text-label" id={titleId}>{t("web.portal.media.title")}</p>
      <p className="mt-1 text-supporting text-muted">{t("web.portal.media.hint")}</p>
    </div>
    <input ref={input} hidden type="file" accept="image/*" multiple disabled={photoDisabled}
      onChange={event => { photos(event.currentTarget.files); event.currentTarget.value = ""; }} />
    <ul className="media-tiles">
      {photoItems.map((item, index) => {
        const title = `${t("web.portal.media.photo")} ${index + 1}`;
        const preview = previews.get(item.id);
        return <li key={item.id}>
          <div className="media-tile">{preview ? <PhotoPreview blob={preview} title={title} /> : <><Glyph name="photo" />{title}</>}</div>
          <button type="button" className="media-remove" aria-label={removeLabel(title)} disabled={disabled || busy} onClick={() => remove(item.id)}><span><Glyph name="cancel" /></span></button>
        </li>;
      })}
      {photoItems.length < 5 && <li><button type="button" className="media-add" disabled={photoDisabled} onClick={() => input.current?.click()}><Glyph name="photo" />{t("web.portal.media.addPhotos")}</button></li>}
      {voice ? <li>
        <div className="media-tile"><Glyph name="mic" />{t("web.portal.media.voice")}</div>
        <button type="button" className="media-remove" aria-label={removeLabel(t("web.portal.media.voice"))} disabled={disabled || busy} onClick={() => remove(voice.id)}><span><Glyph name="cancel" /></span></button>
      </li> : canRecordVoice() && !stopRecording && <li><button type="button" className="media-add" disabled={disabled || busy || held} onClick={start}><Glyph name="mic" />{t("web.portal.media.record")}</button></li>}
    </ul>
    {stopRecording && <div className="media-recording">
      <Glyph name="mic" /><p className="text-supporting" role="status">{t("web.portal.media.recording")}</p>
      <Button variant="secondary" onClick={stopRecording}>{t("web.portal.media.stop")}</Button>
    </div>}
    {busy && !stopRecording && <p className="text-supporting text-muted" role="status">{t("web.portal.media.uploading")}</p>}
    {failed && <p className="text-supporting text-critical-ink" role="alert">{t("web.portal.media.failed")}</p>}
    {failed && held && <div className="flex flex-wrap gap-3">
      <Button variant="secondary" disabled={disabled || busy} onClick={() => void run(async () => pending.current)}>{t("web.portal.media.retry")}</Button>
      <Button variant="text" disabled={busy} onClick={() => { pending.current = []; batchStage.current = null; setFailed(false); }}>{t("web.portal.media.remove")}</Button>
    </div>}
  </div>;
}

function PhotoPreview({ blob, title }: { blob: Blob; title: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return src ? <img src={src} alt={title} /> : null;
}
