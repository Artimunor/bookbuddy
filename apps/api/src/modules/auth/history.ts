import { accountHistorySchema } from "@plannearby/api-contract";
import type {
  AccountHistory, deleteHistoryRoute, ErrorBody, HistoryGroup, historyVisibilityRoute, RouteResponse,
} from "@plannearby/api-contract";
import type { CommandInput, CommandStatement } from "../../db/commit";
import { bumpVisibilityEpoch, planOperation } from "../../db/operations";
import type { OperationResult } from "../../db/operations";
import type { RequestScope } from "../../db/scope";
import { accessClock, at, scopedStatement } from "../access/policy";
import { chatNoticeKind } from "../chat/links";
import { removalTopics, removePoints } from "../field/live-location";
import { attachmentHasLink } from "../media/policy";
import { chatNoticeRead } from "../notifications/unread";
import { confirmMailbox } from "./otp";
import type { CodeRefusal } from "./otp";
import type { SessionAccess } from "./session";

type DeleteInput = RouteResponse<typeof deleteHistoryRoute.input>["body"];
type VisibilityInput = RouteResponse<typeof historyVisibilityRoute.input>["body"];

const me = "(SELECT account_id FROM acting_session)";
const asOf = "(SELECT as_of FROM history_input)";
const own = (table: string, alias: string) => `account_contexts own JOIN ${table} ${alias} ON ${alias}.context_id = own.id`;
const historyAccess = (session: SessionAccess, now: number, seenAt: number): SessionAccess => {
  const access = accessClock(session, now);
  return { sql: `${access.sql}, history_input AS (SELECT ? AS as_of)`, params: [...access.params, seenAt] };
};
const held = (kind: string, id: string) => `EXISTS (SELECT 1 FROM retention_holds hold
  WHERE hold.record_kind = '${kind}' AND hold.record_id = ${id} AND hold.released_at IS NULL)`;

// Each select names exactly the rows of one group. The count a person confirms and the deletion both read it, so they
// cannot differ. A kind of data that is not here is kept.
const deletable = {
  // Every condition is about rows that must not exist, so removing the place's own rows one table at a time keeps it true.
  // An active place also opens the sessions market, and with it the bookings made there.
  places: `SELECT p.id FROM places p WHERE p.owner_id = ${me} AND p.state <> 'restricted' AND NOT ${held("place", "p.id")}
    AND (p.state <> 'active' OR NOT EXISTS (SELECT 1 FROM session_bookings booked WHERE booked.booker_id = p.owner_id))
    AND NOT EXISTS (SELECT 1 FROM jobs WHERE place_id = p.id) AND NOT EXISTS (SELECT 1 FROM open_requests WHERE place_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM invitations WHERE place_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM authority_verifications WHERE place_id = p.id)
    AND NOT EXISTS (SELECT 1 FROM place_people person WHERE person.place_id = p.id
      AND (person.account_id <> p.owner_id OR person.verified_from > ${asOf}))
    AND NOT EXISTS (SELECT 1 FROM place_grants g WHERE g.place_id = p.id
      AND (g.account_id <> p.owner_id OR g.issuer_id <> p.owner_id OR g.valid_from > ${asOf}))
    AND NOT EXISTS (SELECT 1 FROM access_audit entry WHERE entry.place_id = p.id
      AND (entry.actor_id <> p.owner_id OR entry.subject_account_id <> p.owner_id OR entry.at > ${asOf}))`,
  // An unread message is counted through its notice, also after the notice itself was marked read.
  notices: `SELECT n.id FROM ${own("notifications", "n")} WHERE own.account_id = ${me} AND n.created_at <= ${asOf} AND (${chatNoticeRead("n")}
    OR (n.read_at <= ${asOf} AND NOT (n.kind = '${chatNoticeKind}'
      AND EXISTS (SELECT 1 FROM link_targets l WHERE l.token = n.link_token AND l.expires_at > ${at}))))`,
  // A team post belongs to the business.
  posts: `SELECT l.id FROM market_listings l WHERE l.author_id = ${me} AND l.kind <> 'team' AND l.published_at <= ${asOf}`,
  uploads: `SELECT a.id FROM ${own("media_stages", "stage")} JOIN attachments a ON a.stage_id = stage.id
    WHERE own.account_id = ${me} AND coalesce(a.created_at, stage.created_at) <= ${asOf} AND a.state <> 'expired'
      AND (a.delete_after IS NULL OR a.delete_after > ${at}) AND NOT ${attachmentHasLink("a.id")} AND NOT ${held("attachment", "a.id")}`,
  // A date goes or stays as a whole, or what is left of it would say something the worker never said. It is over once it is
  // over in every time zone. A shift on it, whatever became of it, was planned from these hours.
  availability: `SELECT a.id FROM memberships m JOIN availability_intervals a ON a.membership_id = m.id
    WHERE m.account_id = ${me} AND a.source = 'worker' AND a.recorded_by = m.account_id AND a.recorded_at <= ${asOf}
      AND a.starts_at IS NOT NULL AND a.week_day_or_date < date(${asOf} / 1000, 'unixepoch', '-12 hours')
      AND NOT EXISTS (SELECT 1 FROM availability_intervals day JOIN assignments work ON work.worker_membership_id = day.membership_id
        AND work.starts_at < day.ends_at AND work.ends_at > day.starts_at
        WHERE day.membership_id = a.membership_id AND day.week_day_or_date = a.week_day_or_date)`,
  // Like Stop, whatever its age: a phone that is still sharing replaces its one point every few seconds.
  live_location: `SELECT visit_id FROM visit_live_locations WHERE account_id = ${me}`,
  check_in_locations: `SELECT l.event_id FROM attendance_locations l JOIN attendance_events e ON e.id = l.event_id
    WHERE l.account_id = ${me} AND l.latitude IS NOT NULL AND e.received_at <= ${asOf}`,
} as const satisfies Record<HistoryGroup, string>;

const count = (rows: string) => `(SELECT count(*) FROM (${rows}))`;
const myAssignments = `FROM memberships m JOIN assignments a ON a.worker_membership_id = m.id`;
const kept = {
  jobs: `SELECT id FROM jobs WHERE requester_id = ${me} AND request_operation_id IS NOT NULL
    UNION SELECT j.id FROM places p JOIN jobs j ON j.place_id = p.id AND j.requester_id = p.owner_id WHERE p.owner_id = ${me}
    UNION SELECT j.id FROM memberships m JOIN jobs j ON j.accountable_foreman_membership_id = m.id WHERE m.account_id = ${me}
    UNION SELECT v.job_id ${myAssignments} JOIN shift_slots slot ON slot.id = a.slot_id JOIN shifts sh ON sh.id = slot.shift_id
      JOIN visits v ON v.id = sh.visit_id WHERE m.account_id = ${me}`,
  attendance: `SELECT e.id ${myAssignments} JOIN attendance_events e ON e.assignment_id = a.id WHERE m.account_id = ${me}`,
  messages: `SELECT message.id FROM ${own("chat_members", "member")}
    JOIN chat_messages message ON message.thread_id = member.thread_id AND message.author_context_id = member.context_id WHERE own.account_id = ${me}`,
  ratings: `SELECT id FROM ratings WHERE author_id = ${me}
    UNION ALL SELECT feedback.booking_id FROM session_bookings b JOIN session_booking_feedback feedback ON feedback.booking_id = b.id
      WHERE b.booker_id = ${me}`,
} as const satisfies Record<keyof AccountHistory["kept"], string>;

const countsJson = (groups: Record<string, string>) =>
  `json_object(${Object.entries(groups).map(([name, rows]) => `'${name}', ${count(rows)}`).join(", ")})`;
// The switch covers all of an account's own lists at once, so every row holds the same time.
const hiddenBefore = `(SELECT max(hidden.hidden_before) FROM ${own("history_visibility", "hidden")} WHERE own.account_id = ${me})`;

export const readHistory = (session: SessionAccess, now: number): CommandStatement => scopedStatement(historyAccess(session, now, now),
  `SELECT json_object('asOf', ?, 'groups', ${countsJson(deletable)}, 'kept', ${countsJson(kept)}, 'hiddenBefore', ${hiddenBefore}) AS value
    FROM acting_session`, now);

export const decodeHistory = (row: unknown): AccountHistory | null =>
  row ? accountHistorySchema.parse(JSON.parse((row as { value: string }).value)) : null;

function deletions(access: SessionAccess, group: HistoryGroup, guard: CommandStatement): CommandStatement[] {
  const rows = deletable[group];
  const fence = guard.params ?? [];
  const run = (sql: string) => scopedStatement(access, `${sql} IN (${rows}) AND ${guard.sql}`, ...fence);
  switch (group) {
    case "places": return [
      run("DELETE FROM place_grants WHERE place_id"),
      // They record what this person did to this place alone, and go with it.
      run("DELETE FROM access_audit WHERE place_id"),
      // The place and its owner's row name each other.
      run("UPDATE places SET state = 'archived', named_approver_id = NULL WHERE id"),
      run("DELETE FROM place_people WHERE place_id"),
      run("DELETE FROM places WHERE id"),
    ];
    case "notices": return [run("DELETE FROM notifications WHERE id")];
    case "posts": return [run("DELETE FROM market_listings WHERE id")];
    // The minute's retention sweep removes the files; the rows are what lets it retry a failed removal.
    case "uploads": return [run(`UPDATE attachments SET delete_after = ${at} WHERE id`)];
    case "availability": return [run("DELETE FROM availability_intervals WHERE id")];
    case "live_location": return [removePoints(access, `account_id = ${me} AND visit_id IN (${rows}) AND ${guard.sql}`, ...fence)];
    case "check_in_locations": return [
      run("DELETE FROM attendance_locations WHERE shared_at IS NULL AND event_id"),
      // The foreman relies on the distance.
      run("UPDATE attendance_locations SET latitude = NULL, longitude = NULL WHERE shared_at IS NOT NULL AND event_id"),
    ];
  }
}

const syncedGroups: readonly HistoryGroup[] = ["places", "notices", "availability"];

export type HistoryDeletion = { kind: "deleted"; operation: OperationResult; history: AccountHistory } | { kind: "error"; error: ErrorBody } | CodeRefusal;

export async function deleteHistory(ctx: RequestScope, key: CryptoKey, session: SessionAccess, body: DeleteInput, source: string | null):
Promise<CommandInput<HistoryDeletion>> {
  const { operationId, payload: { groups, asOf: seenAt, attempt } } = body;
  const access = historyAccess(session, ctx.now, seenAt);
  const check = await confirmMailbox(ctx, key, attempt, body, source, session);
  const ordered = [...groups].sort();
  let live = -1;
  const plan = await planOperation(ctx, {
    access, operationId, command: "account.delete_history", input: { groups: ordered, asOf: seenAt }, resultRef: operationId,
    eligible: check.consumed,
    writes(guard) {
      const statements: CommandStatement[] = [];
      for (const group of ordered) {
        if (group === "live_location") live = check.statements.length + 1 + statements.length;
        statements.push(...deletions(access, group, guard));
      }
      // The person's other devices drop their cached copies at the next sync.
      if (ordered.some((group) => syncedGroups.includes(group))) {
        statements.push(bumpVisibilityEpoch(guard, scopedStatement(access, `SELECT id AS context_id FROM account_contexts WHERE account_id = ${me}`)));
      }
      return { statements };
    },
  });
  const first = check.statements.length, last = first + plan.statements.length;
  return { statements: [...check.statements, ...plan.statements, readHistory(session, ctx.now), check.refusal], decode(results) {
    const operation = plan.decode(results.slice(first, last));
    const { outcome } = operation;
    if (outcome.status === "rejected") return outcome.error.code === "CONFLICT" ? check.decodeRefusal(results[last + 1])
      : { kind: "error", error: outcome.error };
    const history = decodeHistory(results[last]?.results[0]);
    if (!history) return { kind: "error", error: { code: "UNAUTHENTICATED" } };
    return { kind: "deleted", history, operation: { ...operation, topics: live < 0 ? [] : removalTopics(results[live]?.results) } };
  } };
}

export async function setHistoryVisibility(ctx: RequestScope, session: SessionAccess, { operationId, payload: { hidden } }: VisibilityInput):
Promise<CommandInput<{ operation: OperationResult; hiddenBefore: number | null }>> {
  const contexts = `SELECT id FROM account_contexts WHERE account_id = ${me} AND role IN ('customer', 'worker')`;
  const plan = await planOperation(ctx, {
    access: session, operationId, command: "account.history_visibility", input: { hidden }, resultRef: operationId, eligible: { sql: "1" },
    writes: (guard) => ({ statements: [hidden
      ? scopedStatement(session, `INSERT INTO history_visibility (context_id, hidden_before) SELECT id, ? FROM (${contexts}) WHERE ${guard.sql}
        ON CONFLICT (context_id) DO UPDATE SET hidden_before = excluded.hidden_before`, ctx.now, ...guard.params ?? [])
      : scopedStatement(session, `DELETE FROM history_visibility WHERE context_id IN (${contexts}) AND ${guard.sql}`, ...guard.params ?? [])] }),
  });
  const index = plan.statements.length;
  return { statements: [...plan.statements, scopedStatement(session, `SELECT ${hiddenBefore} AS value FROM acting_session`)], decode: (results) => ({
    operation: plan.decode(results), hiddenBefore: (results[index]?.results[0] as { value: number | null } | undefined)?.value ?? null,
  }) };
}
