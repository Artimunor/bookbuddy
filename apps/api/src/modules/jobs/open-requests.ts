import type { CommandStatement } from "../../db/commit";
import { attachmentHasLink } from "../media/policy";
import { foremanScope } from "./handoff-policy";

export const offeredNotice = "job_request_offered";
export const claimedNotice = "job_request_claimed";

// The default foreman of an approved business is its only claim seat. The offer audience, the claim
// authority and every pre-claim read use this one definition.
export function claimSeat(condition: string, select?: string): string {
  return foremanScope(`EXISTS (SELECT 1 FROM businesses b WHERE b.id = m.business_id AND b.state = 'approved'
    AND b.default_foreman_id = m.id) AND (${condition})`, select);
}

// `scope` yields context_id and role. A request follows its place: it is hidden while the place is not active.
// The seat test references only the scope, so it runs once, before the scan of open requests.
export function openRequestIds(scope: string, filter: string): string {
  return `SELECT o.id AS resource_id, o.submitted_at FROM ${scope} s CROSS JOIN open_requests o
    JOIN places p ON p.id = o.place_id AND p.state = 'active'
    WHERE s.role = 'foreman' AND EXISTS (${claimSeat("c.id = s.context_id")}) AND (${filter})`;
}

// Offer notices are read so pending pushes stop; released files are left to the retention sweep
// unless another record still links them. Machine translations have no foreign key, so only this deletes them.
function withdrawn(requests: CommandStatement, guard: CommandStatement, now: number): CommandStatement[] {
  const ids = requests.params ?? [], fence = guard.params ?? [];
  return [
    { sql: `UPDATE notifications SET read_at = ? WHERE read_at IS NULL
      AND event_key IN (SELECT '${offeredNotice}:' || id FROM (${requests.sql})) AND ${guard.sql}`, params: [now, ...ids, ...fence] },
    { sql: `UPDATE attachments SET delete_after = ? WHERE id IN (
        SELECT attachment_id FROM open_request_attachments WHERE request_id IN (${requests.sql}))
      AND NOT ${attachmentHasLink("attachments.id", requests.sql)} AND ${guard.sql}`, params: [now, ...ids, ...ids, ...fence] },
    { sql: `DELETE FROM open_request_attachments WHERE request_id IN (${requests.sql}) AND ${guard.sql}`, params: [...ids, ...fence] },
    { sql: `DELETE FROM document_translations WHERE subject_kind = 'request' AND subject_id IN (${requests.sql}) AND ${guard.sql}`,
      params: [...ids, ...fence] },
    { sql: `DELETE FROM open_requests WHERE id IN (${requests.sql}) AND ${guard.sql}`, params: [...ids, ...fence] },
  ];
}

export const withdrawOpenRequests = (place: string, guard: CommandStatement, now: number) =>
  withdrawn({ sql: "SELECT id FROM open_requests WHERE place_id = ?", params: [place] }, guard, now);

export const withdrawOpenRequest = (request: string, guard: CommandStatement, now: number) =>
  withdrawn({ sql: "SELECT id FROM open_requests WHERE id = ?", params: [request] }, guard, now);

// `owners` selects (place_id, requester_id) pairs: a requester leaving a place takes their unclaimed requests with them.
export const withdrawRequesterOpenRequests = (owners: CommandStatement, guard: CommandStatement, now: number) =>
  withdrawn({ sql: `SELECT id FROM open_requests WHERE (place_id, requester_id) IN (${owners.sql})`, params: owners.params }, guard, now);
