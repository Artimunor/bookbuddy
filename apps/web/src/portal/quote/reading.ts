import type { TwinContent } from "../../ui";

export type Passage = { text: string; lang: string };
type Waiting = { status: "original_only" | "pending" | "unavailable" };
export type Channel = { status: "ready"; lang: string; text: string | null | undefined } | Waiting | null | undefined;
export type ItemChannel = { lang: string; items: readonly { lineNo: number; label: string }[] } | null | undefined;

export type FieldReading =
  | { kind: "original" }
  | { kind: "reviewed" | "machine"; passage: Passage }
  | { kind: "pending" | "unavailable" };

// A reviewed reading aid is held by a named reviewer; machine text never is, so it must not be treated as one.
export function reviewedChannel<R extends { status: "ready"; locale: string }>(aid: R | Waiting | null | undefined, text: (ready: R) => string | null | undefined): Channel {
  if (!aid) return null;
  return aid.status === "ready" ? { status: "ready", lang: aid.locale, text: text(aid) } : aid;
}

export function machineChannel<R extends { status: "ready"; language: string }>(translation: R | { status: "pending" | "unavailable" } | null | undefined, text: (ready: R) => string | null | undefined): Channel {
  if (!translation) return null;
  return translation.status === "ready" ? { status: "ready", lang: translation.language, text: text(translation) } : translation;
}

// A ready machine translation with no text for this field means that field was rejected or skipped:
// the original stands alone and says so, rather than looking as if nobody tried.
export function fieldReading(reviewed: Channel, machine: Channel): FieldReading {
  if (reviewed?.status === "ready" && reviewed.text) return { kind: "reviewed", passage: { text: reviewed.text, lang: reviewed.lang } };
  if (machine?.status === "ready" && machine.text) return { kind: "machine", passage: { text: machine.text, lang: machine.lang } };
  if (reviewed?.status === "pending" || machine?.status === "pending") return { kind: "pending" };
  if (reviewed?.status === "unavailable" || machine?.status === "unavailable" || machine?.status === "ready") return { kind: "unavailable" };
  return { kind: "original" };
}

export function lineReading(lineNo: number, reviewed: ItemChannel, machine: ItemChannel): Extract<FieldReading, { kind: "original" | "reviewed" | "machine" }> {
  const reviewedLabel = reviewed ? reviewed.items.find((item) => item.lineNo === lineNo)?.label : undefined;
  if (reviewed && reviewedLabel) return { kind: "reviewed", passage: { text: reviewedLabel, lang: reviewed.lang } };
  const machineLabel = machine ? machine.items.find((item) => item.lineNo === lineNo)?.label : undefined;
  if (machine && machineLabel) return { kind: "machine", passage: { text: machineLabel, lang: machine.lang } };
  return { kind: "original" };
}

// Each label names its language, so a reader sees the same wording on web and mobile.
export type ReadingLabels = {
  translation: (language: string) => string;
  original: (language: string) => string;
  binding: (language: string) => string;
  machine: (language: string) => string;
  pending: string;
  unavailable: string;
};

export function twinReading(view: FieldReading, labels: ReadingLabels, originalLanguage: string): TwinContent["reading"] {
  switch (view.kind) {
    case "original": return { state: "original" };
    case "reviewed": return { state: "translated", passage: view.passage, originalLabel: labels.original(originalLanguage), translationLabel: labels.translation(view.passage.lang) };
    case "machine": return { state: "translated", passage: view.passage, originalLabel: labels.binding(originalLanguage), translationLabel: labels.machine(view.passage.lang) };
    case "pending": return { state: "pending", label: labels.pending };
    case "unavailable": return { state: "unavailable", label: labels.unavailable };
  }
}

export function anyTranslationPending(...translations: readonly ({ status: string } | null | undefined)[]): boolean {
  return translations.some((translation) => translation?.status === "pending");
}
