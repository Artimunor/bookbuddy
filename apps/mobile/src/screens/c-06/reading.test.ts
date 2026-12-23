import { expect, test } from "bun:test";
import { changeReadings, decisionPayload, hasPendingTranslation, quoteReadings } from "./reading";

type QuoteInput = Parameters<typeof quoteReadings>[0];
type ChangeInput = Parameters<typeof changeReadings>[0];

const noAid = { status: "original_only" } as const;
const reviewedAid = { status: "ready", ref: "reading_artifact" as never, locale: "en", scope: "Reviewed scope", exclusions: "", items: [{ lineNo: 1, label: "Reviewed labour" }], termsText: null } as const;
const machine = { status: "ready", language: "de", scope: "Maschinen-Umfang", exclusions: null, items: [{ lineNo: 1, label: "Arbeit" }], } as const;

const quote = (parts: Partial<QuoteInput>): QuoteInput => ({ readingAid: noAid, ...parts });

test("a quote with no translation reads as its original everywhere", () => {
  const readings = quoteReadings(quote({}));
  for (const reading of [readings.scope, readings.exclusions, readings.terms, readings.consent, readings.item(1)]) expect(reading).toEqual({ kind: "original" });
  expect(readings.machineItemsLanguage([1])).toBeNull();
  expect(quoteReadings(quote({ translation: null, termsTranslation: null })).scope).toEqual({ kind: "original" });
});

test("machine text is labelled as machine and carries its own language", () => {
  const readings = quoteReadings(quote({ translation: machine }));
  expect(readings.scope).toEqual({ kind: "translated", origin: "machine", language: "de", text: "Maschinen-Umfang" });
  expect(readings.machineItemsLanguage([1, 2])).toBe("de");
});

test("a reviewed aid wins over machine text, field by field", () => {
  const readings = quoteReadings(quote({ readingAid: reviewedAid, translation: { ...machine, exclusions: "Maschinen-Ausschluss" } }));
  expect(readings.scope).toEqual({ kind: "translated", origin: "reviewed", language: "en", text: "Reviewed scope" });
  expect(readings.item(1)).toMatchObject({ origin: "reviewed", text: "Reviewed labour" });
  // The reviewed exclusions are empty, so machine text may fill that field only.
  expect(readings.exclusions).toMatchObject({ origin: "machine", text: "Maschinen-Ausschluss" });
  expect(readings.machineItemsLanguage([1])).toBeNull();
});

test("pending and unavailable translations keep the original and say why", () => {
  expect(quoteReadings(quote({ translation: { status: "pending" } })).scope).toEqual({ kind: "pending" });
  expect(quoteReadings(quote({ translation: { status: "unavailable" } })).scope).toEqual({ kind: "unavailable" });
  expect(quoteReadings(quote({ termsTranslation: { status: "pending" } })).consent).toEqual({ kind: "pending" });
});

test("a pending reviewed aid does not hide ready machine text, but outranks an unavailable one", () => {
  expect(quoteReadings(quote({ readingAid: { status: "pending" }, translation: machine })).scope).toMatchObject({ origin: "machine" });
  expect(quoteReadings(quote({ readingAid: { status: "pending" }, translation: { status: "unavailable" } })).scope).toEqual({ kind: "pending" });
});

test("a partly translated quote shows the refused field as unavailable and a line the provider omitted as unavailable", () => {
  const readings = quoteReadings(quote({ translation: machine }));
  expect(readings.scope.kind).toBe("translated");
  expect(readings.exclusions).toEqual({ kind: "unavailable" });
  expect(readings.item(2)).toEqual({ kind: "unavailable" });
});

test("consent is translated only from machine terms text", () => {
  const readings = quoteReadings(quote({ readingAid: reviewedAid, termsTranslation: { status: "ready", language: "de", text: null, consent: "Ich stimme zu." } }));
  expect(readings.consent).toEqual({ kind: "translated", origin: "machine", language: "de", text: "Ich stimme zu." });
  expect(readings.terms).toEqual({ kind: "unavailable" });
});

const change = (parts: Partial<ChangeInput>): ChangeInput => ({ readingAid: noAid, approvedBase: { readingAid: noAid } as ChangeInput["approvedBase"], ...parts });
const machineChange = { status: "ready", language: "en", text: "Also replace the track.", timing: null, affectedItems: "Track on hold.", items: [] } as const;

test("change lines stay quiet while the change text is pending or unavailable", () => {
  for (const translation of [{ status: "pending" }, { status: "unavailable" }] as const) {
    const readings = changeReadings(change({ translation }));
    expect(readings.text.kind).toBe(translation.status);
    expect(readings.timing).toEqual({ kind: "original" });
    expect(readings.affectedItems).toEqual({ kind: "original" });
  }
});

test("a translated change reports a refused line as unavailable and translates the rest", () => {
  const readings = changeReadings(change({ translation: machineChange }));
  expect(readings.text).toMatchObject({ origin: "machine", text: "Also replace the track." });
  expect(readings.timing).toEqual({ kind: "unavailable" });
  expect(readings.affectedItems).toMatchObject({ origin: "machine", text: "Track on hold." });
});

test("the approved base translates from its own machine text", () => {
  const readings = changeReadings(change({ approvedBase: { readingAid: noAid, translation: machine } as ChangeInput["approvedBase"] }));
  expect(readings.base).toMatchObject({ origin: "machine", language: "de" });
});

test("only a reviewed aid yields a reading reference in a decision", () => {
  const terms = { hash: "terms_hash" };
  expect(decisionPayload({ terms, readingAid: noAid })).toEqual({ termsHash: "terms_hash" });
  expect(decisionPayload({ terms, readingAid: { status: "pending" } })).toEqual({ termsHash: "terms_hash" });
  expect(decisionPayload({ terms, readingAid: reviewedAid })).toEqual({ termsHash: "terms_hash", readingArtifactRef: "reading_artifact" });
});

test("a re-read is wanted only while some translation is pending", () => {
  expect(hasPendingTranslation(null)).toBe(false);
  expect(hasPendingTranslation({})).toBe(false);
  expect(hasPendingTranslation({ translation: machine, termsTranslation: { status: "unavailable" } })).toBe(false);
  expect(hasPendingTranslation({ translation: machine, termsTranslation: { status: "pending" } })).toBe(true);
  expect(hasPendingTranslation({ translation: machine, approvedBase: { translation: { status: "pending" } } })).toBe(true);
});
