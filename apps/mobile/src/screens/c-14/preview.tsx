import { placeDetailsSchema } from "@plannearby/api-contract";
import type { ScreenPreview } from "../../preview/screens/types";
import { PlaceView } from "./Screen";

const place = placeDetailsSchema.parse({ id: "villa", alias: "Villa Mar", state: "in_area", areaName: "Xàbia", siteZone: "Europe/Madrid", relationship: "owner", ownerDisplayName: "Claire Martin", namedApproverDisplayName: "Claire Martin", viewerIsNamedApprover: true, openBookingCount: 1, liveBookingCount: 0, revision: 1, address: "12 Carrer de la Porta Verda\n03730 Xàbia, Spain", pin: null, safeArrivalNote: "Use the side gate. It is unlocked on the morning of the visit.", people: [{ accountId: "claire", displayName: "Claire Martin", isOwner: true, isNamedApprover: true, capabilities: ["view", "approve"] }, { accountId: "sam", displayName: "Sam Martin", isOwner: false, isNamedApprover: false, capabilities: ["view", "message"] }], pendingInvitations: [{ id: "invite", email: "sophie@example.com", kind: "place_view", placeId: "villa", capabilities: ["view"], state: "pending", inviterDisplayName: "Claire Martin", issuedAt: 1795478400000, expiresAt: 1795651200000, endedAt: null, siteZone: "Europe/Madrid", canWithdraw: true, reissue: { status: "available" } }], bookings: [{ jobId: "job", reference: "BB-1042", title: "Terrace door repair", journeyStep: "booked", state: "open" }], actions: { edit: true, verifyPin: true, invite: true, changeApprover: true, transfer: true, archive: true } });

const props = { place, isNew: false, status: "ready", mode: "view", draft: { alias: "", address: "", note: "" }, setDraft: () => {}, email: "", setEmail: () => {}, busy: false, checking: false, failed: false, codeWarning: false, selectedInvite: null, setSelectedInvite: () => {}, onBack: () => {}, onRetry: () => {}, onEdit: () => {}, onCancel: () => {}, onSave: () => {}, onInvite: () => {}, onSend: () => {}, onEditPerson: () => {}, onInvitation: () => {}, onBooking: () => {} } as const;

export const previews: ScreenPreview[] = [
  { id: "C-14", state: "invite-pending", render: () => <PlaceView {...props} /> },
  { id: "C-14", state: "edit-grant", render: () => <PlaceView {...props} personEditor={{
    person: place.people[0]!, value: { view: true, message: false, approve: false }, onChange: () => {}, onSave: () => {}, onCancel: () => {},
  }} /> },
];
