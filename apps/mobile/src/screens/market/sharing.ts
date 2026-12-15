import type { MarketDraft } from "@plannearby/api-contract";

type Audience = "public" | "membersOnly";
type Sharing = { audience: Audience; consent: Pick<MarketDraft, "shareWithMembers" | "sharePublicly"> | null };
export type SharingChange = { audience: Audience } | { confirmed: boolean } | "edit";

export const initialSharing: Sharing = { audience: "public", consent: null };

export function updateSharing(state: Sharing, change: SharingChange): Sharing {
  if (change === "edit") return state.consent ? { audience: state.audience, consent: null } : state;
  if ("audience" in change) return { audience: change.audience, consent: null };
  const { audience } = state;
  if (!change.confirmed) return { audience, consent: null };
  return { audience, consent: audience === "public" ? { shareWithMembers: true, sharePublicly: true } : { shareWithMembers: true } };
}
