import { expect, test } from "bun:test";
import { anyTranslationPending, fieldReading, lineReading, machineChannel, reviewedChannel, twinReading, type ReadingLabels } from "./reading";

const labels: ReadingLabels = {
  translation: (language) => `Translation · ${language}`, original: (language) => `Original · ${language}`, binding: (language) => `Binding original · ${language}`,
  machine: (language) => `Machine · ${language}`, pending: "Pending", unavailable: "Unavailable",
};
const aid = { status: "ready", ref: "ref", locale: "de", scope: "Reviewed scope", exclusions: "", items: [], termsText: null } as const;
const machine = { status: "ready", language: "es", scope: "Alcance", exclusions: null, items: [{ lineNo: 1, label: "Puerta" }] } as const;

test("a reviewed aid wins over machine text, and each field is decided on its own", () => {
  const scope = fieldReading(reviewedChannel(aid, (a) => a.scope), machineChannel(machine, (m) => m.scope));
  expect(scope).toEqual({ kind: "reviewed", passage: { text: "Reviewed scope", lang: "de" } });
  // The aid has no exclusions text, so a machine reading of the same field still shows.
  const exclusions = fieldReading(reviewedChannel(aid, (a) => a.exclusions), machineChannel({ ...machine, exclusions: "Sin pintura" }, (m) => m.exclusions));
  expect(exclusions).toEqual({ kind: "machine", passage: { text: "Sin pintura", lang: "es" } });
});

test("machine text is labelled as machine text beside a binding original", () => {
  const view = fieldReading(null, machineChannel(machine, (m) => m.scope));
  expect(twinReading(view, labels, "en")).toEqual({
    state: "translated", passage: { text: "Alcance", lang: "es" }, originalLabel: "Binding original · en", translationLabel: "Machine · es",
  });
});

test("a partly translated quote shows the omitted field's original as unavailable", () => {
  expect(fieldReading(null, machineChannel(machine, (m) => m.exclusions))).toEqual({ kind: "unavailable" });
});

test("pending, unavailable and no translation each keep the original", () => {
  expect(fieldReading(null, machineChannel({ status: "pending" }, () => "x"))).toEqual({ kind: "pending" });
  expect(fieldReading(null, machineChannel({ status: "unavailable" }, () => "x"))).toEqual({ kind: "unavailable" });
  expect(fieldReading(null, null)).toEqual({ kind: "original" });
  expect(fieldReading({ status: "original_only" }, undefined)).toEqual({ kind: "original" });
  expect(twinReading({ kind: "original" }, labels, "en")).toEqual({ state: "original" });
});

test("a ready reviewed aid with nothing for the field leaves the original alone", () => {
  expect(fieldReading(reviewedChannel(aid, (a) => a.exclusions), null)).toEqual({ kind: "original" });
  expect(fieldReading(reviewedChannel(aid, (a) => a.termsText), { status: "pending" })).toEqual({ kind: "pending" });
});

test("a line label is translated only when its own line was", () => {
  const channel = { lang: "es", items: machine.items };
  expect(lineReading(1, null, channel)).toEqual({ kind: "machine", passage: { text: "Puerta", lang: "es" } });
  expect(lineReading(2, null, channel)).toEqual({ kind: "original" });
  expect(lineReading(1, { lang: "de", items: [{ lineNo: 1, label: "Tür" }] }, channel)).toEqual({ kind: "reviewed", passage: { text: "Tür", lang: "de" } });
  expect(lineReading(1, null, null)).toEqual({ kind: "original" });
});

test("only a pending machine translation asks for the one re-read", () => {
  expect(anyTranslationPending(null, { status: "pending" })).toBe(true);
  expect(anyTranslationPending({ status: "unavailable" }, machine, undefined)).toBe(false);
});
