import catalogs from "./generated/shared";
import { bindTranslator, createNamespace } from "./translator";
import type { MessageKey } from "./generated/types";

export const sharedNamespace = createNamespace(catalogs);
export const createSharedTranslator = bindTranslator<"shared">(sharedNamespace);

type SharedEnumLabelKey = Extract<MessageKey<"shared">, `shared.trade.${string}` | `shared.sessionCategory.${string}`>;

export function sharedEnumLabel(t: (key: SharedEnumLabelKey) => string, key: SharedEnumLabelKey): string {
  switch (key) {
    case "shared.trade.carpentry": return t("shared.trade.carpentry");
    case "shared.trade.electrical": return t("shared.trade.electrical");
    case "shared.trade.plumbing": return t("shared.trade.plumbing");
    case "shared.trade.painting": return t("shared.trade.painting");
    case "shared.trade.locksmith": return t("shared.trade.locksmith");
    case "shared.trade.general": return t("shared.trade.general");
    case "shared.trade.other": return t("shared.trade.other");
    case "shared.trade.unspecified": return t("shared.trade.unspecified");
    case "shared.sessionCategory.pilates": return t("shared.sessionCategory.pilates");
    case "shared.sessionCategory.massage": return t("shared.sessionCategory.massage");
    case "shared.sessionCategory.sportCoaching": return t("shared.sessionCategory.sportCoaching");
    case "shared.sessionCategory.tours": return t("shared.sessionCategory.tours");
    case "shared.sessionCategory.other": return t("shared.sessionCategory.other");
  }
}

type SharedNoticeLabelKey = Extract<MessageKey<"shared">, `shared.notice.${string}`>;

// Spelled out so the usage check can see each literal key; a dynamic t() call is rejected.
export function sharedNoticeLabel(t: (key: SharedNoticeLabelKey) => string, key: SharedNoticeLabelKey): string {
  switch (key) {
    case "shared.notice.assignmentConfirmed": return t("shared.notice.assignmentConfirmed");
    case "shared.notice.assignmentDeclined": return t("shared.notice.assignmentDeclined");
    case "shared.notice.assignmentDropped": return t("shared.notice.assignmentDropped");
    case "shared.notice.assignmentOffer": return t("shared.notice.assignmentOffer");
    case "shared.notice.assignmentWithdrawn": return t("shared.notice.assignmentWithdrawn");
    case "shared.notice.availabilityCorrected": return t("shared.notice.availabilityCorrected");
    case "shared.notice.billChecking": return t("shared.notice.billChecking");
    case "shared.notice.billCollectionDeferred": return t("shared.notice.billCollectionDeferred");
    case "shared.notice.billCollectionReleased": return t("shared.notice.billCollectionReleased");
    case "shared.notice.billDue": return t("shared.notice.billDue");
    case "shared.notice.billIssued": return t("shared.notice.billIssued");
    case "shared.notice.billPaid": return t("shared.notice.billPaid");
    case "shared.notice.caseAcknowledgementDue": return t("shared.notice.caseAcknowledgementDue");
    case "shared.notice.caseOpened": return t("shared.notice.caseOpened");
    case "shared.notice.caseProviderPacket": return t("shared.notice.caseProviderPacket");
    case "shared.notice.caseUpdateDue": return t("shared.notice.caseUpdateDue");
    case "shared.notice.caseUpdated": return t("shared.notice.caseUpdated");
    case "shared.notice.changeReady": return t("shared.notice.changeReady");
    case "shared.notice.chatMessage": return t("shared.notice.chatMessage");
    case "shared.notice.commercialApproved": return t("shared.notice.commercialApproved");
    case "shared.notice.commercialDeclined": return t("shared.notice.commercialDeclined");
    case "shared.notice.commercialReturned": return t("shared.notice.commercialReturned");
    case "shared.notice.commercialReviewDue": return t("shared.notice.commercialReviewDue");
    case "shared.notice.completionReady": return t("shared.notice.completionReady");
    case "shared.notice.coverAccepted": return t("shared.notice.coverAccepted");
    case "shared.notice.coverOffer": return t("shared.notice.coverOffer");
    case "shared.notice.crewDeparted": return t("shared.notice.crewDeparted");
    case "shared.notice.generic": return t("shared.notice.generic");
    case "shared.notice.invitation": return t("shared.notice.invitation");
    case "shared.notice.jobHandoffAccepted": return t("shared.notice.jobHandoffAccepted");
    case "shared.notice.jobHandoffDeclined": return t("shared.notice.jobHandoffDeclined");
    case "shared.notice.jobHandoffOffered": return t("shared.notice.jobHandoffOffered");
    case "shared.notice.jobHandoffWithdrawn": return t("shared.notice.jobHandoffWithdrawn");
    case "shared.notice.jobRequestClaimed": return t("shared.notice.jobRequestClaimed");
    case "shared.notice.jobRequestOffered": return t("shared.notice.jobRequestOffered");
    case "shared.notice.placeInvite": return t("shared.notice.placeInvite");
    case "shared.notice.placeTransfer": return t("shared.notice.placeTransfer");
    case "shared.notice.quoteReady": return t("shared.notice.quoteReady");
    case "shared.notice.sessionBookingUpdated": return t("shared.notice.sessionBookingUpdated");
    case "shared.notice.sessionChangeProposed": return t("shared.notice.sessionChangeProposed");
    case "shared.notice.sessionChangeWithdrawn": return t("shared.notice.sessionChangeWithdrawn");
    case "shared.notice.sessionHostArranging": return t("shared.notice.sessionHostArranging");
    case "shared.notice.sessionHostChanged": return t("shared.notice.sessionHostChanged");
    case "shared.notice.signOffFollowUp": return t("shared.notice.signOffFollowUp");
    case "shared.notice.signOffReminder": return t("shared.notice.signOffReminder");
    case "shared.notice.visitCancelled": return t("shared.notice.visitCancelled");
    case "shared.notice.visitLive": return t("shared.notice.visitLive");
    case "shared.notice.visitRescheduleRequested": return t("shared.notice.visitRescheduleRequested");
    case "shared.notice.visitWindowConfirmed": return t("shared.notice.visitWindowConfirmed");
    case "shared.notice.visitWindowWithdrawn": return t("shared.notice.visitWindowWithdrawn");
    case "shared.notice.visitWindowsOffered": return t("shared.notice.visitWindowsOffered");
  }
}
