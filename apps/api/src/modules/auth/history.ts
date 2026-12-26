import { accountHistorySchema, HISTORY_GROUPS, historyGroupLimit } from "@plannearby/api-contract";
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
const chosen = "(SELECT value FROM json_each((SELECT chosen FROM history_input)))";
const historyAccess = (session: SessionAccess, now: number, seenAt: number, ids: readonly string[] = []): SessionAccess => {
  const access = accessClock(session, now);
  return { sql: `${access.sql}, history_input AS (SELECT ? AS as_of, ? AS chosen)`, params: [...access.params, seenAt, JSON.stringify(ids)] };
};
const held = (kind: string, id: string) => `EXISTS (SELECT 1 FROM retention_holds hold
  WHERE hold.record_kind = '${kind}' AND hold.record_id = ${id} AND hold.released_at IS NULL)`;

// All that was planned with or recorded about this person's work, in any business and whatever became of it.
// Sessions are reached from the business because its hosts have no index by member.
const workedSpans = `SELECT work.starts_at, work.ends_at FROM memberships me JOIN assignments work ON work.worker_membership_id = me.id
    WHERE me.account_id = ${me}
  UNION ALL SELECT e.actual_at, e.actual_at + 1 FROM memberships me JOIN assignments work ON work.worker_membership_id = me.id
    JOIN attendance_events e ON e.assignment_id = work.id WHERE me.account_id = ${me}
  UNION ALL SELECT sh.starts_at, sh.ends_at FROM memberships me JOIN assignment_offers offer ON offer.recipient_id = me.id
    JOIN shift_slots slot ON slot.id = offer.slot_id JOIN shifts sh ON sh.id = slot.shift_id WHERE me.account_id = ${me}
  UNION ALL SELECT sh.starts_at, sh.ends_at FROM memberships me JOIN cover_offers offer ON offer.recipient_id = me.id
    JOIN cover_gaps gap ON gap.id = offer.gap_id JOIN shift_slots slot ON slot.id = gap.slot_id JOIN shifts sh ON sh.id = slot.shift_id
    WHERE me.account_id = ${me}
  UNION ALL SELECT held.starts_at, held.ends_at FROM memberships me CROSS JOIN session_listings listing ON listing.business_id = me.business_id
    CROSS JOIN session_slots held ON held.listing_id = listing.id
    CROSS JOIN session_host_assignments host ON host.slot_id = held.id AND host.membership_id = me.id WHERE me.account_id = ${me}`;
const hourMs = 3_600_000;

// Each select names exactly the rows of one group that may go. The preview lists them, and the deletion reads the same select
// again and takes only the rows that the preview listed. A kind of data that is not here is kept.
const deletable = {
  // Every condition is about rows that must not exist, so removing the place's own rows one table at a time keeps it true.
  // An active place also opens the sessions market, and with it the bookings made there.
  places: `SELECT p.id, p.alias AS name FROM places p WHERE p.owner_id = ${me} AND p.state <> 'restricted' AND NOT ${held("place", "p.id")}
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
  posts: `SELECT l.id, l.service AS name FROM market_listings l WHERE l.author_id = ${me} AND l.kind <> 'team' AND l.published_at <= ${asOf}`,
  uploads: `SELECT a.id FROM ${own("media_stages", "stage")} JOIN attachments a ON a.stage_id = stage.id
    WHERE own.account_id = ${me} AND coalesce(a.created_at, stage.created_at) <= ${asOf} AND a.state <> 'expired'
      AND a.delete_after IS NULL AND NOT ${attachmentHasLink("a.id")} AND NOT ${held("attachment", "a.id")}`,
  // A date goes or stays as a whole, or what is left of it would say something the worker never said. It is over once it is
  // over in every time zone, and any work on it in any time zone keeps it: a foreman's record of that day includes these hours.
  // The order keeps the limit of a preview from cutting through more than one date.
  availability: `WITH worked AS MATERIALIZED (${workedSpans})
    SELECT a.id FROM memberships m JOIN availability_intervals a ON a.membership_id = m.id
    WHERE m.account_id = ${me} AND a.source = 'worker' AND a.recorded_by = m.account_id AND a.recorded_at <= ${asOf}
      AND a.starts_at IS NOT NULL AND a.week_day_or_date < date(${asOf} / 1000, 'unixepoch', '-12 hours')
      AND NOT EXISTS (SELECT 1 FROM worked WHERE worked.starts_at < 1000 * unixepoch(a.week_day_or_date) + ${36 * hourMs}
        AND worked.ends_at > 1000 * unixepoch(a.week_day_or_date) - ${14 * hourMs})
    ORDER BY a.membership_id, a.week_day_or_date`,
  // Like Stop, whatever its age: a phone that is still sharing replaces its one point every few seconds.
  live_location: `SELECT visit_id AS id FROM visit_live_locations WHERE account_id = ${me}`,
  check_in_locations: `SELECT l.event_id AS id FROM attendance_locations l JOIN attendance_events e ON e.id = l.event_id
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

const objectOf = (groups: Record<string, string>, value: (rows: string) => string) =>
  `json_object(${Object.entries(groups).map(([name, rows]) => `'${name}', ${value(rows)}`).join(", ")})`;
const shown = (rows: string) => `json((SELECT json_group_array(id) FROM (${rows} LIMIT ${historyGroupLimit})))`;
// Listed once for both the ids and the names, so that they cannot differ and nothing is read twice.
const named = ["places", "posts"] as const satisfies readonly HistoryGroup[];
const namedRows = `named AS MATERIALIZED (${named.map((group) =>
  `SELECT '${group}' AS kind, id, name FROM (${deletable[group]} LIMIT ${historyGroupLimit})`).join(" UNION ALL ")})`;
const listed: Record<HistoryGroup, string> = {
  ...deletable, ...Object.fromEntries(named.map((group) => [group, `SELECT id FROM named WHERE kind = '${group}'`])),
};
// The switch covers all of an account's own lists at once, so every row holds the same time.
const hiddenBefore = `(SELECT max(hidden.hidden_before) FROM ${own("history_visibility", "hidden")} WHERE own.account_id = ${me})`;

export const readHistory = (session: SessionAccess, now: number): CommandStatement => scopedStatement(historyAccess(session, now, now),
  `, ${namedRows} SELECT json_object('asOf', ?, 'groups', ${objectOf(listed, shown)},
    'names', json((SELECT json_group_object(id, name) FROM named)), 'kept', ${objectOf(kept, count)}, 'hiddenBefore', ${hiddenBefore}) AS value
    FROM acting_session`, now);

export const decodeHistory = (row: unknown): AccountHistory | null =>
  row ? accountHistorySchema.parse(JSON.parse((row as { value: string }).value)) : null;

function deletions(access: SessionAccess, group: HistoryGroup, guard: CommandStatement): CommandStatement[] {
  const rows = `SELECT id FROM (${deletable[group]}) WHERE id IN ${chosen}`;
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
    // The retention sweep removes the files; the rows are what lets it retry a failed removal. No later command can open an
    // expired one again.
    case "uploads": return [run(`UPDATE attachments SET state = 'expired', lease_until = NULL, delete_after = ${at} WHERE id`)];
    case "availability": return [run(`DELETE FROM availability_intervals AS a WHERE NOT EXISTS (SELECT 1 FROM availability_intervals part
      WHERE part.membership_id = a.membership_id AND part.week_day_or_date = a.week_day_or_date AND part.source = 'worker'
        AND part.id NOT IN ${chosen}) AND a.id`)];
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
  const check = await confirmMailbox(ctx, key, attempt, body, source, session, "delete_history");
  const chosenGroups = HISTORY_GROUPS.filter((group) => groups[group]?.length);
  let live = -1;
  const plan = await planOperation(ctx, {
    access: session, operationId, command: "account.delete_history", input: { groups, asOf: seenAt }, resultRef: operationId,
    eligible: check.consumed,
    writes(guard) {
      const statements: CommandStatement[] = [];
      for (const group of chosenGroups) {
        if (group === "live_location") live = check.statements.length + 1 + statements.length;
        statements.push(...deletions(historyAccess(session, ctx.now, seenAt, groups[group]), group, guard));
      }
      // The person's other devices drop their cached copies at the next sync.
      if (chosenGroups.some((group) => syncedGroups.includes(group))) {
        statements.push(bumpVisibilityEpoch(guard, scopedStatement(session, `SELECT id AS context_id FROM account_contexts WHERE account_id = ${me}`)));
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
