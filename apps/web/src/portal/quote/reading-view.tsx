import { useEffect, useRef } from "react";
import type { T } from "../now/common";
import { languageLabel } from "../time";
import { twinReading, type FieldReading, type Passage, type ReadingLabels } from "./reading";

export function readingLabels(t: T, locale: string): ReadingLabels {
  return {
    translation: (language) => t("web.portal.closeout.translation", { language: languageLabel(language, locale) }),
    original: (language) => t("web.portal.closeout.original", { language: languageLabel(language, locale) }),
    binding: (language) => t("web.portal.work.originalBinding", { language: languageLabel(language, locale) }),
    machine: (language) => t("web.portal.work.machineTranslation", { language: languageLabel(language, locale) }),
    pending: t("web.portal.closeout.pendingTranslation"),
    unavailable: t("web.portal.closeout.unavailableTranslation"),
  };
}

// For text that sits under a heading the page already has, so TwinCard's own title would repeat it.
export function Authored({ original, view, labels, title }: { original: Passage; view: FieldReading; labels: ReadingLabels; title?: string }) {
  const reading = twinReading(view, labels, original.lang);
  if (reading.state === "original") return <p lang={original.lang} dir="auto">{original.text}</p>;
  const translated = reading.state === "translated";
  const lead = translated ? reading.passage : original;
  const surface = <div className="bb-twin-surface">
    <div className="bb-twin-reading">
      {translated && reading.translationLabel && <p className="mb-1 text-caption text-muted">{reading.translationLabel}</p>}
      <p className="bb-passage" dir="auto" lang={lead.lang}>{lead.text}</p>
    </div>
    {translated ? <div className="bb-twin-original">
      <p className="mb-1 text-caption text-muted">{reading.originalLabel}</p>
      <p className="bb-passage" dir="auto" lang={original.lang}>{original.text}</p>
    </div> : <p className="bb-twin-original text-supporting text-muted">{reading.label}</p>}
  </div>;
  return title ? <div className="space-y-2"><h3 className="text-label">{title}</h3>{surface}</div> : surface;
}

const REREAD_AFTER_MS = 10_000;

// A translation still being produced is read once more after a short wait; after that the page refreshes as usual.
export function useOneRereadWhilePending(pending: boolean, reread: (signal: AbortSignal) => void) {
  const done = useRef(false);
  const latest = useRef(reread);
  latest.current = reread;
  useEffect(() => {
    if (!pending || done.current) return;
    const controller = new AbortController();
    const timer = setTimeout(() => { done.current = true; latest.current(controller.signal); }, REREAD_AFTER_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [pending]);
}
