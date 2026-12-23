import type { AccountHistory, HistoryGroup, SubmitRequest, SyncOp } from "@plannearby/api-contract";
import type { MediaTransfer } from "../media/types";
import { draftExpiresAfter } from "./cache";
import { draftPlaces, legacyRequestMarker, mediaOmittedFromDraft, operationUploads, ownedMediaStages } from "./draft-media";
import type { Rows } from "./executor";
import { decodeTransfer } from "./media-transfers";
import { decodeRemoteSnapshot } from "./remote-cache";
import type { RemoteCacheKind } from "./remote-cache";
import type { DraftValue } from "./repository";
import { drafts, mediaTransfers, outbox, projection, requestReconciliations } from "./schema";

export type HistoryChange =
  /** `membershipIds`: the person's own, in every role. A cached week names its member, not the saved hours in it. */
  | { kind: "deleted"; groups: Partial<Record<HistoryGroup, readonly string[]>>; asOf: number; membershipIds: readonly string[] }
  | { kind: "past_lists" };

export type NeededGroups = { places: boolean; uploads: boolean };
export type NeededIds = Pick<AccountHistory["groups"], keyof NeededGroups>;

type CachedRow = { id: string; value: string };
type CachedKind = "notification" | `read:${RemoteCacheKind}`;
type Affected = Partial<Record<CachedKind, (row: CachedRow) => boolean>>;
const overEverywhereAfter = 12 * 60 * 60_000;

function cachedRead<Kind extends RemoteCacheKind>(kind: Kind, { value }: CachedRow) {
  const saved = JSON.parse(value) as { data: unknown };
  return decodeRemoteSnapshot(kind, saved.data);
}

function affectedRows(change: HistoryChange): Affected {
  if (change.kind === "past_lists") {
    const own = (kind: "home" | "jobs_list") => (row: CachedRow) => {
      const { audience } = cachedRead(kind, row);
      return audience === "customer" || audience === "worker";
    };
    return { "read:home": own("home"), "read:jobs_list": own("jobs_list"), "read:shift_agenda": (row) => cachedRead("shift_agenda", row).segment === "past" };
  }
  const { groups, asOf, membershipIds } = change;
  const affected: Affected = {};
  if (groups.notices?.length) {
    const gone = new Set<string>(groups.notices);
    affected.notification = ({ id }) => gone.has(id);
    affected["read:notification"] = (row) => cachedRead("notification", row).items.some(({ id }) => gone.has(id));
  }
  if (groups.places?.length) {
    // A place that can be deleted has no job, so only the place a page was read for can name it.
    const gone = new Set<unknown>(groups.places);
    const readFor = ({ id }: CachedRow) => (JSON.parse(id) as unknown[]).some((part) => gone.has(part));
    affected["read:jobs_list"] = readFor;
    affected["read:home"] = (row) => {
      const home = cachedRead("home", row);
      return readFor(row) || (home.audience === "customer" && gone.has(home.place?.placeId));
    };
  }
  if (groups.availability?.length) {
    const own = new Set<string>(membershipIds);
    const firstKept = new Date(asOf - overEverywhereAfter).toISOString().slice(0, 10);
    affected["read:crew_availability"] = (row) => {
      const { membershipId, days } = cachedRead("crew_availability", row);
      return own.has(membershipId) && days.some(({ date, preference }) => date < firstKept && preference.kind !== "not_set");
    };
  }
  return affected;
}

/** Null when nothing this phone caches can show the change. */
export function cachedRowRemoval(accountId: string, change: HistoryChange): ((db: Rows) => Promise<void>) | null {
  const affected = affectedRows(change);
  const kinds = Object.keys(affected);
  if (!kinds.length) return null;
  return async (db) => {
    for (const row of await db.select(projection, { account_id: accountId, kind: { op: "in", value: kinds } })) {
      if (!affected[row.kind as CachedKind]?.(row)) continue;
      const { account_id, context_id, kind, id } = row;
      await db.remove(projection, { account_id, context_id, kind, id });
    }
  };
}

/** Which of these groups hold something that an unsent draft, queued work or an unconfirmed request on this phone, in any role, still needs. */
export async function groupsNeeded(db: Pick<Rows, "select">, accountId: string, shown: NeededIds, now: number): Promise<NeededGroups> {
  const places = new Set<unknown>(shown.places), uploads = new Set<unknown>(shown.uploads);
  const needed = { places: false, uploads: false };
  if (!places.size && !uploads.size) return needed;
  const account = { account_id: accountId };
  for (const row of await db.select(outbox, { ...account, status: { op: "in", value: ["queued", "checking"] } })) {
    needed.uploads ||= operationUploads(JSON.parse(row.value) as SyncOp).some((id) => uploads.has(id));
  }
  const ready: { contextId: string; item: MediaTransfer }[] = [];
  for (const row of await db.select(mediaTransfers, { ...account, selected: 1 })) {
    const item = decodeTransfer(row);
    if (item.cancelled || item.terminal) continue;
    const sending = item.state !== "ready";
    // The server takes a request's files only for a place it knows.
    if (sending && item.caller === "request") needed.places ||= places.has(item.parentScopeId);
    if (!uploads.has(item.attachmentId)) continue;
    // A progress photo joins its draft only when the photos screen is next open.
    if (sending || (item.caller === "progress" && now < row.created_at + draftExpiresAfter)) needed.uploads = true;
    else ready.push({ contextId: row.context_id, item });
  }
  function read(row: { context_id: string; key: string }, value: DraftValue) {
    needed.places ||= draftPlaces(row.key, value).some((id) => places.has(id));
    const owned = ownedMediaStages(row.key, value);
    const omitted = mediaOmittedFromDraft(value);
    needed.uploads ||= !!owned && ready.some(({ contextId, item }) => contextId === row.context_id && item.caller === owned.caller
      && owned.stages.includes(item.stageId) && !omitted.includes(item.attachmentId));
  }
  for (const row of await db.select(requestReconciliations, account)) {
    const sent = row.body === null ? null : (JSON.parse(row.body) as SubmitRequest).payload;
    needed.places ||= places.has(sent?.placeId);
    needed.uploads ||= !!sent?.attachmentIds?.some((id) => uploads.has(id));
    read(row, JSON.parse(row.value) as DraftValue);
  }
  for (const row of await db.select(drafts, account)) {
    const value = JSON.parse(row.value) as DraftValue;
    if (now < row.updated_at + draftExpiresAfter || (row.key.startsWith("request:") && legacyRequestMarker(value))) read(row, value);
  }
  return needed;
}
