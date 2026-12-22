import type { CompletionProjection } from "@plannearby/api-contract";

type ForemanCompletion = Extract<CompletionProjection, { audience: "foreman" }>;
export type Submission = NonNullable<ForemanCompletion["submission"]>;
export type PriorItem = Submission["items"][number];
type ScopeRef = PriorItem["scope"];

// `kept` holds attachments already linked to the returned completion's line. The submit command accepts those
// without a new upload only while `expectedCompletionId` is that completion and the line is the same.
export type DraftItem = { outcome: string; note: string; alternative: string; photoStage?: string; kept?: string[] };
export type Draft = { items: { [key: string]: DraftItem }; billReference?: string; billAmount?: string };

export function refKey(ref: ScopeRef): string {
  return ref.kind === "quote" ? `q:${ref.quoteVersionId}:${ref.lineNo}` : `c:${ref.changeVersionId}:${ref.lineNo}`;
}

function isEmpty(draft: Draft | null | undefined): boolean {
  if (!draft) return true;
  if (draft.billReference?.trim() || draft.billAmount?.trim()) return false;
  return Object.values(draft.items).every(item => !item.outcome && !item.note.trim() && !item.photoStage && !item.kept?.length);
}

/** Fills only what the foreman's own response carries. Unavailable photos are left out, and `alternative` has no source. */
export function prefillFrom(submission: Submission): Draft {
  const items: Draft["items"] = {};
  for (const item of submission.items) {
    const kept = item.photos.filter(photo => photo.availability === "available").map(photo => photo.attachmentId);
    items[refKey(item.scope)] = {
      outcome: item.outcome, alternative: "", note: item.outcome === "done" ? item.result.original.text : item.reason.original.text,
      ...(item.outcome === "done" && kept.length > 0 && { kept }),
    };
  }
  return {
    items,
    ...(submission.billReference && { billReference: submission.billReference }),
    ...(submission.billAmountMinor !== null && { billAmount: (submission.billAmountMinor / 100).toFixed(2) }),
  };
}

/** A draft the foreman already saved or started typing always wins; null means leave the form as it is. */
export function prefillIfNoDraft(saved: Draft | null | undefined, current: Draft, submission: Submission): Draft | null {
  return isEmpty(saved) && isEmpty(current) ? prefillFrom(submission) : null;
}

/** Only photos the returned completion still shows as available can be sent again; a stale id would be rejected. */
export function keptPhotos(submission: Submission | null, ref: ScopeRef, kept: readonly string[] | undefined) {
  if (submission?.state !== "returned" || !kept?.length) return { item: null, photos: [] as PriorItem["photos"] };
  const key = refKey(ref);
  const item = submission.items.find(prior => refKey(prior.scope) === key) ?? null;
  return { item, photos: item ? item.photos.filter(photo => photo.availability === "available" && kept.includes(photo.attachmentId)) : [] };
}
