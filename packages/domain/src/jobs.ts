export const JOB_ORIGINS = ["plannearby", "provider"] as const;
export const ARRIVAL_ARRANGEMENTS = ["nobody", "requester", "someone_else", "to_be_arranged"] as const;
export const HANDOFF_POLICIES = ["standard", "urgent"] as const;
export const JOB_GRANT_CAPABILITIES = ["intake", "reviewer", "backup", "rectification"] as const;
export const SUPPORT_CASE_KINDS = ["sign_in", "access", "eligibility", "property", "other"] as const;
// Bounds how many requests one requester can broadcast to every claim seat while none has accepted.
export const MAX_UNCLAIMED_REQUESTS_PER_REQUESTER = 3;
// Rolling 24-hour caps on durable sends: withdrawing frees an unclaimed slot, so only these bound the pushes and mail.
export const MAX_REQUESTS_PER_REQUESTER_PER_DAY = 10;
export const MAX_PLACE_INVITATIONS_PER_INVITER_PER_DAY = 20;

/**
 * The cancel page acts on one booked visit of a claimed, open job: it cancels that visit or asks to move it.
 * Web and mobile hubs offer the page by this rule only, so neither lists a page that has nothing to act on.
 */
export function canManageVisit(job: {
  state: string; journey: { cancelled: boolean }; providerName: string | null; siteZone: string | null; nextVisit: { visitId: string } | null;
}): boolean {
  return job.state === "open" && !job.journey.cancelled && job.providerName !== null && job.siteZone !== null && job.nextVisit !== null;
}
