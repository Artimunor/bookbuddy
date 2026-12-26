import type { InvitationOpening, LinkOpening } from "@plannearby/api-contract";
import { liveVisitPath } from "../live/navigation";

const handoffs = new Map<string, { opening: LinkOpening; serverAhead: number; sessionId: string; contextId: string | null }>();

export function customerJobPath({ audience, job }: Extract<LinkOpening, { kind: "job" }>["record"]): string | null {
  if (audience !== "customer") return null;
  return job.view === "today" ? liveVisitPath(job.jobId, job.visit.visitId) : `/portal/jobs/${encodeURIComponent(job.jobId)}`;
}

/** `link_expired` is any kind of link past its date; `expired` is known to be an invitation. */
export type LinkProblem = Extract<InvitationOpening, { status: "unavailable" }>["reason"] | "link_expired";

/** Every other reason stays the same generic answer an unknown link gets, so the page never confirms that a link exists. */
export function linkProblem(opening: LinkOpening): LinkProblem | null {
  if (opening.kind === "invitation") return opening.invitation.status === "unavailable" ? opening.invitation.reason : null;
  if (opening.kind !== "unavailable") return null;
  return opening.reason === "expired" ? "link_expired" : opening.reason === "wrong_account" ? "wrong_account" : "unavailable";
}

export function requiresNativeApp(opening: LinkOpening, customerContext: boolean) {
  return opening.kind === "shift" || opening.kind === "cover" || opening.kind === "assignment_offer" ||
    opening.kind === "crew_availability" || opening.kind === "business_overview" || opening.kind === "business_member" ||
    opening.kind === "business_eligibility" || (opening.kind === "completion" && opening.completion.audience !== "customer") ||
    (opening.kind === "bill" && opening.bill.audience !== "customer") || (opening.kind === "problem_case" && !customerContext) ||
    (opening.kind === "switch_context" && opening.choices.every(choice => choice.scope.role !== "customer"));
}

export function clearCheckedOpenings() { handoffs.clear(); }
/** `serverAhead` is how far the server's clock ran ahead of this device's when the record was read. */
export function storeCheckedOpening(opening: LinkOpening, sessionId: string, contextId: string | null, serverAhead: number): string {
  handoffs.clear();
  const nonce = crypto.randomUUID();
  handoffs.set(nonce, { opening, serverAhead, sessionId, contextId });
  return nonce;
}
export function takeChecked(state: unknown, sessionId: string | undefined, contextId: string | null): { opening: LinkOpening; serverAhead: number } | null {
  if (!state || typeof state !== "object" || !("checkedNonce" in state) || typeof state.checkedNonce !== "string") return null;
  const item = handoffs.get(state.checkedNonce);
  handoffs.delete(state.checkedNonce);
  return item && item.sessionId === sessionId && item.contextId === contextId ? { opening: item.opening, serverAhead: item.serverAhead } : null;
}
export function takeCheckedOpening(...args: Parameters<typeof takeChecked>): LinkOpening | null {
  return takeChecked(...args)?.opening ?? null;
}
