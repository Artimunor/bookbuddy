import type { ProviderSessionRoster } from "@plannearby/api-contract";

type Slot = Pick<ProviderSessionRoster["slot"], "state" | "coordinator">;

// The feedback read accepts a provider admin, or the foreman who coordinates that slot. A foreman is only
// ever shown slots they coordinate, but the rule is repeated here so the row never depends on that.
export function canReadFeedback(role: string | null, membershipId: string, slot: Slot | undefined): boolean {
  if (!slot || slot.state !== "finished") return false;
  return role === "provider_admin" || (role === "foreman" && !!membershipId && slot.coordinator?.membershipId === membershipId);
}
