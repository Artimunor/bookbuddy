import type { UnreadMessages } from "@plannearby/api-contract";
import { at } from "../access/policy";
import { chatNoticeKind, threadLinkKind } from "../chat/links";

export interface UnreadCounts extends UnreadMessages { notices: number }

// Reading a thread moves its saved position and leaves its notices' own read_at untouched, so a chat notice is also
// read once that position reaches its entry.
export const chatNoticeRead = (n: string) => `(${n}.kind = '${chatNoticeKind}' AND EXISTS (
  SELECT 1 FROM chat_entries entry JOIN thread_reads reached ON reached.thread_id = entry.thread_id
    AND reached.context_id = ${n}.context_id AND reached.position >= entry.position
  WHERE entry.id = substr(${n}.event_key, ${chatNoticeKind.length + 2})))`;

// Marking a chat notice read does not read its thread, so only `notices` honours read_at.
// The join order and named index keep the scan to the scope's unexpired links; the planner would otherwise read the
// whole notice history once per link.
export const unreadCounts = (context: string) => `(SELECT json_object(
    'notices', count(*) FILTER (WHERE n.read_at IS NULL),
    'jobs', count(DISTINCT thread.id) FILTER (WHERE thread.audience <> 'session'),
    'sessions', count(DISTINCT thread.id) FILTER (WHERE thread.audience = 'session'))
  FROM link_targets l CROSS JOIN notifications n INDEXED BY notifications_link_token ON n.link_token = l.token AND n.context_id = l.required_scope
  LEFT JOIN chat_threads thread ON n.kind = '${chatNoticeKind}' AND l.kind = '${threadLinkKind}' AND thread.id = l.resource_id
  WHERE l.required_scope = ${context} AND l.expires_at > ${at} AND NOT ${chatNoticeRead("n")})`;
