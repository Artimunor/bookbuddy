import { marketKindSchema, marketLimits, type MarketKind } from "@plannearby/api-contract";
import { marketCountries } from "@plannearby/domain";
import type { DraftValue } from "../../repository/repository";
import type { Place } from "./LocationFields";

export const postDraftKey = "market:post";

// `replyEmail` is undefined until the person edits it, so the sign-in email shows without being copied into storage.
export type PostFields = { kind?: MarketKind; displayName: string; service: string; description: string; place: Place; replyEmail?: string };
export type StoredPost = { [key: string]: DraftValue };

export const blankPost: PostFields = { displayName: "", service: "", description: "", place: {} };

// An emptied form leaves no draft behind, so it never counts as unsent work.
export function isBlankStoredPost(stored: StoredPost): boolean {
  return Object.values(stored).every(value => value === "");
}

// Whitelist, never spread: audience and consent must stay out of storage so each publication is agreed to afresh.
export function storedPost({ kind, displayName, service, description, place, replyEmail }: PostFields, signInEmail?: string): StoredPost {
  const { country, region, city } = place;
  return {
    ...(kind && { kind }), displayName, service, description,
    ...(replyEmail !== undefined && replyEmail !== signInEmail && { replyEmail }),
    ...(country && { countryCode: country.countryCode }),
    ...(region && { regionId: region.regionId, regionName: region.name }),
    ...(city && { cityId: city.cityId, cityLabel: city.label }),
  };
}

function text(value: DraftValue | undefined, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

// Storage is device-local but not trusted to be well formed: anything unrecognised is dropped, including consent keys.
export function restoredPost(value: DraftValue | undefined, { team }: { team: boolean }): PostFields {
  if (!value || typeof value !== "object" || Array.isArray(value)) return blankPost;
  const kind = marketKindSchema.safeParse(value.kind);
  const country = marketCountries.find(({ countryCode }) => countryCode === value.countryCode);
  const regionId = text(value.regionId, 32);
  const regionName = text(value.regionName, 200);
  const cityId = text(value.cityId, 20);
  const cityLabel = text(value.cityLabel, 200);
  return {
    ...(kind.success && (kind.data !== "team" || team) && { kind: kind.data }),
    displayName: text(value.displayName, marketLimits.displayName),
    service: text(value.service, marketLimits.service),
    description: text(value.description, marketLimits.description),
    place: country ? {
      country,
      ...(regionId && regionName && { region: { regionId, name: regionName } }),
      ...(cityId && cityLabel && { city: { cityId, label: cityLabel } }),
    } : {},
    ...(typeof value.replyEmail === "string" && { replyEmail: value.replyEmail.slice(0, marketLimits.replyEmail) }),
  };
}

export type Hydration = { scope: unknown; ready: boolean };

// `loaded` drops to false on every re-read after a save. Readiness and adoption of stored text happen once per scope,
// so a re-read can neither lock the fields nor overwrite what was typed since.
export function hydrationStep(prev: Hydration, scope: unknown, loaded: boolean): { next: Hydration; adopt: boolean } {
  const current = prev.scope === scope ? prev : { scope, ready: false };
  if (current.ready || !loaded) return { next: current, adopt: false };
  return { next: { scope, ready: true }, adopt: true };
}

// Only a confirmed publication ends the draft. A failure or an unknown outcome leaves it, so the person can check My ads
// and post again without retyping.
export async function settlePublish(result: { ok: boolean }, remove: () => Promise<void>): Promise<void> {
  if (result.ok) await remove();
}
