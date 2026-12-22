import { idSchema, notificationItemSchema, notificationSchema, timestampSchema } from "@plannearby/api-contract";
import type { NotificationProjection } from "@plannearby/api-contract";
import type { CommandStatement } from "../../db/commit";
import { exists } from "../../db/subquery";
import { accessClock } from "../access/policy";
import type { SessionAccess } from "../auth/session";
import { threadLinkKind } from "../chat/links";
import type { SyncProjectionReader } from "../sync/registry";
import { inboxNoticeAllowed, noticeLink, scopedNoticeReader } from "./policy";
import { chatNoticeRead } from "./unread";

const pageSize = 50;
const visible = exists(`SELECT 1 FROM link_targets l WHERE ${noticeLink} AND (${inboxNoticeAllowed})`);

export const notificationSyncProjection: SyncProjectionReader = {
  kind: "notification",
  schema: notificationSchema,
  // The snapshot keyset is recipient-scoped; only the bounded page is tested
  // and serialized. This keeps unrelated projection statements below D1's SQL limit.
  snapshotIds: () => ({ sql: `SELECT n.id AS resource_id FROM snapshot_scope s
    CROSS JOIN notifications n ON n.context_id = s.context_id AND n.id > s.after_id
    JOIN link_targets l ON l.token = n.link_token AND l.required_scope = s.context_id AND l.expires_at > (SELECT at FROM clock)` }),
  project: () => ({ sql: `WITH ${scopedNoticeReader("live_scope")}
    SELECT n.id AS resource_id, json_object(
      'id', n.id, 'kind', n.kind, 'linkToken', n.link_token, 'createdAt', n.created_at, 'readAt', n.read_at) AS value
    FROM projection_keys k JOIN notifications n ON n.id = k.resource_id
    JOIN notice_scope scope ON scope.context_id = n.context_id WHERE k.kind = 'notification' AND ${visible}` }),
};

interface NotificationCursor { createdAt: number; id: string }
export function notificationCursor(cursor: string): NotificationCursor | null {
  const [created, id, extra] = cursor.split("~");
  if (extra !== undefined || created === undefined || !/^-?\d+$/.test(created)) return null;
  const createdAt = timestampSchema.safeParse(Number(created));
  const parsedId = idSchema.safeParse(id);
  return createdAt.success && parsedId.success ? { createdAt: createdAt.data, id: parsedId.data } : null;
}

// The job behind a notice's link. Offers and invitations are absent because their recipient holds no job yet, and a
// session thread has no job.
const linkedJobId = `CASE
  WHEN l.kind = 'job_update' THEN l.resource_id
  WHEN l.kind = '${threadLinkKind}' THEN (SELECT job_id FROM chat_threads WHERE id = l.resource_id)
  WHEN l.kind = 'visit_live' THEN (SELECT job_id FROM visits WHERE id = l.resource_id)
  WHEN l.kind = 'quote_ready' THEN (SELECT job_id FROM quote_versions WHERE id = l.resource_id)
  WHEN l.kind = 'shift' THEN (SELECT v.job_id FROM shifts sh JOIN visits v ON v.id = sh.visit_id WHERE sh.id = l.resource_id)
  WHEN l.kind = 'cover' THEN (SELECT v.job_id FROM cover_gaps g JOIN shift_slots slot ON slot.id = g.slot_id
    JOIN shifts sh ON sh.id = slot.shift_id JOIN visits v ON v.id = sh.visit_id WHERE g.id = l.resource_id)
  WHEN l.kind IN ('bill_issued', 'bill_paid', 'bill_due', 'bill_checking', 'bill_collection_deferred', 'bill_collection_released')
    THEN (SELECT job_id FROM bills WHERE id = l.resource_id)
  WHEN l.kind IN ('completion_ready', 'sign_off_reminder', 'sign_off_follow_up') THEN (SELECT job_id FROM completions WHERE id = l.resource_id)
  WHEN l.kind IN ('case_opened', 'case_updated', 'case_provider_packet', 'case_acknowledgement_due', 'case_update_due')
    THEN (SELECT job_id FROM problem_cases WHERE id = l.resource_id) END`;
// A provider packet opens a case that names its job by reference only.
const subject = `(SELECT json_object('jobId', j.id, 'reference', j.reference,
    'title', CASE WHEN page.kind <> 'case_provider_packet' THEN nullif(j.trade, '') END)
  FROM link_targets l JOIN jobs j ON j.id = ${linkedJobId} WHERE l.token = page.linkToken)`;

export function readNotifications(access: SessionAccess, now: number, cursor: NotificationCursor | null, withSubject: boolean): CommandStatement {
  const clock = accessClock(access, now);
  const page = `SELECT scope.context_id, n.id, n.kind, n.link_token AS linkToken, n.created_at AS createdAt,
        coalesce(n.read_at, CASE WHEN ${chatNoticeRead("n")} THEN n.created_at END) AS readAt
      FROM acting_session a LEFT JOIN notice_scope scope ON scope.account_id = a.account_id
      LEFT JOIN notifications n ON n.context_id = scope.context_id${cursor ? " AND (n.created_at, n.id) < (?, ?)" : ""}
        AND ${visible}
      ORDER BY n.created_at DESC, n.id DESC LIMIT ${pageSize + 1}`;
  return {
    sql: `${clock.sql}, ${scopedNoticeReader("live_scope")}
      ${withSubject ? `SELECT page.*, ${subject} AS subject FROM (${page}) page ORDER BY page.createdAt DESC, page.id DESC` : page}`,
    params: [...clock.params, ...cursor ? [cursor.createdAt, cursor.id] : []],
  };
}

export function decodeNotifications(rows: readonly unknown[]): {
  items: NotificationProjection[]; page: { cursor: string | null; hasMore: boolean };
} | "UNAUTHENTICATED" | "NOT_FOUND" {
  const inbox = rows as ({ context_id: string | null; id: string | null } & Record<string, unknown>)[];
  const first = inbox[0];
  if (!first) return "UNAUTHENTICATED";
  if (!first.context_id) return "NOT_FOUND";
  const hasMore = inbox.length > pageSize;
  const items = first.id === null ? [] : inbox.slice(0, pageSize).map(({ context_id: _scope, subject, ...row }) =>
    subject === undefined ? notificationSchema.parse(row)
      : notificationItemSchema.parse({ ...row, subject: subject === null ? null : JSON.parse(subject as string) }));
  const last = items.at(-1);
  return { items, page: { cursor: hasMore && last ? `${last.createdAt}~${last.id}` : null, hasMore } };
}
