import type { HomeProjection, JobCaseSummary, JobCompletionSummary, JobDetail, JobRatingState, JobRequest, JobRequestText } from "@plannearby/api-contract";
import { AFTERCARE_TARGETS, VISIT_TRIP_LEAD_MS, withinVisitTrip } from "@plannearby/domain";
import type { BillPaymentStatus, ChangeVersionState, QuoteVersionState } from "@plannearby/domain";
import type { CommandStatement } from "../../db/commit";
import { scalar } from "../../db/subquery";
import { at, currentCheck, displayName, eligibilityStatus, liveTerm, scopedStatement } from "../access/policy";
import type { SessionAccess } from "../auth/session";
import { mayReport, stewardAccepts } from "../aftercare/case-policy";
import { isSignOffRecipient } from "../aftercare/completion";
import { approvedInvoice, customerBillReader, invoiceLines, paymentHead } from "../aftercare/invoice";
import { visibleThreadFor } from "../chat/links";
import { routedReviewer } from "../commercial/policy";
import { crewDepartedAt, crewUnderway, withinTrip } from "../field/customer-visit";
import { customerJobVisitOpeningSql, latestStamp, latestTravel, onSite, sentWithDeparture } from "../field/live";
import { readyAttachmentSql } from "../media/policy";
import { unreadCounts } from "../notifications/unread";
import type { UnreadCounts } from "../notifications/unread";
import { placeCapability } from "../places/policy";
import { approvedVersion, bookingGrant, confirmationMode, confirmedWindow, noWithdrawal, proposedByOther } from "../schedule/policy";
import { workerHomeOffers } from "../schedule/shifts";
import { documentTranslation } from "../translation/documents";
import { foremanScope, handoffPreviewDeadlinesSql, handoffRecipientAllowed, initialHandoffAllowed, latestHandoff,
  liveProviderHandoff, reofferAllowed, withHandoffClock } from "./handoff-policy";
import {
  booking, businessCapability, currentMembership, customerPlaces, handoffJson, headingSql, hiddenPastJob, journey, journeySql,
  memberJson, nextVisitId, placeZone, scopedIntakeIds, scopedJobIds, underwayFirst, visitJson,
} from "./projections";
import type { JourneyRow, VisitRow } from "./projections";
import { openRequestIds } from "./open-requests";

const pageSize = 50;
const visitDayMargin = 26 * 60 * 60 * 1000;
// What makes a visit current is read once per statement into `visit_state`; readers join it as `vs` on the visit. Somebody is
// there, or else set off or was announced, and only while the trip is open: a crew that never checks out must not stay
// "On site" for good. Without a status somebody is still there after that. A foreman, unlike a customer, may be told of one
// crew member travelling after another came and left. An estimate sent with a departure adds nothing to it. The estimate's
// conditions stay on its join: nested in a subquery they exceed D1's expression depth.
const visitState = `SELECT visit_id, CASE WHEN trip_open THEN coalesce(step, 'on_the_way') END AS status,
    CASE WHEN trip_open THEN coalesce(step_at, estimate_at, departed_at) END AS at FROM (
    SELECT v.id AS visit_id, ${withinTrip(at)} AS trip_open, stamp.kind AS step, coalesce(stamp.occurred_at, stamp.recorded_at) AS step_at,
      estimate.recorded_at AS estimate_at, ${crewDepartedAt("v", "booked", `(s.role = 'foreman' OR ${crewUnderway("v.id")})`)} AS departed_at
    FROM visible_jobs j JOIN reader s ON s.role IN ('customer', 'foreman') JOIN visits v ON v.job_id = j.id AND v.state = 'booked'
    JOIN visit_windows booked ON booked.visit_id = v.id AND booked.state = 'confirmed'
    LEFT JOIN customer_updates stamp ON stamp.id = ${latestStamp("'on_site', 'working'")} AND ${onSite}
    LEFT JOIN customer_updates estimate ON estimate.id = ${latestTravel}
      AND estimate.kind IN ('on_the_way', 'arrival_revised') AND estimate.band_end > ${at} AND ${withinTrip(at)}
      AND ${latestStamp("'on_site', 'working', 'finished'")} IS NULL AND NOT ${sentWithDeparture("estimate")}
    WHERE j.state = 'open' AND ${at} >= booked.starts_at - ${VISIT_TRIP_LEAD_MS} AND ${at} < booked.ends_at + ${visitDayMargin}
  ) WHERE step IS NOT NULL OR estimate_at IS NOT NULL OR departed_at IS NOT NULL`;
const liveState = "CASE WHEN vs.visit_id IS NOT NULL THEN json_object('status', vs.status, 'at', vs.at) END";
const visitUnderway = { departedAt: "CASE WHEN vs.status = 'on_the_way' THEN vs.at END", present: "vs.status IN ('on_site', 'working')" };
const joinVisitState = "LEFT JOIN visit_state vs ON vs.visit_id = v.id";
// Eligibility ends on a site calendar date, which can fall an hour short of 30 days. Stop asking a day before it.
const ratingPromptMs = (AFTERCARE_TARGETS.ratingCalendarDays - 1) * 24 * 60 * 60 * 1000;
const casesShown = 20;
type Segment = "active" | "past" | "incoming" | "needs_you";
type View = "whole" | "today" | "intake";
type ReadMode = "home" | "list" | "place" | View | "overview";
interface Position { rank: number; time: number; id: string }

export function jobPosition(cursor: string | undefined): Position | null {
  if (!cursor) return { rank: -1, time: 0, id: "" };
  const result = /^(\d+)~(-?\d+)~([A-Za-z0-9_-]+)$/.exec(cursor);
  if (!result) return null;
  const rank = Number(result[1]), time = Number(result[2]);
  return Number.isSafeInteger(rank) && Number.isSafeInteger(time) ? { rank, time, id: result[3]! } : null;
}

function page(items: { position: Position }[]) {
  const hasMore = items.length > pageSize;
  if (hasMore) items.pop();
  const last = items.at(-1)?.position;
  return { hasMore, cursor: hasMore && last ? `${last.rank}~${last.time}~${last.id}` : null };
}

const jsonRows = (projection: string, query: string) => scalar(`SELECT json_group_array(json(payload)) FROM (
  SELECT ${projection} AS payload ${query})`);
const placePacket = (p: string) => `json_object('placeId', ${p}.id, 'alias', ${p}.alias)`;
const position = (r: string) => `json_object('rank', ${r}.rank, 'time', ${r}.time, 'id', ${r}.id)`;
const after = (r: string) => `(${r}.rank, ${r}.time, ${r}.id) > (SELECT rank, time, cursor_id FROM input)`;
const nameOf = (account: string) => scalar(`SELECT ${displayName("named")} FROM accounts named WHERE named.id = ${account}`);
const stamp = (time: string, account: string) => `json_object('at', ${time}, 'by', ${nameOf(account)})`;

const latestQuote = `SELECT q.id FROM quote_versions q WHERE q.job_id = j.id AND q.issued_at <= ${at}
  ORDER BY q.state IN ('issued', 'approved') DESC, q.no DESC LIMIT 1`;
const latestChange = `SELECT c.id FROM change_versions c WHERE c.job_id = j.id AND c.issued_at <= ${at}
  AND c.state IN ('issued', 'approved', 'rejected')
  ORDER BY (c.state = 'issued' AND c.expires_at > ${at}) DESC, c.issued_at DESC, c.id LIMIT 1`;
const pendingReviewAuthority = `review.state = 'pending' AND review.submitted_at <= ${at} AND ${routedReviewer("s", "review")}`;
const pendingReviews = `SELECT j.id AS job_id, review.id, q.no, q.author_id, review.submitted_at, review.due_at,
    'quote' AS kind, q.id AS version_id
  FROM reader s JOIN visible_jobs j ON s.role = 'provider_admin' AND j.state = 'open'
  JOIN quote_versions q ON q.job_id = j.id AND q.state = 'in_review' JOIN commercial_reviews review ON review.quote_version_id = q.id
  WHERE ${pendingReviewAuthority}
  UNION ALL
  SELECT j.id, review.id, c.no, c.author_id, review.submitted_at, review.due_at, 'change', c.id
  FROM reader s JOIN visible_jobs j ON s.role = 'provider_admin' AND j.state = 'open'
  JOIN change_versions c ON c.job_id = j.id AND c.state = 'in_review' JOIN commercial_reviews review ON review.change_version_id = c.id
  WHERE ${pendingReviewAuthority}`;
const liveHandoff = `h.state = 'offered' AND h.offered_at <= ${at} AND h.expires_at > ${at}`;
const stuckHandoff = `(h.state IN ('declined', 'expired') OR (h.state = 'offered' AND h.expires_at <= ${at}))`;
const canApprove = (v: string) => `p.named_approver_id = s.account_id AND s.account_id NOT IN (${v}.author_id, ${v}.publisher_id)
  AND ${placeCapability("p.id", "s.account_id", "approve")}`;
// Only one that this reader could confirm now.
const nextProposal = `SELECT w.id FROM (SELECT job.*, place.named_approver_id, place.state AS place_state, business.state AS business_state
    FROM jobs job JOIN places place ON place.id = job.place_id JOIN businesses business ON business.id = job.business_id) job
  JOIN visits v ON v.job_id = job.id JOIN visit_windows w ON w.visit_id = v.id AND w.state = 'proposed' ${confirmedWindow("v")}
  WHERE job.id = j.id AND ${proposedByOther("w", "s")} AND ${bookingGrant("s", "job")}
    AND ${confirmationMode("job", "v", "w", "booked")} IS NOT NULL
  ORDER BY w.replaces_window_id IS NOT NULL DESC, w.expires_at, w.id LIMIT 1`;

const quotePacket = (whole: boolean) => `json_object('versionId', q.id, 'version', q.no, 'state', q.state, 'minor', q.total_minor,
  'issuedAt', q.issued_at, 'expiresAt', q.expires_at, 'by', ${nameOf("q.publisher_id")}, 'canApprove', ${canApprove("q")}
  ${whole ? `, 'approved', json((SELECT ${stamp("a.at", "a.account_id")} FROM approvals a
    WHERE a.quote_version_id = q.id AND a.decision = 'approve' AND a.at <= ${at}))` : ""})`;
const changePacket = `json_object('versionId', ch.id, 'state', ch.state, 'minor', ch.delta_minor,
  'issuedAt', ch.issued_at, 'expiresAt', ch.expires_at, 'by', ${nameOf("ch.publisher_id")},
  'canApprove', ${canApprove("ch")})`;
const proposalPacket = `json_object('id', offered.id, 'proposedAt', offered.proposed_at, 'expiresAt', offered.expires_at,
  'revised', offered.replaces_window_id IS NOT NULL, 'by', ${nameOf("offered.proposed_by")})`;
// An unclaimed request has no business yet; every claimed job has both.
const jobFrom = `JOIN places p ON p.id = j.place_id LEFT JOIN businesses b ON b.id = j.business_id
  LEFT JOIN operating_areas area ON area.id = b.catchment_id JOIN accounts customer ON customer.id = j.requester_id`;
const cancelledVisit = `(SELECT ${stamp("cancelled.cancelled_at", "cancelled.cancelled_by")} FROM visits cancelled
  WHERE cancelled.job_id = j.id AND cancelled.state = 'cancelled' AND cancelled.cancelled_at <= ${at}
  ORDER BY cancelled.cancelled_at DESC, cancelled.id DESC LIMIT 1)`;
// A visit's confirmed assignments select the crew. An offer or provisional cover reply never selects a name.
const customerCrew = `(WITH crew_visit AS (
  SELECT coalesce(v.id, (SELECT done.id FROM visits done JOIN visit_windows w ON w.visit_id = done.id AND w.state = 'confirmed'
    WHERE done.job_id = j.id AND done.state = 'finished' AND w.confirmed_at <= ${at}
    ORDER BY w.ends_at DESC, done.id LIMIT 1)) AS id
), confirmed AS MATERIALIZED (
  SELECT a.worker_membership_id, slot.is_lead, sh.starts_at, slot.number, a.id, nullif(trim(worker.display_name), '') AS name
  FROM crew_visit selected JOIN visits cv ON cv.id = selected.id
  JOIN shifts sh ON sh.visit_id = cv.id AND sh.state <> 'cancelled'
  JOIN shift_slots slot ON slot.shift_id = sh.id JOIN assignments a ON a.slot_id = slot.id
  JOIN memberships m ON m.id = a.worker_membership_id AND m.business_id = j.business_id AND m.state = 'active'
  JOIN accounts worker ON worker.id = m.account_id AND worker.state = 'active'
  WHERE a.confirmed_at <= ${at} AND (a.state = 'confirmed' OR (cv.state = 'finished' AND a.state = 'completed'))
) SELECT json_object('leadName', (SELECT name FROM confirmed WHERE is_lead = 1 ORDER BY starts_at, number, id LIMIT 1),
  'count', count(DISTINCT worker_membership_id)) FROM confirmed HAVING count(*) > 0)`;
const shiftSlots = (visit: string) => jsonRows(`json_object('shiftId', sh.id, 'slotIds', json((
    SELECT json_group_array(id) FROM (SELECT slot.id FROM shift_slots slot WHERE slot.shift_id = sh.id ORDER BY slot.number))))`,
  `FROM shifts sh WHERE sh.visit_id = ${visit}.id ORDER BY sh.starts_at, sh.id`);
const slotUnfilled = `NOT EXISTS (SELECT 1 FROM assignments a WHERE a.slot_id = slot.id AND a.state = 'confirmed')`;
// Ordinary staffing cannot replace a worker who dropped out, even after cover closes.
const vacantSlot = `CASE WHEN j.approved_scope AND p.state = 'active' AND b.state = 'approved' AND v.state = 'booked' THEN (
  SELECT slot.id FROM shifts sh JOIN shift_slots slot ON slot.shift_id = sh.id
  WHERE sh.visit_id = v.id AND sh.state = 'planned' AND sh.starts_at > ${at} AND ${slotUnfilled}
    AND NOT EXISTS (SELECT 1 FROM cover_gaps cg WHERE cg.slot_id = slot.id)
    AND NOT EXISTS (SELECT 1 FROM assignment_offers o WHERE o.slot_id = slot.id AND o.state = 'offered' AND o.expires_at > ${at})
  ORDER BY sh.starts_at, sh.id, slot.number LIMIT 1) END`;
const foremanVisits = jsonRows(`json_object('visitId', v.id, 'shifts', json(${shiftSlots("v")}), 'vacantSlotId', ${vacantSlot})`,
  "FROM visits v WHERE v.job_id = j.id ORDER BY v.id");
// A booked shift is a staffing commitment until it ends. A pending offer does not fill it.
const crewGap = `j.state = 'open' AND EXISTS (SELECT 1
  FROM visits booked JOIN visit_windows w ON w.visit_id = booked.id AND w.state = 'confirmed'
  JOIN shifts sh ON sh.visit_id = booked.id JOIN shift_slots slot ON slot.shift_id = sh.id
  WHERE booked.job_id = j.id AND booked.state = 'booked' AND w.confirmed_at <= ${at} AND w.ends_at > ${at}
    AND sh.state IN ('planned', 'active') AND sh.ends_at > ${at} AND ${slotUnfilled})`;
// Scoped job access alone does not disclose a case. Match the named provider case grant.
const openProblem = `EXISTS (SELECT 1 FROM problem_cases pc JOIN case_grants g ON g.case_id = pc.id
  AND g.context_id = s.context_id AND g.capability = pc.provider_audience AND ${liveTerm("g")}
  WHERE pc.job_id = j.id AND pc.state IN ('open', 'awaiting_plan') AND pc.opened_at <= ${at})`;
// Match commercial detail visibility: private authored revisions do not transfer with accountability.
const foremanVersionVisible = `((j.accountable_foreman_membership_id = s.membership_id
  AND (ver.issued_at <= ${at} OR ver.author_id = s.account_id)) OR ${routedReviewer("s", "review")})`;
const foremanVersion = (kind: "quote" | "change") => `(SELECT json_object('versionId', ver.version_id, 'no', ver.no, 'state', ver.state)
  FROM foreman_versions ver WHERE ver.job_id = j.id AND ver.kind = '${kind}'${kind === "change" ? ` AND ver.created_at <= ${at}` : ""}
  ORDER BY ${kind === "change" ? "ver.created_at DESC, " : ""}ver.no DESC, ver.version_id DESC LIMIT 1)`;
const effectiveBill = `bill.job_id = j.id AND bill.state = 'issued' AND bill.issued_at <= ${at}`;
const paymentRecorded = `EXISTS (SELECT 1 FROM paid_records r WHERE r.bill_id = bill.id AND r.kind = 'matched'
  AND r.at <= ${at} AND NOT EXISTS (SELECT 1 FROM paid_records successor WHERE successor.prior_id = r.id AND successor.at <= ${at}))`;
// There's no issued draft invoice. A stored wrap-up bill reference is the draft signal.
const foremanBill = `coalesce(
  (SELECT json_object('state', CASE WHEN ${paymentRecorded}
    THEN 'paid_recorded' ELSE 'sent' END, 'total', json_object('minor', bill.total_minor, 'currency', bill.currency))
    FROM bills bill WHERE ${effectiveBill}),
  (SELECT json_object('state', 'draft', 'total', json_object('minor', c.bill_amount_minor, 'currency', 'EUR'))
    FROM completions c WHERE c.job_id = j.id AND c.state IN ('submitted', 'signed_off')
      AND c.bill_reference_hint IS NOT NULL AND c.submitted_at <= ${at}),
  json_object('state', 'none', 'total', NULL))`;
const billWithPayment = `FROM bills bill LEFT JOIN paid_records head ON head.id = (${paymentHead("bill")})`;
const paymentStatus = "CASE WHEN head.kind IS NULL OR head.kind = 'no_funds_received' THEN 'due' WHEN head.kind = 'matched' THEN 'paid' ELSE 'checking' END";
const providerInvoice = `(SELECT json_object('billId', bill.id, 'number', bill.number,
    'total', json_object('minor', bill.total_minor, 'currency', bill.currency),
    'outcome', json(CASE WHEN head.kind = 'matched' THEN json_object('status', 'paid', 'recorded', ${stamp("head.at", "head.actor_id")},
      'matched', json_object('minor', head.amount_minor, 'currency', bill.currency))
    ELSE json_object('status', CASE WHEN head.kind IS NULL OR head.kind = 'no_funds_received' THEN 'due' ELSE 'checking' END) END),
    'expectedPriorId', head.id, 'canRecordPaid', json(CASE WHEN head.kind IS NOT 'matched'
      AND ${businessCapability("s.membership_id", "record_paid", at)} THEN 'true' ELSE 'false' END))
  ${billWithPayment}
  WHERE bill.job_id = j.id AND bill.state = 'issued' AND bill.issued_at <= ${at})`;
const providerUnpaid = `EXISTS (SELECT 1 ${billWithPayment}
  WHERE bill.job_id = j.id AND bill.state = 'issued' AND bill.issued_at <= ${at} AND head.kind IS NOT 'matched')`;
// Each id is null unless this viewer may sign off or read the bill, so whatever reads through it needs no second check.
const customerSignOff = `SELECT c.id FROM completions c WHERE c.job_id = j.id AND c.state <> 'superseded' AND ${isSignOffRecipient("s", "c")}`;
const customerBill = `SELECT bill.id FROM bills bill WHERE ${effectiveBill} AND ${customerBillReader("s")}`;
const customerBillPacket = `(SELECT json_object('billId', bill.id, 'minor', bill.total_minor, 'issuedAt', bill.issued_at, 'dueAt', bill.due_at,
  'status', ${paymentStatus}) ${billWithPayment} WHERE bill.id = j.customer_bill_id)`;
const signOffPacket = `(SELECT json_object('completionId', c.id, 'submittedAt', c.submitted_at, 'by', ${nameOf("c.submitter_id")})
  FROM completions c WHERE c.id = j.sign_off_id)`;
// A job takes one rating from anyone; only its author learns that it exists.
const customerRating = `CASE WHEN EXISTS (SELECT 1 FROM ratings rated WHERE rated.job_id = j.id) THEN (
    SELECT 'submitted' FROM ratings rated WHERE rated.job_id = j.id AND rated.author_id = s.account_id AND rated.state = 'submitted')
  WHEN j.state = 'closed' AND EXISTS (SELECT 1 FROM sign_offs signed JOIN completions c ON c.id = signed.completion_id AND c.state = 'signed_off'
    WHERE signed.job_id = j.id AND signed.approver_id = s.account_id AND signed.at <= ${at} AND c.finished_at > ${at} - ${ratingPromptMs})
  THEN 'open' END`;
const customerThread = `(SELECT id FROM (${visibleThreadFor(
  "(SELECT thread.id FROM chat_threads thread WHERE thread.job_id = j.id AND thread.audience = 'job')", "s.context_id")}))`;
const customerCompletion = `(SELECT json_object('completionId', c.id, 'state', c.state) FROM completions c
  WHERE c.job_id = j.id AND c.state <> 'superseded' AND c.submitted_at <= ${at})`;
const reportedCases = `FROM problem_cases pc WHERE pc.job_id = j.id AND pc.reporter_id = s.account_id AND pc.opened_at <= ${at}`;
const newestCase = "ORDER BY pc.opened_at DESC, pc.id DESC LIMIT";
const customerRecords = `'chatThreadId', CASE WHEN s.role = 'customer' THEN ${customerThread} END,
  'cases', json(CASE WHEN s.role = 'customer' THEN ${jsonRows("json_object('caseId', pc.id, 'reference', pc.reference, 'state', pc.state)",
    `${reportedCases} ${newestCase} ${casesShown}`)} END),
  'openCase', json(CASE WHEN s.role = 'customer' THEN (SELECT json_object('caseId', pc.id, 'state', pc.state)
    ${reportedCases} AND pc.state IN ('open', 'awaiting_plan') ${newestCase} 1) END),
  'requestText', json(CASE WHEN s.role = 'customer' AND j.requester_id = s.account_id AND r.original_text IS NOT NULL
    THEN json_object('text', r.original_text, 'language', r.original_language) END),
  'canReport', s.role = 'customer' AND j.business_id IS NOT NULL AND ${mayReport("s")} AND ${stewardAccepts("s")}`;
const readyBillCompletion = `SELECT c.id FROM completions c JOIN sign_offs signed ON signed.completion_id = c.id
  WHERE c.job_id = j.id AND c.state = 'signed_off' AND c.bill_reference_hint IS NOT NULL AND signed.at <= ${at}
    AND NOT EXISTS (SELECT 1 FROM bills bill WHERE ${effectiveBill})`;
const readyBillDetails = `(WITH basis(value) AS MATERIALIZED (${approvedInvoice(at)})
  SELECT json_object('number', c.bill_reference_hint, 'total', json_object('minor', (basis.value ->> 'net') + (basis.value ->> 'tax'), 'currency', 'EUR'),
    'lines', json(${invoiceLines("basis.value -> 'lines'")}))
  FROM completions c CROSS JOIN basis WHERE c.id = j.ready_bill_completion_id
    AND (basis.value ->> 'net') >= 0 AND (basis.value ->> 'tax') >= 0
    AND (basis.value ->> 'net') + (basis.value ->> 'tax') > 0)`;

const initialOffer = initialHandoffAllowed("h");
const mayReoffer = reofferAllowed("j", "h");
const handoffPreview = `(WITH eligible_foremen AS MATERIALIZED (
    ${foremanScope(`m.business_id = j.business_id AND ${handoffRecipientAllowed("j", "m.id", "c.id")}
      AND (${initialOffer} OR h.recipient_id <> m.id)`, `m.id AS membership_id, ${displayName("a")} AS display_name`)}
  ), calendar_area AS (
    SELECT area.id, area.site_zone WHERE EXISTS (SELECT 1 FROM eligible_foremen)
  ), ${handoffPreviewDeadlinesSql("(SELECT value FROM handoff_offsets)")}
  SELECT json_object('deadlines', json_object('standard', deadlines.standard, 'urgent', deadlines.urgent),
    'reofferOfId', CASE WHEN ${mayReoffer} THEN h.id END,
    'eligibleForemen', json(${jsonRows(`json_object('membershipId', membership_id, 'displayName', display_name)`,
    "FROM eligible_foremen ORDER BY display_name COLLATE NOCASE, membership_id")}))
  FROM deadlines WHERE deadlines.standard IS NOT NULL OR deadlines.urgent IS NOT NULL)`;

const todayVisits = (linked: boolean, whole: boolean) => {
  const visit = visitJson("v", "booked", liveState);
  const staff = whole ? linked ? "s.role = 'foreman' AND (SELECT visit_id FROM input) IS NOT NULL" : "0" : "s.role = 'foreman'";
  const customer = whole ? `WHEN s.role = 'customer' THEN json_set(${visit},
    '$.opening', json(${customerJobVisitOpeningSql("s", "b.public_name", placeZone, visitUnderway)}))` : "";
  const staffing = staff === "0" ? "" : `WHEN ${staff} THEN json_set(${visit},
    '$.shifts', json(${shiftSlots("v")}), '$.vacantSlotId', ${vacantSlot})`;
  const packet = `CASE ${customer} ${staffing} ELSE ${visit} END`;
  return jsonRows(packet, `FROM visits v JOIN visit_windows booked ON booked.visit_id = v.id AND booked.state = 'confirmed' ${joinVisitState}
  WHERE v.job_id = j.id AND v.state IN ('booked', 'finished') AND booked.confirmed_at <= ${at}
    AND (${linked ? "v.id = (SELECT visit_id FROM input) OR ((SELECT visit_id FROM input) IS NULL AND " : ""}
      (booked.starts_at < ${at} + ${visitDayMargin} AND booked.ends_at > ${at} - ${visitDayMargin})${linked ? ")" : ""})
  ORDER BY v.state = 'finished', booked.starts_at, v.id LIMIT ${pageSize}`);
};

function jobPacket(mode: ReadMode, linked = false): string {
  const detail = mode === "whole" || mode === "today";
  const foremanCards = mode === "home" || mode === "list" || mode === "whole";
  const customerSteps = foremanCards || mode === "today" || mode === "place";
  return `json_object(${headingSql("j", placeZone)}, ${journeySql("j", at)},
    'position', ${position("j")}, 'revision', j.revision, 'place', json_object('placeId', p.id, 'alias', j.site_alias),
    'providerName', b.public_name, 'customerName', CASE WHEN s.role = 'foreman' THEN ${displayName("customer")} END,
    'next', json(CASE WHEN w.id IS NOT NULL THEN ${visitJson("v", "w", liveState)} END),
    'finalAt', CASE WHEN j.state <> 'open' THEN (SELECT max(cancelled_at) FROM visits WHERE job_id = j.id) END,
    'foreman', json(${memberJson("j.accountable_foreman_membership_id")}),
    'handoff', json(CASE WHEN s.role = 'provider_admin' AND h.offered_at <= ${at} THEN ${handoffJson("h", at)} END),
    'quote', json(CASE WHEN s.role = 'customer' AND q.id IS NOT NULL THEN ${quotePacket(mode === "whole")} END),
    'change', json(CASE WHEN s.role = 'customer' AND ch.id IS NOT NULL THEN ${changePacket} END),
    'proposal', json(CASE WHEN s.role = 'customer' AND offered.id IS NOT NULL THEN ${proposalPacket} END),
    'approver', CASE WHEN s.role = 'customer' THEN (SELECT ${displayName("a")} FROM accounts a WHERE a.id = p.named_approver_id) END,
    'writeQuote', j.write_quote,
    'openChange', s.role = 'foreman' AND EXISTS (SELECT 1 FROM change_versions ch
      WHERE ch.job_id = j.id AND ch.state = 'issued' AND ch.issued_at <= ${at} AND ch.expires_at > ${at})
    ${foremanCards ? `, 'crewGap', CASE WHEN s.role = 'foreman' THEN ${crewGap} ELSE 0 END,
      'openProblem', CASE WHEN s.role = 'foreman' THEN ${openProblem} ELSE 0 END` : ""}
    ${customerSteps ? `, 'signOff', json(${signOffPacket}), 'customerBill', json(${customerBillPacket}),
      'rating', CASE WHEN s.role = 'customer' THEN ${customerRating} END,
      'completion', json(CASE WHEN s.role = 'customer' THEN ${customerCompletion} END)` : ""}
    ${mode === "list" || mode === "home" ? `, 'unpaidBill', CASE WHEN s.role = 'foreman' THEN EXISTS (
      SELECT 1 FROM bills bill WHERE ${effectiveBill} AND NOT ${paymentRecorded}) ELSE 0 END` : ""}
    ${mode === "list" || mode === "whole" ? `, 'readyToBill', j.ready_bill_completion_id IS NOT NULL` : ""}
    ${mode === "list" || mode === "whole" ? `, 'providerInvoice', json(CASE WHEN s.role = 'provider_admin' THEN ${providerInvoice} END)` : ""}
    ${mode === "whole" ? `, 'isRequester', s.role = 'customer' AND j.requester_id = s.account_id,
      'media', json(CASE WHEN s.role = 'customer' THEN (
      SELECT json_group_array(json_object('attachmentId', attachment_id, 'kind', kind)) FROM (SELECT attachment_id, kind FROM (
        SELECT link.attachment_id, iif(a.duration_ms IS NULL, 'photo', 'voice') AS kind FROM request_attachments link JOIN attachments a ON a.id = link.attachment_id
        WHERE link.job_id = j.id AND ${readyAttachmentSql("a")}
        UNION ALL
        SELECT link.attachment_id, iif(a.duration_ms IS NULL, 'photo', 'voice') FROM open_request_attachments link
          JOIN attachments a ON a.id = link.attachment_id
        WHERE link.request_id = j.id AND ${readyAttachmentSql("a")}
      ) ORDER BY attachment_id)) END),
      'crew', json(CASE WHEN s.role = 'customer' AND j.state <> 'cancelled' THEN ${customerCrew} END),
      'cancellation', json(CASE WHEN s.role = 'customer' THEN ${cancelledVisit} END),
      'visits', json(CASE WHEN s.role = 'foreman' THEN ${foremanVisits} END),
      'foremanQuote', json(CASE WHEN s.role = 'foreman' THEN ${foremanVersion("quote")} END),
      'foremanChange', json(CASE WHEN s.role = 'foreman' THEN ${foremanVersion("change")} END),
      'foremanBill', json(CASE WHEN s.role = 'foreman' THEN ${foremanBill} END),
      'readyBill', json(CASE WHEN j.ready_bill_completion_id IS NOT NULL THEN ${readyBillDetails} END)` : ""}
    ${mode === "whole" ? `, ${customerRecords}` : ""}
    ${mode === "whole" ? `, 'handoffPreview', json(CASE WHEN j.state = 'open' AND ${liveProviderHandoff("s", "j.business_id")}
      ${linked ? "AND (SELECT visit_id FROM input) IS NULL" : ""}
      AND (${initialOffer} OR ${mayReoffer}) THEN ${handoffPreview} END)` : ""}
    ${detail ? `, 'today', json(${todayVisits(linked, mode === "whole")}),
      'review', json(CASE WHEN s.role = 'provider_admin' AND j.state = 'open' THEN (
        SELECT json_object('kind', candidate.kind, 'versionId', candidate.version_id, 'version', candidate.no,
          'submitted', json_object('at', candidate.submitted_at, 'by', ${displayName("author")}))
        FROM pending_reviews candidate JOIN accounts author ON author.id = candidate.author_id
        WHERE candidate.job_id = j.id
        ORDER BY candidate.due_at, candidate.id LIMIT 1) END),
      'canWithdrawHandoff', j.state = 'open' AND (${liveHandoff}) AND h.issuer_id = s.account_id
        AND h.incumbent_id IS j.accountable_foreman_membership_id AND ${liveProviderHandoff("s", "j.business_id")},
      'siteAddress', CASE WHEN s.role IN ('customer', 'foreman') THEN j.site_address END,
      'arrival', json(CASE WHEN s.role = 'foreman' THEN json_object('arrangement', coalesce(r.arrival_arrangement, 'to_be_arranged'),
        'contactName', r.arrival_contact_name, 'safeNote', r.safe_note) END)` : ""})`;
}

// Needs the job as `j`, its request as `r`, its requester as `customer` and the reader's scope as `s`.
const jobRequestPacket = `json_object(
  'submitted', json_object('at', r.submitted_at, 'by', ${displayName("customer")}),
  'originalText', r.original_text, 'originalLanguage', r.original_language,
  'translation', ${documentTranslation("request", "j.id", "s.account_id")},
  'attachments', json(${jsonRows(`json_object('attachmentId', a.id, 'durationMs', a.duration_ms,
    'availability', CASE WHEN ${readyAttachmentSql("a")}
      THEN 'available' ELSE 'unavailable' END)`,
  `FROM request_attachments link JOIN attachments a ON a.id = link.attachment_id
    WHERE link.job_id = j.id ORDER BY link.attachment_id`)}))`;

function intakePacket(detail: boolean, reply = "'available'"): string {
  return `json_object('source', 'handoff', ${headingSql("j", placeZone)}, ${journeySql("j", at)},
    'position', json_object('rank', 0, 'time', h.expires_at, 'id', h.id),
    'revision', j.revision, 'town', area.name, 'customerName', ${displayName("customer")}, 'handoff', ${handoffJson("h", at)}
    ${detail ? `, 'reply', ${reply}, 'request', json(CASE WHEN r.job_id IS NOT NULL THEN ${jobRequestPacket} END)` : ""})`;
}

const openJourney = "'state', 'open', 'quoted', 0, 'booked', 0, 'reached', 0, 'signedOff', 0, 'paymentMatched', 0";
const seatZone = `(SELECT area.site_zone FROM businesses b JOIN operating_areas area ON area.id = b.catchment_id
  WHERE b.id = s.business_id)`;

// Before a claim a seat sees the request, its files and a position rounded to about 1 km, in the zone the job
// would get from that seat's business. Nothing names the customer, the place or the arrival.
function openPacket(zone: string, detail: boolean): string {
  return `json_object('source', 'open', ${headingSql("o", zone)}, ${openJourney},
    'position', json_object('rank', 1, 'time', o.submitted_at, 'id', o.id), 'submittedAt', o.submitted_at,
    'approximatePin', json_object('latitude', round(p.pin ->> '$.latitude', 2), 'longitude', round(p.pin ->> '$.longitude', 2))
    ${detail ? `, 'request', json_object('submitted', json_object('at', o.submitted_at, 'by', NULL),
      'originalText', o.original_text, 'originalLanguage', o.original_language,
      'translation', ${documentTranslation("request", "o.id", "s.account_id")},
      'attachments', json(${jsonRows(`json_object('attachmentId', a.id, 'durationMs', a.duration_ms,
        'availability', CASE WHEN ${readyAttachmentSql("a")} THEN 'available' ELSE 'unavailable' END)`,
      `FROM open_request_attachments link JOIN attachments a ON a.id = link.attachment_id
        WHERE link.request_id = o.id ORDER BY link.attachment_id`)}))` : ""})`;
}
const openRowFrom = "JOIN open_requests o ON o.id = k.resource_id JOIN places p ON p.id = o.place_id";

const jobRowFrom = `JOIN reader s ON 1 ${jobFrom}
  LEFT JOIN request_rows r ON r.job_id = j.id
  LEFT JOIN visit_windows w ON w.id = j.window_id LEFT JOIN visits v ON v.id = w.visit_id ${joinVisitState}
  LEFT JOIN quote_versions q ON q.id = j.quote_id LEFT JOIN change_versions ch ON ch.id = j.change_id
  LEFT JOIN visit_windows offered ON offered.id = j.proposal_id LEFT JOIN job_handoffs h ON h.id = j.handoff_id`;
const intakeRowFrom = `JOIN job_handoffs h ON h.id = k.id JOIN jobs j ON j.id = h.job_id ${jobFrom}`;
// Each compound SELECT stays within D1's five-term limit. Foreman-only
// sources are empty for customers, even when sharing the same history cursor.
const foremanHistory = `foreman_jobs AS MATERIALIZED (
  SELECT j.* FROM visible_jobs j JOIN reader s ON s.role = 'foreman'
), foreman_versions AS MATERIALIZED (
  SELECT ver.job_id, ver.id AS version_id, ver.kind, ver.no, ver.state, ver.created_at, ver.author_id, review.submitted_at,
    CASE WHEN review.state = 'returned' THEN review.resolved_at END AS returned_at, review.resolved_by_id AS returned_by
  FROM foreman_jobs j CROSS JOIN reader s JOIN (
    SELECT q.id, q.job_id, 'quote' AS kind, q.no, q.state, NULL AS created_at, q.author_id, q.issued_at, review.id AS review_id
      FROM quote_versions q LEFT JOIN commercial_reviews review ON review.quote_version_id = q.id WHERE q.job_id = (SELECT job_id FROM input)
    UNION ALL
    SELECT ch.id, ch.job_id, 'change', ch.no, ch.state, ch.created_at, ch.author_id, ch.issued_at, review.id
      FROM change_versions ch LEFT JOIN commercial_reviews review ON review.change_version_id = ch.id WHERE ch.job_id = (SELECT job_id FROM input)
  ) ver ON ver.job_id = j.id LEFT JOIN commercial_reviews review ON review.id = ver.review_id WHERE ${foremanVersionVisible}
), closeout_events AS (
  SELECT j.id, c.id, 'completion_submitted', c.submitted_at, c.submitter_id FROM foreman_jobs j JOIN completions c ON c.job_id = j.id
  UNION ALL SELECT j.id, so.id, 'signed_off', so.at, so.approver_id FROM foreman_jobs j JOIN sign_offs so ON so.job_id = j.id
  UNION ALL SELECT j.id, b.id, 'bill_issued', b.issued_at, NULL FROM foreman_jobs j JOIN bills b ON b.job_id = j.id
  UNION ALL SELECT j.id, r.id, CASE WHEN r.kind = 'matched' THEN 'paid' ELSE 'payment_corrected' END, r.at, r.actor_id
    FROM foreman_jobs j JOIN bills b ON b.job_id = j.id JOIN paid_records r ON r.bill_id = b.id AND r.kind IN ('matched', 'corrected')
),`;
const historySql = (whole: boolean) => `${whole ? foremanHistory : ""} history_events(job_id, record_id, kind, stamp_at, actor_id) AS (
  SELECT * FROM (
    SELECT j.id, j.id, 'requested', r.submitted_at, j.requester_id FROM visible_jobs j JOIN request_rows r ON r.job_id = j.id
    UNION ALL SELECT j.id, q.id, 'quote_issued', q.issued_at, q.publisher_id FROM visible_jobs j JOIN quote_versions q ON q.job_id = j.id
    UNION ALL SELECT j.id, q.id, 'quote_approved', a.at, a.account_id FROM visible_jobs j
      JOIN quote_versions q ON q.job_id = j.id JOIN approvals a ON a.quote_version_id = q.id AND a.decision = 'approve'
    UNION ALL SELECT j.id, ch.id, 'change_issued', ch.issued_at, ch.publisher_id FROM visible_jobs j JOIN change_versions ch ON ch.job_id = j.id
  )
  UNION ALL SELECT j.id, w.id, CASE WHEN w.replaces_window_id IS NULL THEN 'visit_booked' ELSE 'visit_revised' END,
    w.confirmed_at, w.confirmed_by FROM visible_jobs j JOIN visits v ON v.job_id = j.id JOIN visit_windows w ON w.visit_id = v.id
  UNION ALL SELECT j.id, v.id, 'cancelled', v.cancelled_at, v.cancelled_by FROM visible_jobs j JOIN visits v ON v.job_id = j.id
  ${whole ? `UNION ALL SELECT job_id, version_id, kind || '_in_review', submitted_at, author_id FROM foreman_versions
  UNION ALL SELECT * FROM (
    SELECT job_id, version_id, kind || '_returned', returned_at, returned_by FROM foreman_versions
    UNION ALL SELECT j.id, ch.id, 'change_approved', a.at, a.account_id FROM foreman_jobs j
      JOIN change_versions ch ON ch.job_id = j.id JOIN approvals a ON a.change_version_id = ch.id AND a.decision = 'approve'
    UNION ALL SELECT * FROM closeout_events
  )` : ""}
), history AS (
  SELECT job_id, record_id, kind, stamp_at, actor_id, 0 AS rank, -stamp_at AS time, (kind || '-' || record_id) AS id
  FROM history_events WHERE stamp_at <= ${at}
)`;
const historyPacket = `json_object('jobId', e.job_id, 'recordId', e.record_id, 'kind', e.kind, 'at', e.stamp_at,
  'by', CASE WHEN a.id IS NOT NULL THEN ${displayName("a")} END, 'position', ${position("e")})`;

const eligibilityFrom = `FROM eligibility_checks e WHERE e.business_id = s.business_id AND ${currentCheck("e")}`;
const overviewPacket = `json_object(
  'business', json_object('id', s.business_id, 'publicName', s.business_name, 'state', s.business_state,
    'areaName', s.area_name, 'siteZone', s.site_zone),
  'eligibility', json_object('status', coalesce((SELECT ${eligibilityStatus("e")} ${eligibilityFrom}
    AND e.membership_id IS NULL ORDER BY e.checked_at DESC, e.id LIMIT 1), 'pending'),
    'pendingReviewCount', (SELECT count(*) ${eligibilityFrom} AND e.state = 'pending')),
  'offeredCount', totals.offered,
  'nextReplyAt', totals.next_reply_at,
  'unassignedCount', totals.unassigned,
  'commercialReviewCount', (SELECT count(*) FROM pending_reviews),
  'bills', json((SELECT json_object('openCount', count(*), 'totalMinor', coalesce(sum(invoice.total_minor), 0), 'currency', 'EUR')
    FROM bills invoice WHERE invoice.business_id = s.business_id AND invoice.state = 'issued' AND invoice.issued_at <= ${at}
      AND NOT EXISTS (SELECT 1 FROM paid_records record WHERE record.bill_id = invoice.id AND record.kind = 'matched'
        AND record.at <= ${at} AND NOT EXISTS (SELECT 1 FROM paid_records successor WHERE successor.prior_id = record.id)))),
  'stuck', json(${jsonRows(`json_object(${headingSql("j", placeZone)}, 'since', coalesce(h.ended_at, h.expires_at),
    'offeredTo', json_extract(${memberJson("h.recipient_id")}, '$.displayName'),
    'accountableForeman', json_extract(${memberJson("j.accountable_foreman_membership_id")}, '$.displayName'))`,
  `FROM sorted_jobs j JOIN job_handoffs h ON h.id = j.handoff_id ${jobFrom}
    WHERE j.state = 'open' AND j.handoff_stuck ORDER BY coalesce(h.ended_at, h.expires_at), j.id LIMIT ${pageSize}`)}))`;

// D1 allows a statement 50,000 cursors and SQLite compiles a CTE's body, with every CTE under it, again at each reference,
// MATERIALIZED or not, so `reader`, which everything references, holds only what everything needs.
const readScope = `reader AS MATERIALIZED (
  SELECT s.*, ${currentMembership("s", at)} AS membership_id,
    b.public_name AS business_name, b.state AS business_state, area.name AS area_name, area.site_zone
  FROM live_scope s CROSS JOIN input i LEFT JOIN businesses b ON b.id = s.business_id
  LEFT JOIN operating_areas area ON area.id = b.catchment_id
  WHERE (i.business_id IS NULL OR (s.role = 'provider_admin' AND s.business_id = i.business_id))
    AND (s.role = 'customer' OR ${currentMembership("s", at)} IS NOT NULL)
    AND (i.place_id IS NULL OR (s.role = 'customer' AND EXISTS (SELECT 1 FROM job_places p WHERE p.id = i.place_id)))
)`;

function read(access: SessionAccess, mode: ReadMode, options: {
  placeId?: string; id?: string; businessId?: string; segment?: Segment; position?: Position;
  link?: { job: string; visit: string; scope: string }; beside?: string;
} = {}): CommandStatement {
  const { placeId = null, id = null, businessId = null, segment = "active", position: cursor = { rank: -1, time: 0, id: "" }, link, beside } = options;
  const detail = mode === "whole" || mode === "today" || mode === "intake";
  const history = mode === "home" || mode === "whole";
  const customerSteps = mode !== "intake" && mode !== "overview";
  const isOverview = mode === "home" || mode === "overview";
  const jobFilter = detail ? "j.id = (SELECT job_id FROM input)"
    : placeId ? "j.place_id = (SELECT place_id FROM input)" : "1";
  const intakeFilter = mode === "intake" ? "j.id = (SELECT job_id FROM input)"
    : mode === "list" || mode === "home" ? "1" : "0";
  const openFilter = mode === "home" ? "1" : mode === "list" && segment === "incoming"
    ? "(1, o.submitted_at, o.id) > (SELECT rank, time, cursor_id FROM input)" : "0";
  const matching = segment === "past" ? "state <> 'open'" : segment === "needs_you" ? "needs_you" : "state = 'open'";
  const ordered = "rank, time, id";
  const selected = detail || mode === "place" ? "SELECT * FROM sorted_jobs" : mode === "list" ? `SELECT * FROM sorted_jobs j
    WHERE ${segment === "incoming" ? "0" : matching} AND ${after("j")} ORDER BY ${ordered} LIMIT ${pageSize + 1}`
    : `SELECT * FROM (SELECT j.*, row_number() OVER (PARTITION BY started ORDER BY visit_starts, id) AS visit_no
        ${mode === "home" ? `, row_number() OVER (PARTITION BY due ORDER BY decision_at NULLS LAST, id) AS due_no,
        row_number() OVER (PARTITION BY quoting ORDER BY submitted_at, id) AS quote_no` : ""}
      FROM (SELECT j.*, visit_starts <= ${at} AS started
        ${mode === "home" ? `, state = 'open' AND (decision_at IS NOT NULL OR sign_off_id IS NOT NULL
          OR EXISTS (SELECT 1 ${billWithPayment} WHERE bill.id = j.customer_bill_id AND ${paymentStatus} = 'due')) AS due,
        state = 'open' AND write_quote AS quoting` : ""} FROM sorted_jobs j) j)
      WHERE (started IS NOT NULL AND visit_no <= ${pageSize})
        ${mode === "home" ? `OR (due AND due_no <= ${pageSize}) OR (quoting AND quote_no <= ${pageSize})` : ""}
      ORDER BY ${ordered}`;
  const input = link
    ? `SELECT NULL, ${link.job}, NULL, -1, 0, '', ${link.visit} FROM link_scope ${link.scope}`
    : "VALUES (?, ?, ?, ?, ?, ?, NULL)";

  return scopedStatement(access, `,
    input(place_id, job_id, business_id, rank, time, cursor_id, visit_id) AS (${input}),
    job_places AS MATERIALIZED (${customerPlaces("live_scope", at)}), ${readScope},
    visible_jobs AS MATERIALIZED (
      SELECT j.id, j.reference, j.business_id, j.place_id, j.requester_id, j.request_operation_id,
        j.accountable_foreman_membership_id, j.trade, j.origin, j.state, j.revision, j.closed_at,
        j.site_alias, j.site_address
      FROM (${scopedJobIds("reader", "job_places", at, jobFilter)}) k JOIN jobs j ON j.id = k.resource_id
      ${mode === "home" || mode === "list" || mode === "place" ? `CROSS JOIN reader s WHERE NOT ${hiddenPastJob("s", at)}` : ""}
      UNION ALL
      SELECT j.id, j.reference, NULL, j.place_id, j.requester_id, j.request_operation_id, NULL, j.trade, 'plannearby', 'open', 0, NULL,
        p.alias, NULL
      FROM reader s JOIN job_places p ON s.role = 'customer' JOIN open_requests j ON j.place_id = p.id
      WHERE (${jobFilter}) AND (j.requester_id = s.account_id OR j.submitted_at >= p.history_from)
    ),
    visit_state AS MATERIALIZED (${visitState}),
    request_rows AS MATERIALIZED (
      SELECT r.job_id, r.original_text, r.original_language, r.arrival_arrangement, r.arrival_contact_name, r.safe_note, r.submitted_at
      FROM visible_jobs j JOIN requests r ON r.job_id = j.id WHERE j.business_id IS NOT NULL
      UNION ALL
      SELECT o.id, o.original_text, o.original_language, o.arrival_arrangement, o.arrival_contact_name, o.safe_note, o.submitted_at
      FROM visible_jobs j JOIN open_requests o ON o.id = j.id WHERE j.business_id IS NULL
    ),
    intake AS MATERIALIZED (
      SELECT h.id, 0 AS rank, h.expires_at AS time FROM (${scopedIntakeIds("reader", at, intakeFilter)}) k
      JOIN job_handoffs h ON h.id = k.resource_id
    ),
    open_intake AS MATERIALIZED (
      SELECT resource_id, 1 AS rank, submitted_at AS time FROM (${openRequestIds("reader", openFilter)})
      ORDER BY submitted_at, resource_id LIMIT ${pageSize + 1}
    ),
    pending_reviews AS MATERIALIZED (${pendingReviews}),
    review_deadlines AS (SELECT job_id, min(due_at) AS due_at FROM pending_reviews GROUP BY job_id),
    job_keys AS MATERIALIZED (
      SELECT j.*, s.role AS audience, r.submitted_at,
        ${link ? `CASE WHEN (SELECT visit_id FROM input) IS NOT NULL THEN (SELECT id FROM visit_windows w
          WHERE w.visit_id = (SELECT visit_id FROM input) AND w.state = 'confirmed') ELSE (${nextVisitId("j", at, true)}) END`
          : `(${nextVisitId("j", at, true)})`} AS window_id,
        CASE WHEN s.role = 'customer' THEN (${latestQuote}) END AS quote_id,
        CASE WHEN s.role = 'customer' THEN (${latestChange}) END AS change_id,
        CASE WHEN s.role = 'customer' AND j.state = 'open' THEN (${nextProposal}) END AS proposal_id,
        CASE WHEN s.role = 'provider_admin' THEN (${mode === "whole" ? latestHandoff("j.id", "h.id")
          : `SELECT h.id FROM job_handoffs h WHERE h.job_id = j.id AND h.offered_at <= ${at}
            ORDER BY h.state = 'offered' DESC, h.offered_at DESC, h.id DESC LIMIT 1`}) END AS handoff_id,
        review.due_at AS review_due,
        s.role = 'foreman' AND j.accountable_foreman_membership_id = s.membership_id AND NOT EXISTS (
          SELECT 1 FROM quote_versions q WHERE q.job_id = j.id AND q.state IN ('issued', 'approved', 'in_review')) AS write_quote
        ${mode === "list" || mode === "whole" ? `, CASE WHEN s.role = 'provider_admin' AND j.state = 'open'
          AND ${businessCapability("s.membership_id", "issue_bill", at)} THEN (${readyBillCompletion}) END AS ready_bill_completion_id` : ""}
        ${mode === "whole" || mode === "today" ? `, CASE WHEN s.role = 'foreman' AND j.state = 'open' THEN EXISTS (
          SELECT 1 FROM quote_versions q WHERE ${approvedVersion("j")} AND ${noWithdrawal()}) END AS approved_scope` : ""}
      FROM visible_jobs j CROSS JOIN reader s LEFT JOIN request_rows r ON r.job_id = j.id
      LEFT JOIN review_deadlines review ON review.job_id = j.id
    ),
    job_order AS (
      SELECT j.*, w.starts_at AS visit_starts, h.expires_at AS reply_at, (${liveHandoff}) AS offered_live, ${stuckHandoff} AS handoff_stuck,
        j.state = 'open' AND j.audience = 'provider_admin'
          AND (j.accountable_foreman_membership_id IS NULL OR (${liveHandoff}) OR ${stuckHandoff} OR j.review_due IS NOT NULL
            ${mode === "list" ? `OR j.ready_bill_completion_id IS NOT NULL OR ${providerUnpaid}` : ""}) AS needs_you,
        CASE WHEN j.audience = 'customer' AND j.state = 'open' THEN min(
          coalesce(CASE WHEN q.state = 'issued' AND q.expires_at > ${at} AND ${canApprove("q")} THEN q.expires_at END, 9007199254740991),
          coalesce(CASE WHEN ch.state = 'issued' AND ch.expires_at > ${at} AND ${canApprove("ch")} THEN ch.expires_at END, 9007199254740991),
          coalesce(offered.expires_at, 9007199254740991)) END AS decision_sort
        ${customerSteps ? ", p.state AS place_state, p.owner_id, p.named_approver_id" : ""}
      FROM job_keys j CROSS JOIN reader s JOIN places p ON p.id = j.place_id
      LEFT JOIN visit_windows w ON w.id = j.window_id LEFT JOIN job_handoffs h ON h.id = j.handoff_id
      LEFT JOIN quote_versions q ON q.id = j.quote_id LEFT JOIN change_versions ch ON ch.id = j.change_id
      LEFT JOIN visit_windows offered ON offered.id = j.proposal_id
    ), sorted_jobs AS MATERIALIZED (
      SELECT j.*, nullif(decision_sort, 9007199254740991) AS decision_at,
        ${customerSteps ? `CASE WHEN s.role = 'customer' THEN (${customerSignOff}) END AS sign_off_id,
        CASE WHEN s.role = 'customer' THEN (${customerBill}) END AS customer_bill_id,` : ""}
        ${segment === "past" || segment === "needs_you" ? "0" : `CASE WHEN visit_starts <= ${at} THEN 0
          WHEN visit_starts IS NOT NULL OR decision_sort < 9007199254740991 THEN 1 ELSE 2 END`} AS rank,
        ${segment === "past" ? `-coalesce((SELECT max(cancelled_at) FROM visits WHERE job_id = j.id), submitted_at, 0)`
          : segment === "needs_you" ? "coalesce(CASE WHEN offered_live OR handoff_stuck THEN reply_at END, review_due, submitted_at, 0)"
          : "coalesce(visit_starts, nullif(decision_sort, 9007199254740991), submitted_at, 0)"} AS time
      FROM job_order j CROSS JOIN reader s
    )${history ? `, ${historySql(mode === "whole")}` : ""}
    SELECT (SELECT json_object(
      'audience', s.role, 'businessName', s.business_name, 'siteZone', s.site_zone,
      'place', json(${mode === "home" ? `(SELECT ${placePacket("p")} FROM job_places p
        WHERE ${placeId ? "p.id = (SELECT place_id FROM input)" : "1"} ORDER BY p.owned DESC, p.id LIMIT 1)` : "null"}),
      'unread', json(${mode === "home" || mode === "list" ? unreadCounts("s.context_id") : "null"}),
      'offers', json(${mode === "home" ? `CASE WHEN s.role = 'worker'
        THEN ${workerHomeOffers("s.membership_id", "s.business_id")} ELSE '[]' END` : "'[]'"}),
      'jobs', json(${mode === "intake" ? "'[]'" : jsonRows(jobPacket(mode, !!link), `FROM (${selected}) j ${jobRowFrom} ORDER BY j.rank, j.time, j.id`)}),
      'incoming', json(${intakeFilter === "0" ? "'[]'" : jsonRows("u.payload", `FROM (
        SELECT ${intakePacket(mode === "intake")} AS payload, k.rank, k.time, k.id FROM intake k ${intakeRowFrom}
          ${mode === "intake" ? "CROSS JOIN reader s LEFT JOIN requests r ON r.job_id = j.id" : ""}
          WHERE ${mode === "list" ? segment === "incoming" ? after("k") : "0" : "1"}
        UNION ALL
        SELECT ${openPacket("s.site_zone", false)}, k.rank, k.time, k.resource_id FROM open_intake k ${openRowFrom} CROSS JOIN reader s
      ) u ORDER BY u.rank, u.time, u.id LIMIT ${pageSize + 1}`)}),
      'counts', json_object('active', totals.active, 'past', totals.past,
        'incoming', (SELECT count(*) FROM intake) + ${mode === "list" || mode === "home"
          ? `(SELECT count(*) FROM (SELECT 1 FROM (${openRequestIds("reader", "1")}) LIMIT 99))` : "0"},
        'needsYou', totals.needing, 'writeQuote', totals.quoting),
      'live', json(${mode !== "list" || (segment === "active" && cursor.rank < 0) ? "null" : `(SELECT ${jobPacket("list")} FROM sorted_jobs j ${jobRowFrom}
        WHERE j.visit_starts <= ${at} OR vs.status IS NOT NULL ORDER BY ${underwayFirst}, j.visit_starts, j.id LIMIT 1)`}),
      'history', json(${history ? `CASE WHEN s.role ${mode === "whole" ? "IN ('customer', 'foreman')" : "= 'customer'"} THEN ${jsonRows(historyPacket,
        `FROM history e LEFT JOIN accounts a ON a.id = e.actor_id WHERE ${after("e")} ORDER BY e.time, e.id LIMIT ${pageSize + 1}`)} ELSE '[]' END` : "'[]'"}),
      'overview', json(${isOverview ? `CASE WHEN s.role = 'provider_admin' THEN ${overviewPacket} END` : "null"})
    ) FROM reader s CROSS JOIN (SELECT count(*) FILTER (WHERE state = 'open') AS active, count(*) FILTER (WHERE state <> 'open') AS past,
        count(*) FILTER (WHERE needs_you) AS needing, count(*) FILTER (WHERE state = 'open' AND write_quote) AS quoting,
        count(*) FILTER (WHERE state = 'open' AND offered_live) AS offered, min(CASE WHEN state = 'open' AND offered_live THEN reply_at END) AS next_reply_at,
        count(*) FILTER (WHERE state = 'open' AND accountable_foreman_membership_id IS NULL) AS unassigned
      FROM sorted_jobs) totals${link ? " WHERE EXISTS (SELECT 1 FROM visible_jobs)" : ""}) AS value${beside ? `, ${beside}` : ""} FROM acting_session`,
  ...(link ? [] : [placeId, id, businessId, cursor.rank, cursor.time, cursor.id]));
}

export const readHome = (access: SessionAccess, placeId?: string) => read(access, "home", { placeId });
export const readJobs = (access: SessionAccess, segment: Segment, position: Position, placeId?: string) =>
  read(access, "list", { segment, position, placeId });
/** Every booking at a place its reader may open. `beside` is SQL for one more column of the row, over this statement's CTEs. */
export const readPlaceJobs = (access: SessionAccess, placeId: string, beside: string) => read(access, "place", { placeId, beside });
export const readJob = (access: SessionAccess, now: number, id: string, view: View, position: Position) =>
  read(view === "whole" ? withHandoffClock(access, now) : access, view, { id, position });

// Compose the regular authorized record read into the opaque-token statement.
// Only trusted SQL expressions reach here; user-supplied tokens remain bound.
// Read the one link_scope row through FROM under the caller's alias. Correlating to the caller's own row instead makes
// SQLite compile every CTE again at each reference, and workerd refuses the resulting program with SQLITE_NOMEM.
export function projectJobLinkSql(job: string, scope: string, visit: string): string {
  return `(SELECT value FROM (${read({
    sql: `WITH live_scope AS (SELECT ${scope}.account_id AS account_id, ${scope}.context_id AS context_id,
      ${scope}.role AS role, ${scope}.business_id AS business_id FROM link_scope ${scope}), acting_session AS (SELECT 1)`,
    params: [],
  }, "whole", { link: { job, visit, scope } }).sql}))`;
}

// Notification tokens open only the still-live offer. The authenticated
// resource lookup can also show a closed handoff to the accountable foreman.
export function projectIntakeLinkSql(handoff: string, scope: string): string {
  return `(WITH intake_scope AS (SELECT ${scope}.account_id AS account_id, ${scope}.context_id AS context_id, ${scope}.role AS role, ${scope}.business_id AS business_id)
    SELECT ${intakePacket(true)} FROM (SELECT resource_id AS id FROM (
      ${scopedIntakeIds("intake_scope", at, `h.id = ${handoff}`)}
    )) k ${intakeRowFrom} CROSS JOIN intake_scope s LEFT JOIN requests r ON r.job_id = j.id)`;
}

export function readHandoff(access: SessionAccess, id: string): CommandStatement {
  const reply = `CASE WHEN offered.resource_id IS NOT NULL THEN 'available'
    WHEN ${liveHandoff} THEN 'closed_elsewhere' ELSE 'closed' END`;
  return scopedStatement(access, `,
    handoff_input(id) AS (VALUES (?)),
    offered AS MATERIALIZED (${scopedIntakeIds("live_scope", at, "h.id = (SELECT id FROM handoff_input)")})
    SELECT (SELECT ${intakePacket(true, reply)} FROM handoff_input k ${intakeRowFrom}
      CROSS JOIN live_scope s LEFT JOIN offered ON offered.resource_id = h.id LEFT JOIN requests r ON r.job_id = j.id
      WHERE s.role = 'foreman' AND s.business_id = j.business_id AND h.offered_at <= ${at} AND (offered.resource_id IS NOT NULL
        OR j.accountable_foreman_membership_id = ${currentMembership("s", at)})) AS value FROM acting_session`, id);
}

// The hub's own scope decides who reads: the accountable foreman and a granted backup, never a former or another foreman.
export function readJobRequest(access: SessionAccess, id: string): CommandStatement {
  return scopedStatement(access, `, request_input(id) AS (VALUES (?)), job_places AS (${customerPlaces("live_scope", at)})
    SELECT (SELECT json_object('siteZone', ${placeZone}, 'request', ${jobRequestPacket})
      FROM (${scopedJobIds("live_scope", "job_places", at, "s.role = 'foreman' AND j.id = (SELECT id FROM request_input)")}) k
      JOIN jobs j ON j.id = k.resource_id JOIN requests r ON r.job_id = j.id ${jobFrom} CROSS JOIN live_scope s) AS value
    FROM acting_session`, id);
}

// Both the offer link and GET /requests/:r open a request only through the reader's claim seat.
export function projectOpenRequestLinkSql(request: string, scope: string): string {
  return `(WITH open_scope AS (SELECT ${scope}.account_id AS account_id, ${scope}.context_id AS context_id, ${scope}.role AS role, ${scope}.business_id AS business_id)
    SELECT ${openPacket(seatZone, true)} FROM (${openRequestIds("open_scope", `o.id = ${request}`)}) k ${openRowFrom}
    CROSS JOIN open_scope s)`;
}

export function readOpenRequest(access: SessionAccess, id: string): CommandStatement {
  return scopedStatement(access, `, open_input(id) AS (VALUES (?))
    SELECT (SELECT ${openPacket(seatZone, true)} FROM (${openRequestIds("live_scope", "o.id = (SELECT id FROM open_input)")}) k
      ${openRowFrom} CROSS JOIN live_scope s) AS value FROM acting_session`, id);
}

export const readJobsBusinessOverview = (access: SessionAccess, businessId: string) =>
  read(access, "overview", { businessId });

interface Published {
  versionId: string; minor: number; issuedAt: number; expiresAt: number; by: string; canApprove: number | null;
}
interface Proposed {
  id: string; proposedAt: number; expiresAt: number; revised: number; by: string;
}
// Only an unclaimed request, which has no business yet, lacks a zone.
interface Heading { jobId: string; reference: string; title: string | null; siteZone: string | null }
interface Member { membershipId: string; displayName: string }
interface Handoff { handoffId: string; expiresAt: number }
interface Stamp { at: number; by: string | null }
interface ShiftSlots { shiftId: string; slotIds: string[] }
interface VisitStaffing { shifts?: ShiftSlots[]; vacantSlotId?: string | null }
type CustomerJobVisit = NonNullable<Extract<Extract<JobDetail, { audience: "customer" }>["job"], { view: "whole" }>["visit"]>;
type DetailedVisit = VisitRow & VisitStaffing & { opening?: { summary: Omit<CustomerJobVisit, "visitId"> | null } | null };
type InvoiceAmount = { minor: number; currency: "EUR" };
interface ProviderInvoice {
  billId: string; number: string; total: InvoiceAmount; expectedPriorId: string | null; canRecordPaid: boolean;
  outcome: { status: "due" | "checking" } | { status: "paid"; recorded: Stamp; matched: InvoiceAmount };
}
interface ReadyBill {
  number: string; total: InvoiceAmount;
  lines: { originalLabel: string; originalLanguage: string; netMinor: number; taxMinor: number }[];
}
interface Job extends Heading, JourneyRow {
  position: Position; revision: number; place: { placeId: string; alias: string }; providerName: string | null; customerName: string;
  next: VisitRow | null; finalAt: number | null; foreman: Member | null; handoff: Handoff | null;
  quote: (Published & { version: number; state: QuoteVersionState; approved?: Stamp | null }) | null;
  change: (Published & { state: ChangeVersionState }) | null; proposal: Proposed | null;
  approver: string | null; writeQuote: number; openChange: number; today?: DetailedVisit[];
  crewGap?: number; openProblem?: number; unpaidBill?: number;
  isRequester?: number; media?: { attachmentId: string; kind: "photo" | "voice" }[] | null;
  crew?: { leadName: string | null; count: number } | null; cancellation?: Stamp | null;
  signOff?: { completionId: string; submittedAt: number; by: string | null } | null;
  customerBill?: { billId: string; minor: number; issuedAt: number; dueAt: number; status: BillPaymentStatus } | null;
  rating?: JobRatingState | null; requestText?: JobRequestText | null; canReport?: number | null; chatThreadId?: string | null;
  completion?: Omit<JobCompletionSummary, "canSignOff"> | null; cases?: JobCaseSummary[] | null;
  openCase?: Pick<JobCaseSummary, "caseId" | "state"> | null;
  visits?: (VisitStaffing & { visitId: string })[];
  foremanQuote?: { versionId: string; no: number; state: QuoteVersionState } | null;
  foremanChange?: { versionId: string; no: number; state: ChangeVersionState } | null;
  foremanBill?: { state: "none" | "draft" | "sent" | "paid_recorded"; total: { minor: number; currency: "EUR" } | null };
  providerInvoice?: ProviderInvoice | null;
  readyToBill?: number; readyBill?: ReadyBill | null;
  handoffPreview?: Extract<Extract<JobDetail, { audience: "provider_admin" }>["job"], { view: "whole" }>["handoffPreview"];
  siteAddress?: string | null; arrival?: unknown; review?: unknown; canWithdrawHandoff?: number | null;
}
interface RequestRow {
  submitted: { at: number; by: string | null }; originalText: string | null; originalLanguage: string | null;
  translation: JobRequest["request"]["translation"];
  attachments: { attachmentId: string; durationMs: number | null; availability: "available" | "unavailable" }[];
}
export interface Intake extends Heading, JourneyRow {
  source: "handoff"; position: Position; town: string; customerName: string; handoff: Handoff; revision: number;
  reply: "available" | "closed_elsewhere" | "closed"; request?: RequestRow | null;
}
export interface OpenIntake extends Heading, JourneyRow {
  source: "open"; position: Position; submittedAt: number; approximatePin: { latitude: number; longitude: number };
  request?: RequestRow;
}
interface Moment { position: Position; kind: string; jobId: string; recordId: string; at: number; by: string | null }
interface Overview {
  business: unknown; eligibility: unknown; offeredCount: number; nextReplyAt: number | null;
  stuck: (Heading & { since: number; offeredTo: string; accountableForeman: string | null })[];
  unassignedCount: number; commercialReviewCount: number;
  bills: { openCount: number; totalMinor: number; currency: "EUR" };
}
export interface ReadRows {
  audience: "customer" | "foreman" | "provider_admin" | "worker"; siteZone: string | null; businessName: string | null;
  unread: UnreadCounts | null; // Counted only for Now and Bookings.
  place: { placeId: string; alias: string } | null;
  offers: Extract<HomeProjection, { audience: "worker" }>["offers"];
  jobs: Job[]; incoming: (Intake | OpenIntake)[];
  counts: { active: number; past: number; incoming: number; needsYou: number; writeQuote: number };
  live: Job | null; history: Moment[]; overview: Overview | null;
}

export const decodeJobRows = (value: string) => JSON.parse(value) as ReadRows;
const heading = ({ jobId, reference, title, siteZone }: Heading) => ({ jobId, reference, title, siteZone });
const overviewHeading = (job: Heading) => ({ ...heading(job), title: job.title ?? job.reference });
const action = <Kind extends string>(kind: Kind, recordId: string | null = null, at: number | null = null, waitingOn: string | null = null) =>
  ({ kind, recordId, at, waitingOn });
// A crew on the road counts as live before the booked start: the customer learns it from the same list.
const isLive = (visit: VisitRow | null, now: number): boolean => !!visit && !visit.finished && (!!visit.live?.status || (visit.startsAt <= now && now < visit.endsAt));
const travelling = (job: Job) => Number(job.next?.live?.status === "on_the_way");
// `underwayFirst` across jobs that were read in another order.
const liveJobs = (jobs: Job[], now: number) => jobs.filter((job) => isLive(job.next, now)).sort((a, b) =>
  travelling(b) - travelling(a) || (b.next?.live?.at ?? 0) - (a.next?.live?.at ?? 0));
const days = new Map<string, Intl.DateTimeFormat>();

function onSiteDay(visit: VisitRow, siteZone: string, now: number): boolean {
  if (visit.startsAt <= now && now < visit.endsAt) return true;
  let formatter = days.get(siteZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", { timeZone: siteZone, year: "numeric", month: "numeric", day: "numeric" });
    days.set(siteZone, formatter);
  }
  const day = formatter.format(now);
  return formatter.format(visit.startsAt) === day || formatter.format(visit.endsAt - 1) === day;
}

function projectBooking(row: VisitRow) {
  // The customer learns that the crew set off and that somebody is there, never who or when they arrive: no name, no arrival band.
  // An arrival under review leaves no stamp, so it never reaches here.
  if (row.live?.status) return { ...booking(row), status: row.live.status, step: row.live.status, arrival: null, nextUpdateAt: null, source: { at: row.live.at, by: null } };
  // A confirmed window supports the booking status, not a crew/attendance milestone.
  return { ...booking(row), status: "confirmed" as const, step: null, arrival: null, nextUpdateAt: null, source: { at: row.at, by: row.by } };
}

function customerStep(job: Job, now: number) {
  if (job.state === "closed" && job.rating === "open") return action("rate_job");
  if (job.state !== "open") return null;
  if (job.providerName === null) return action("wait_for_provider");
  const { quote, proposal, change, next, approver, signOff, customerBill } = job;
  if (change?.state === "issued" && change.expiresAt > now) return change.canApprove
    ? action("review_change", change.versionId, change.expiresAt) : action("wait_for_approver", null, null, approver);
  if (proposal?.revised) return action("review_revised_visit", proposal.id, proposal.expiresAt);
  if (signOff) return action("sign_off", signOff.completionId);
  if (customerBill?.status === "due") return action("see_bill", customerBill.billId, customerBill.dueAt);
  if (quote?.state === "issued" && quote.expiresAt > now) return quote.canApprove
    ? action("review_quote", quote.versionId, quote.expiresAt) : action("wait_for_approver", null, null, approver);
  if (next) return action("visit", next.visitId, next.startsAt);
  if (proposal) return action("pick_window", proposal.id, proposal.expiresAt);
  if (quote?.state === "approved") return job.signedOff || customerBill || job.completion?.state === "submitted" ? null : action("wait_for_windows");
  return action("wait_for_quote");
}

function customerDecisions(job: Job, now: number) {
  if (job.state !== "open") return [];
  const { change, quote, proposal, signOff, customerBill } = job;
  const common = { ...heading(job), place: job.place, journey: journey(job) };
  return [
    ...(quote?.state === "issued" && quote.canApprove && quote.expiresAt > now ? [{ ...common, kind: "review_quote",
      recordId: quote.versionId, amount: { minor: quote.minor, currency: "EUR" }, sent: { at: quote.issuedAt, by: quote.by }, dueAt: quote.expiresAt }] : []),
    ...(change?.state === "issued" && change.canApprove && change.expiresAt > now ? [{ ...common, kind: "review_change",
      recordId: change.versionId, amount: change.minor < 0 ? null : { minor: change.minor, currency: "EUR" },
      sent: { at: change.issuedAt, by: change.by }, dueAt: change.expiresAt }] : []),
    ...(proposal ? [{ ...common, kind: proposal.revised ? "review_revised_visit" : "pick_window", recordId: proposal.id,
      amount: null, sent: { at: proposal.proposedAt, by: proposal.by }, dueAt: proposal.expiresAt }] : []),
    ...(signOff ? [{ ...common, kind: "sign_off", recordId: signOff.completionId, amount: null,
      sent: { at: signOff.submittedAt, by: signOff.by }, dueAt: null }] : []),
    ...(customerBill?.status === "due" ? [{ ...common, kind: "see_bill", recordId: customerBill.billId,
      amount: { minor: customerBill.minor, currency: "EUR" }, sent: { at: customerBill.issuedAt, by: null }, dueAt: customerBill.dueAt }] : []),
  ];
}

function foremanStep(job: Job, visit = job.next, staffing?: VisitStaffing) {
  if (job.state !== "open") return null;
  if (visit) {
    staffing ??= job.visits?.find(({ visitId }) => visitId === visit.visitId);
    const slotId = staffing?.vacantSlotId;
    const shift = slotId && staffing?.shifts?.find(({ slotIds }) => slotIds.includes(slotId));
    return shift ? action("assign_crew", shift.shiftId, visit.startsAt) : action("visit", visit.visitId, visit.startsAt);
  }
  return job.writeQuote ? action("write_quote", job.jobId) : null;
}
const card = (job: Job) => ({ ...heading(job), state: job.state, place: job.place, journey: journey(job),
  nextVisit: job.next && booking(job.next), finalAt: job.finalAt });
const customerCard = (job: Job, now: number) => ({ ...card(job), providerName: job.providerName, nextStep: customerStep(job, now), live: isLive(job.next, now) });
function foremanCard(job: Job, now: number) {
  const flags: string[] = [];
  if (job.crewGap) flags.push("crew_gap");
  if (job.openChange) flags.push("open_change");
  if (job.openProblem) flags.push("open_problem");
  if (job.unpaidBill || job.foremanBill?.state === "sent") flags.push("unpaid_bill");
  return { ...card(job), customerName: job.customerName, nextStep: foremanStep(job), live: isLive(job.next, now), flags };
}
const providerCard = (job: Job) => ({ ...card(job), accountableForeman: job.foreman, handoff: job.handoff, readyToBill: Boolean(job.readyToBill) });
function providerLive(job: Job, now: number) {
  const next = job.next;
  if (!next || !isLive(next, now)) return null;
  return { ...overviewHeading(job), step: "confirmed", since: next.at, sharedBy: null,
    accountableForeman: job.foreman?.displayName ?? null, crewSize: 0 };
}
const customerLive = (job: Job, visit: VisitRow) => ({ ...heading(job), place: job.place, providerName: job.providerName, journey: journey(job),
  crewName: null, visit: projectBooking(visit) });
const foremanLive = (job: Job, visit: VisitRow) => ({ ...heading(job), place: job.place, customerStatus: null, crew: [], visit: projectBooking(visit) });
const incomingCard = (row: Intake | OpenIntake) => row.source === "open"
  ? { ...heading(row), source: row.source, journey: journey(row), submittedAt: row.submittedAt, approximatePin: row.approximatePin }
  : { ...heading(row), source: row.source, town: row.town, customerName: row.customerName, handoff: row.handoff, journey: journey(row) };
const moment = ({ at, by, jobId, recordId, kind }: Moment) => ({ at, by, jobId, recordId, kind });
function projectHistory(items: Moment[]) {
  const pagination = page(items);
  return { items: items.map(moment), page: pagination };
}
const unreadFields = ({ notices, jobs, sessions }: UnreadCounts) => ({ unreadCount: notices, unreadMessages: { jobs, sessions } });

export function projectJobsBusinessOverview(rows: ReadRows, now: number) {
  if (!rows.overview) return null;
  const { business, eligibility, offeredCount, nextReplyAt, stuck, unassignedCount, commercialReviewCount, bills } = rows.overview;
  const upcoming = rows.jobs.find((job) => job.next && job.next.startsAt > now);
  const current = rows.jobs.find((job) => isLive(job.next, now));
  return {
    business, eligibility, unassignedCount, commercialReviewCount, liveJob: current ? providerLive(current, now) : null,
    nextVisit: upcoming ? { ...overviewHeading(upcoming), startsAt: upcoming.next!.startsAt, endsAt: upcoming.next!.endsAt } : null,
    handoffs: { offeredCount, nextReplyAt, stuck: stuck.map((job) => ({ ...job, title: job.title ?? job.reference })) },
    bills,
  };
}

export function projectHome(rows: ReadRows, now: number) {
  const { audience, businessName, siteZone, jobs, incoming, counts } = rows;
  const unread = unreadFields(rows.unread!);
  switch (audience) {
    case "customer": {
      const live = liveJobs(jobs, now);
      const upcoming = jobs.filter((job) => job.next && job.next.startsAt > now && !isLive(job.next, now));
      // Installed apps head Now with this place and do not name the one of a live visit.
      return { audience, ...unread, place: live[0]?.place ?? upcoming[0]?.place ?? rows.place,
        liveVisits: live.map((job) => customerLive(job, job.next!)),
        decisions: jobs.flatMap((job) => customerDecisions(job, now)).sort((a, b) =>
          (a.dueAt ?? Number.MAX_SAFE_INTEGER) - (b.dueAt ?? Number.MAX_SAFE_INTEGER) || a.sent.at - b.sent.at),
        upcoming: upcoming.map((job) => customerCard(job, now)),
        recent: rows.history.slice(0, pageSize).map(moment),
      };
    }
    case "foreman": {
      const future = jobs.filter((job) => job.next && job.next.startsAt > now && !isLive(job.next, now));
      // Only a claimed job has visits, and every claimed job has its business's zone.
      const today = future.filter((job) => onSiteDay(job.next!, job.siteZone!, now));
      const needsYou = incoming.map((row) => ({ ...heading(row), action: row.source === "open"
        ? action("claim_job", row.jobId, row.submittedAt) : action("accept_job", row.handoff.handoffId, row.handoff.expiresAt) }));
      return { audience, ...unread, businessName, siteZone, gaps: [],
        liveVisits: liveJobs(jobs, now).map((job) => foremanLive(job, job.next!)),
        laterVisits: (today.length ? today : future.slice(0, 1)).map((job) => foremanCard(job, now)),
        needsYou: [...needsYou, ...jobs.flatMap((job) => job.state === "open" && job.writeQuote
          ? [{ ...heading(job), action: action("write_quote", job.jobId) }] : [])],
        needsYouCount: counts.incoming + counts.writeQuote,
      };
    }
    case "provider_admin": return { audience, ...unread, overview: projectJobsBusinessOverview(rows, now) };
    case "worker": return { audience, ...unread, businessName, siteZone, assignment: null, offers: rows.offers, openToCoverUntil: null };
  }
}

export const projectPlaceJobs = (rows: ReadRows, now: number) => new Map(rows.jobs.map((job) => {
  const { journey, nextStep, live } = customerCard(job, now);
  return [job.jobId, { journey, nextStep, live }] as const;
}));

export function projectJobs(rows: ReadRows, segment: Segment, now: number) {
  const { audience, siteZone, businessName, jobs, incoming, counts } = rows;
  if ((segment === "incoming" && audience !== "foreman") || (segment === "needs_you" && audience !== "provider_admin")) return null;
  const live = rows.live ?? liveJobs(jobs, now)[0];
  const pagination = page(segment === "incoming" ? incoming : jobs);
  const unread = unreadFields(rows.unread!);
  switch (audience) {
    case "customer": return { audience, segment, ...unread, page: pagination,
      activeCount: counts.active, pastCount: counts.past, items: jobs.map((job) => customerCard(job, now)),
      live: live?.next ? customerLive(live, live.next) : null,
    };
    case "foreman": return { audience, businessName, siteZone, ...unread, page: pagination,
      incomingCount: counts.incoming, activeCount: counts.active, pastCount: counts.past,
      live: live?.next ? { ...heading(live), visit: projectBooking(live.next) } : null,
      list: { segment, items: segment === "incoming" ? incoming.map(incomingCard) : jobs.map((job) => foremanCard(job, now)) },
    };
    case "provider_admin": return { audience, segment, businessName, siteZone, ...unread, page: pagination,
      needsYouCount: counts.needsYou, activeCount: counts.active, pastCount: counts.past, items: jobs.map(providerCard),
      unpaidBills: jobs.flatMap((job) => {
        const bill = job.providerInvoice;
        return bill && bill.outcome.status !== "paid" ? [{ ...heading(job), billId: bill.billId, number: bill.number,
          total: bill.total, status: bill.outcome.status, expectedPriorId: bill.expectedPriorId, canRecordPaid: bill.canRecordPaid }] : [];
      }),
    };
    case "worker": return { audience, segment, siteZone, ...unread, page: pagination, items: [] };
  }
}

function requestDetail(request: RequestRow) {
  const voice = request.attachments.find(({ durationMs }) => durationMs !== null);
  return {
    submitted: request.submitted, originalText: request.originalText, originalLanguage: request.originalLanguage,
    attachmentIds: request.attachments.map(({ attachmentId }) => attachmentId), translation: request.translation,
    photos: request.attachments.flatMap(({ attachmentId, durationMs, availability }) => durationMs === null ? [{ attachmentId, availability }] : []),
    originalVoice: voice ? { ...voice, language: request.originalLanguage } : null,
  };
}

export function projectIntake(row: Intake | undefined) {
  if (!row) return null;
  return { audience: "foreman", job: { ...incomingCard(row), view: "intake", revision: row.revision,
    request: row.request ? requestDetail(row.request) : null, reply: row.reply, chatThreadId: null } };
}

export function projectOpenRequest(row: OpenIntake | null) {
  return row?.request ? { audience: "foreman", job: { ...incomingCard(row), view: "open", request: requestDetail(row.request) } } : null;
}

export function projectJobRequest(value: string) {
  const { siteZone, request } = JSON.parse(value) as { siteZone: string; request: RequestRow };
  return { siteZone, request: requestDetail(request) };
}

export const projectHandoff = (value: string) => projectIntake(JSON.parse(value) as Intake);

export function projectJob(rows: ReadRows, view: View, now: number, exactVisit = false) {
  const { audience } = rows;
  if (view === "intake") {
    const row = rows.incoming[0];
    return audience === "foreman" && row?.source === "handoff" ? projectIntake(row) : null;
  }
  const job = rows.jobs[0];
  if (!job) return null;
  const visits = job.state === "cancelled" ? [] : job.today ?? [];
  const inTrip = (visit: VisitRow) => !visit.finished && withinVisitTrip(visit, now);
  const siteToday = (visit: VisitRow) => onSiteDay(visit, job.siteZone!, now);
  // The same visit as Now and Bookings. Without one, work that outlasted its trip keeps its place here until it is finished.
  const today = exactVisit ? visits[0] : visits.find((visit) => visit.visitId === job.next?.visitId && (inTrip(visit) || siteToday(visit)))
    ?? visits.find(({ live }) => live) ?? visits.find(inTrip) ?? visits.find(siteToday);
  const trip = today && (today.live || inTrip(today)) ? { tripVisit: booking(today) } : {};
  const others = visits.flatMap((visit) => visit.live && visit !== today && (audience !== "customer" || visit.opening)
    ? [{ ...booking(visit), status: visit.live.status }] : []);
  const otherLiveVisits = others.length ? { otherLiveVisits: others } : {};
  switch (audience) {
    case "customer": {
      const { quote, change, completion, customerBill } = job;
      if (view === "today") return today ? { audience, job: { ...customerLive(job, today), view,
        nextStep: customerStep(job, now), crewNames: [] } } : null;
      return { audience, job: { ...customerCard(job, now), view, revision: job.revision, hasTodayView: !!today,
        ...(today?.opening ? { todayVisitId: today.visitId, ...trip } : {}), ...otherLiveVisits,
        ...(today?.opening?.summary ? { visit: { visitId: today.visitId, ...today.opening.summary } } : {}),
        attachmentIds: job.media?.map(({ attachmentId }) => attachmentId) ?? [],
        ...(job.isRequester && job.media ? { requestMedia: job.media } : {}),
        quote: quote && { versionId: quote.versionId, version: quote.version, state: quote.state, total: { minor: quote.minor, currency: "EUR" },
          sent: { at: quote.issuedAt, by: quote.by }, approved: quote.approved ?? null },
        change: change && { versionId: change.versionId, state: change.state, delta: { minor: change.minor, currency: "EUR" } },
        foremanName: job.crew ? job.foreman?.displayName ?? null : null, crew: job.crew, cancellation: job.cancellation,
        chatThreadId: job.chatThreadId,
        // An unclaimed request keeps no copy, which is not the same as an address that was not recorded.
        ...(job.providerName === null ? {} : { siteAddress: job.siteAddress ?? null }),
        completion: completion && { ...completion, canSignOff: job.signOff?.completionId === completion.completionId },
        bill: customerBill && { billId: customerBill.billId, total: { minor: customerBill.minor, currency: "EUR" }, status: customerBill.status },
        openCase: job.openCase, cases: job.cases, rating: job.rating, requestText: job.requestText, canReport: Boolean(job.canReport),
        history: projectHistory(rows.history),
      } };
    }
    case "foreman": {
      if (view === "today") {
        if (!today) return null;
        const live = foremanLive(job, today);
        return { audience, job: { ...live, view, revision: job.revision, gap: null,
          visit: { ...live.visit, shifts: today.shifts, vacantSlotId: today.vacantSlotId }, nextStep: foremanStep(job, today, today) } };
      }
      return { audience, job: {
        ...foremanCard(job, now), view, revision: job.revision,
        // Installed apps require `address`; only `siteAddress` can say that it was not recorded.
        address: job.siteAddress ?? "—", siteAddress: job.siteAddress ?? null, arrival: job.arrival, chatThreadId: null,
        ...trip, ...otherLiveVisits, visits: job.visits, quote: job.foremanQuote, change: job.foremanChange, bill: job.foremanBill, history: projectHistory(rows.history),
      } };
    }
    case "provider_admin": return view === "today" ? today && { audience, job: { ...providerCard(job), view, live: providerLive(job, now) } }
      : { audience, job: { ...providerCard(job), view, revision: job.revision, bill: job.providerInvoice ?? null, commercialReview: job.review,
        canWithdrawHandoff: Boolean(job.canWithdrawHandoff), handoffPreview: job.handoffPreview ?? null, readyBill: job.readyBill ?? null } };
    case "worker": return null; // No confirmed assignment can exist before staffing is installed.
  }
}
