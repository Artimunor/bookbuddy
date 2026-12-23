import { attachmentIdSchema, idSchema, localeTagSchema } from "@plannearby/api-contract";
import { looksLikeAccessCode } from "@plannearby/domain";

// One draft per tab, kept in sessionStorage so a reload continues it but a closed tab, a sign-out
// or another account never sees it. Scope handling mirrors pending-storage: a scope that differs
// from the stored one erases the draft before anything can read it.
const storageKey = "plannearby.request-draft.v1";
const scopePattern = /^[A-Za-z0-9_-]{1,256}:[A-Za-z0-9_-]{0,256}$/;
// Uploaded media is staged for seven days; leave a day for the person to finish and send.
export const mediaLifetime = 6 * 86_400_000;
const arrangements = ["nobody", "requester", "someone_else"] as const;
let scope: string | null = null;
let generation = 0;

export type DraftMedia = { id: string; kind: "photo" | "voice" };
export type RequestDraft = {
  text: string;
  // "" is not chosen yet, which also covers drafts saved before the field existed.
  language: string;
  placeId: string | null;
  arrangement: (typeof arrangements)[number];
  contact: string;
  note: string;
  media: DraftMedia[];
  mediaStage: string;
};
type StoredRecord = RequestDraft & { scope: string; mediaSince: number | null };
export type DraftKey = { scope: string; generation: number };

export const draftHasContent = (draft: Pick<RequestDraft, "text" | "placeId" | "contact" | "note" | "media">) =>
  draft.text.trim() !== "" || draft.placeId !== null || draft.contact.trim() !== "" || draft.note.trim() !== "" || draft.media.length > 0;

function parse(raw: string | null): unknown {
  try { return raw === null ? null : JSON.parse(raw); } catch { return null; }
}
function storedScope(): string | null {
  const value = parse(sessionStorage.getItem(storageKey));
  return value && typeof value === "object" && "scope" in value && typeof value.scope === "string" ? value.scope : null;
}
function erase() {
  try { sessionStorage.removeItem(storageKey); } catch { /* Storage may be disabled; there is nothing to keep. */ }
}

/** Keeps the stored draft only while it belongs to the scope that just became active. */
export function activateRequestDraft(next: string | null) {
  if (next === null || next !== scope) generation++;
  scope = next !== null && scopePattern.test(next) ? next : null;
  try {
    if (sessionStorage.getItem(storageKey) !== null && (scope === null || storedScope() !== scope)) sessionStorage.removeItem(storageKey);
  } catch { /* Storage may be disabled. */ }
}

/** A reload re-reads the session; the draft stays until the next scope is known. */
export function suspendRequestDraft() {
  generation++;
  scope = null;
}

export function clearRequestDraftForSession(sessionId: string) {
  try {
    if (storedScope()?.startsWith(`${sessionId}:`)) sessionStorage.removeItem(storageKey);
  } catch { /* Storage may be disabled. */ }
  if (scope?.startsWith(`${sessionId}:`)) activateRequestDraft(null);
}

export function requestDraftKey(identity: string | null): DraftKey | null {
  return identity !== null && identity === scope ? { scope: identity, generation } : null;
}
const isCurrent = (key: DraftKey) => key.generation === generation && key.scope === scope;

function text(value: unknown, max: number) { return typeof value === "string" && value.length <= max ? value : ""; }

function record(value: unknown): StoredRecord | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.scope !== "string") return null;
  const place = idSchema.safeParse(v.placeId);
  const media: DraftMedia[] = [];
  if (Array.isArray(v.media)) for (const item of v.media) {
    const id = item && typeof item === "object" ? attachmentIdSchema.safeParse((item as Record<string, unknown>).id) : null;
    const kind = (item as Record<string, unknown> | null)?.kind;
    if (id?.success && (kind === "photo" || kind === "voice") && media.length < 10) media.push({ id: id.data, kind });
  }
  const stage = idSchema.safeParse(v.mediaStage);
  const language = localeTagSchema.safeParse(v.language);
  return {
    scope: v.scope,
    text: text(v.text, 16_000),
    language: language.success ? language.data : "",
    placeId: place.success ? place.data : null,
    arrangement: arrangements.find(option => option === v.arrangement) ?? "requester",
    contact: text(v.contact, 100),
    // A code that slipped in is never restored, whatever wrote it.
    note: looksLikeAccessCode(text(v.note, 500)) ? "" : text(v.note, 500),
    media,
    mediaStage: stage.success ? stage.data : crypto.randomUUID(),
    mediaSince: typeof v.mediaSince === "number" && Number.isFinite(v.mediaSince) ? v.mediaSince : null,
  };
}

/** Returns the saved draft for the key's scope, or null when none exists, it is unreadable or it is empty. */
export function readRequestDraft(key: DraftKey, now: number): RequestDraft | null {
  if (!isCurrent(key)) return null;
  try {
    const saved = record(parse(sessionStorage.getItem(storageKey)));
    if (!saved || saved.scope !== key.scope) return null;
    const { scope: _scope, mediaSince, ...draft } = saved;
    // Without a start time the media's age is unknown, so it is treated as expired.
    if (draft.media.length && (mediaSince === null || now - mediaSince > mediaLifetime)) {
      draft.media = [];
      draft.mediaStage = crypto.randomUUID();
    }
    return draftHasContent(draft) ? draft : null;
  } catch { return null; }
}

/** Never throws: a full or unavailable store only means the draft does not survive a reload. */
export function saveRequestDraft(key: DraftKey, draft: RequestDraft, now: number): boolean {
  if (!isCurrent(key)) return false;
  try {
    if (!draftHasContent(draft)) { sessionStorage.removeItem(storageKey); return true; }
    const previous = record(parse(sessionStorage.getItem(storageKey)));
    const mediaSince = !draft.media.length ? null : previous?.scope === key.scope && previous.mediaSince !== null && previous.media.length ? previous.mediaSince : now;
    const saved: StoredRecord = {
      ...draft, scope: key.scope, mediaSince,
      // An access code is never written down, even to this tab's own storage.
      note: looksLikeAccessCode(draft.note) ? "" : draft.note,
    };
    sessionStorage.setItem(storageKey, JSON.stringify(saved));
    return true;
  } catch {
    // A failed write must not leave an older version behind to be restored as if it were current.
    erase();
    return false;
  }
}

export function clearRequestDraft(key: DraftKey) {
  if (isCurrent(key)) erase();
}
