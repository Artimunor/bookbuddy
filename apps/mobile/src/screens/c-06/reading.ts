import type { ChangeVersion, QuoteVersion } from "@plannearby/api-contract";

type ReviewedAid = { status: "ready"; locale: string } | { status: "original_only" | "pending" | "unavailable" };
type MachineText = { status: "ready"; language: string } | { status: "pending" | "unavailable" };
type Ready<T> = Extract<T, { status: "ready" }>;

export type Reading =
  | { kind: "original" }
  | { kind: "pending" }
  | { kind: "unavailable" }
  | { kind: "translated"; origin: "reviewed" | "machine"; language: string; text: string };

/**
 * Decides what a reader sees for one field. A reviewed reading aid wins over machine text; machine text only
 * stands in where no reviewed text exists. A ready machine translation that lacks this field means the field
 * was refused, so it shows its original as unavailable rather than silently looking untranslated.
 */
export function readingOf<A extends ReviewedAid, M extends MachineText>(
  aid: A, fromAid: (aid: Ready<A>) => string | null | undefined,
  machine: M | null | undefined, fromMachine: (machine: Ready<M>) => string | null | undefined,
): Reading {
  if (aid.status === "ready") {
    const text = fromAid(aid as Ready<A>);
    if (text) return { kind: "translated", origin: "reviewed", language: aid.locale, text };
  }
  if (machine?.status === "ready") {
    const text = fromMachine(machine as Ready<M>);
    if (text) return { kind: "translated", origin: "machine", language: machine.language, text };
  }
  if (aid.status === "pending" || machine?.status === "pending") return { kind: "pending" };
  if (aid.status === "unavailable" || machine?.status === "unavailable" || machine?.status === "ready") return { kind: "unavailable" };
  return { kind: "original" };
}

type CustomerQuote = Extract<QuoteVersion, { audience: "customer" }>;
type CustomerChange = Extract<ChangeVersion, { audience: "customer" }>;

export function quoteReadings(q: Pick<CustomerQuote, "readingAid" | "translation" | "termsTranslation">) {
  const item = (lineNo: number) => readingOf(q.readingAid, aid => aid.items.find(row => row.lineNo === lineNo)?.label,
    q.translation, text => text.items.find(row => row.lineNo === lineNo)?.label);
  return {
    scope: readingOf(q.readingAid, aid => aid.scope, q.translation, text => text.scope),
    exclusions: readingOf(q.readingAid, aid => aid.exclusions, q.translation, text => text.exclusions),
    terms: readingOf(q.readingAid, aid => aid.termsText, q.termsTranslation, text => text.text),
    // A reviewed aid carries no consent text, so only machine text can stand beside the original here.
    consent: readingOf(q.readingAid, () => undefined, q.termsTranslation, text => text.consent),
    item,
    // Names the language of unreviewed line labels once per card instead of on every row.
    machineItemsLanguage: (lineNos: readonly number[]) => q.translation?.status === "ready"
      && lineNos.some(lineNo => { const reading = item(lineNo); return reading.kind === "translated" && reading.origin === "machine"; })
      ? q.translation.language : null,
  };
}

export function changeReadings(c: Pick<CustomerChange, "readingAid" | "translation" | "termsTranslation" | "approvedBase">) {
  const text = readingOf(c.readingAid, aid => aid.text, c.translation, machine => machine.text);
  // The change text already says pending or unavailable once; the lines under it only say so when that text is translated.
  const line = (reading: Reading): Reading => text.kind === "translated" || reading.kind === "translated" ? reading : { kind: "original" };
  return {
    base: quoteReadings(c.approvedBase).scope,
    text,
    timing: line(readingOf(c.readingAid, aid => aid.timing, c.translation, machine => machine.timing)),
    affectedItems: line(readingOf(c.readingAid, aid => aid.affectedItems, c.translation, machine => machine.affectedItems)),
    consent: readingOf(c.readingAid, () => undefined, c.termsTranslation, machine => machine.consent),
  };
}

/** Only a reviewed aid is a reading artifact; machine text has no reference, so it can never be cited as one. */
export function decisionPayload(version: Pick<CustomerQuote | CustomerChange, "readingAid"> & { terms: { hash: string } }) {
  return { termsHash: version.terms.hash, ...(version.readingAid.status === "ready" ? { readingArtifactRef: version.readingAid.ref } : {}) };
}

type Translations = { translation?: { status: string } | null; termsTranslation?: { status: string } | null; approvedBase?: { translation?: { status: string } | null } };

/** True while any machine translation on the version is still being produced, so one later re-read is worth making. */
export function hasPendingTranslation(version: Translations | null | undefined) {
  return [version?.translation, version?.termsTranslation, version?.approvedBase?.translation].some(translation => translation?.status === "pending");
}
