import { Glyph, TwinText } from "../../ui";
import type { T } from "../now/common";
import { languageLabel } from "../time";
import { twinReading, type FieldReading, type Passage, type ReadingLabels } from "./reading";

// When every translation on the page is machine text in one language, one note above it all replaces a label on each.
export function onlyMachineLanguage(views: readonly FieldReading[]): string | null {
  let language: string | null = null;
  for (const view of views) {
    if (view.kind === "reviewed" || (view.kind === "machine" && language !== null && view.passage.lang !== language)) return null;
    if (view.kind === "machine") language = view.passage.lang;
  }
  return language;
}

export function MachineNote({ t, locale, language }: { t: T; locale: string; language: string }) {
  return <p className="decision-note"><Glyph name="info" />{t("web.portal.work.machineNote", { language: languageLabel(language, locale) })}</p>;
}

/** Text a person agrees to: the reader's language leads, the binding original stays in view beside it. */
export function AgreedText({ original, view, labels, noted }: { original: Passage; view: FieldReading; labels: ReadingLabels; noted: boolean }) {
  const reading = twinReading(view, labels, original.lang);
  return <div className="bb-twin-card decision-text">
    <TwinText originalShown original={original} reading={noted && view.kind === "machine" && reading.state === "translated"
      ? { state: "translated", passage: reading.passage, originalLabel: reading.originalLabel } : reading} />
  </div>;
}
