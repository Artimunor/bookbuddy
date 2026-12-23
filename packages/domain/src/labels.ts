const tradeKeys = {
  carpentry: "shared.trade.carpentry",
  electrical: "shared.trade.electrical",
  plumbing: "shared.trade.plumbing",
  painting: "shared.trade.painting",
  locksmith: "shared.trade.locksmith",
  general: "shared.trade.general",
  other: "shared.trade.other",
} as const;

const categoryKeys = {
  pilates: "shared.sessionCategory.pilates",
  massage: "shared.sessionCategory.massage",
  "sport-coaching": "shared.sessionCategory.sportCoaching",
  sport_coaching: "shared.sessionCategory.sportCoaching",
  tours: "shared.sessionCategory.tours",
} as const;

// Keyed by the kind the server writes into notifications, one label per kind; `notifications/policy.ts` is the
// authority on which kinds exist.
const noticeKeys = {
  chat_message: "shared.notice.chatMessage",
  job_handoff_offered: "shared.notice.jobHandoffOffered",
  job_request_offered: "shared.notice.jobRequestOffered",
  job_request_claimed: "shared.notice.jobRequestClaimed",
  assignment_offer: "shared.notice.assignmentOffer",
  assignment_withdrawn: "shared.notice.assignmentWithdrawn",
  cover_offer: "shared.notice.coverOffer",
  assignment_dropped: "shared.notice.assignmentDropped",
  cover_accepted: "shared.notice.coverAccepted",
  assignment_confirmed: "shared.notice.assignmentConfirmed",
  assignment_declined: "shared.notice.assignmentDeclined",
  commercial_approved: "shared.notice.commercialApproved",
  commercial_declined: "shared.notice.commercialDeclined",
  commercial_returned: "shared.notice.commercialReturned",
  job_handoff_accepted: "shared.notice.jobHandoffAccepted",
  job_handoff_declined: "shared.notice.jobHandoffDeclined",
  job_handoff_withdrawn: "shared.notice.jobHandoffWithdrawn",
  visit_window_confirmed: "shared.notice.visitWindowConfirmed",
  visit_windows_offered: "shared.notice.visitWindowsOffered",
  visit_window_withdrawn: "shared.notice.visitWindowWithdrawn",
  visit_reschedule_requested: "shared.notice.visitRescheduleRequested",
  visit_cancelled: "shared.notice.visitCancelled",
  visit_live: "shared.notice.visitLive",
  crew_departed: "shared.notice.crewDeparted",
  quote_ready: "shared.notice.quoteReady",
  change_ready: "shared.notice.changeReady",
  commercial_review_due: "shared.notice.commercialReviewDue",
  bill_issued: "shared.notice.billIssued",
  bill_paid: "shared.notice.billPaid",
  bill_due: "shared.notice.billDue",
  bill_checking: "shared.notice.billChecking",
  bill_collection_deferred: "shared.notice.billCollectionDeferred",
  bill_collection_released: "shared.notice.billCollectionReleased",
  completion_ready: "shared.notice.completionReady",
  sign_off_reminder: "shared.notice.signOffReminder",
  sign_off_follow_up: "shared.notice.signOffFollowUp",
  case_opened: "shared.notice.caseOpened",
  case_updated: "shared.notice.caseUpdated",
  case_provider_packet: "shared.notice.caseProviderPacket",
  case_acknowledgement_due: "shared.notice.caseAcknowledgementDue",
  case_update_due: "shared.notice.caseUpdateDue",
  availability_corrected: "shared.notice.availabilityCorrected",
  session_booking_updated: "shared.notice.sessionBookingUpdated",
  session_host_arranging: "shared.notice.sessionHostArranging",
  session_host_changed: "shared.notice.sessionHostChanged",
  session_change_withdrawn: "shared.notice.sessionChangeWithdrawn",
  session_change_proposed: "shared.notice.sessionChangeProposed",
  invitation: "shared.notice.invitation",
  place_invite: "shared.notice.placeInvite",
  place_transfer: "shared.notice.placeTransfer",
} as const;

/** Wire codes are open strings; never display an unknown code as product copy. */
export function tradeLabelKey(trade: string | null | undefined) {
  return trade && Object.hasOwn(tradeKeys, trade) ? tradeKeys[trade as keyof typeof tradeKeys] : "shared.trade.unspecified";
}

export function sessionCategoryLabelKey(category: string | null | undefined) {
  return category && Object.hasOwn(categoryKeys, category) ? categoryKeys[category as keyof typeof categoryKeys] : "shared.sessionCategory.other";
}

/** Notice kinds are open strings and a newer server may write one this build lacks; those read as a neutral update. */
export function noticeLabelKey(kind: string | null | undefined) {
  return kind && Object.hasOwn(noticeKeys, kind) ? noticeKeys[kind as keyof typeof noticeKeys] : "shared.notice.generic";
}
