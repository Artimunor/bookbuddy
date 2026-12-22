import { expect, test } from "bun:test";
import { keptPhotos, prefillFrom, prefillIfNoDraft, type Draft, type Submission } from "./prefill";

const text = (value: string) => ({ original: { language: "es", text: value }, reading: null });
const photo = (attachmentId: string, availability = "available") => ({ attachmentId, availability, capturedAt: null, caption: null });
const quote = (lineNo: number) => ({ kind: "quote", quoteVersionId: "quote", lineNo });
const submission = (state = "returned", billReference: string | null = "RR-0412", billAmountMinor: number | null = 24050) => ({
  id: "completion", state, billReference, billAmountMinor,
  items: [
    { id: "i1", scope: quote(1), outcome: "done", result: text("Cierra bien"), evidenceAlternative: null, photos: [photo("a"), photo("gone", "unavailable"), photo("b")] },
    { id: "i2", scope: { kind: "change", changeVersionId: "change", lineNo: 1 }, outcome: "not_done", reason: text("Sin acceso"), photos: [photo("c")] },
  ],
}) as unknown as Submission;

test("the form is prefilled from the returned completion", () => {
  expect(prefillFrom(submission())).toEqual({
    items: {
      "q:quote:1": { outcome: "done", note: "Cierra bien", alternative: "", kept: ["a", "b"] },
      "c:change:1": { outcome: "not_done", note: "Sin acceso", alternative: "" },
    },
    billReference: "RR-0412", billAmount: "240.50",
  });
});

test("a bill the foreman did not enter stays empty", () => {
  const draft = prefillFrom(submission("returned", null, null));
  expect(draft.billReference).toBeUndefined();
  expect(draft.billAmount).toBeUndefined();
});

test("a saved or started draft wins over the prefill", () => {
  const empty: Draft = { items: {} };
  const typed: Draft = { items: { "q:quote:1": { outcome: "", note: "half a note", alternative: "" } } };
  expect(prefillIfNoDraft(typed, empty, submission())).toBeNull();
  expect(prefillIfNoDraft(null, typed, submission())).toBeNull();
  expect(prefillIfNoDraft({ items: {}, billReference: "X" }, empty, submission())).toBeNull();
  expect(prefillIfNoDraft(null, empty, submission())).not.toBeNull();
  expect(prefillIfNoDraft({ items: { "q:quote:1": { outcome: "", note: "  ", alternative: "" } } }, empty, submission())).not.toBeNull();
});

test("only available photos of the same line in a returned completion can be sent again", () => {
  const kept = keptPhotos(submission(), quote(1) as never, ["a", "gone", "c"]);
  expect(kept.photos.map(item => item.attachmentId)).toEqual(["a"]);
  expect(keptPhotos(submission("submitted"), quote(1) as never, ["a"]).photos).toEqual([]);
  expect(keptPhotos(submission(), quote(1) as never, undefined).photos).toEqual([]);
});
