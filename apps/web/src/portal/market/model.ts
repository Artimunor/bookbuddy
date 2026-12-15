import type { MarketClient } from "@plannearby/api-client";
import { marketDraftSchema, type ActiveContext, type MarketDraft, type MarketKind } from "@plannearby/api-contract";
import type { MarketView, Place } from "../../market/model";

export type MarketNotice = "published" | "removed" | "unavailable";
export type MemberView = MarketView & {
  client: MarketClient;
  context: ActiveContext;
};

export function teamName(context: ActiveContext) {
  return context.role === "provider_admin" ? context.businessName : undefined;
}

export function publicationDraft(
  fields: FormData, kind: MarketKind, context: ActiveContext, place: Place, signInEmail: string | undefined,
): { draft: MarketDraft } | { draft: null; field: string } {
  if (kind === "team" && !teamName(context)) return { draft: null, field: "kind" };
  const audience = fields.get("audience");
  if ((audience !== "public" && audience !== "members") || fields.get("consent") !== audience) {
    return { draft: null, field: "consent" };
  }
  const parsed = marketDraftSchema.safeParse({
    expectedContextId: context.contextId, kind,
    ...(kind !== "team" && { displayName: fields.get("displayName") }),
    service: fields.get("service"), description: fields.get("description"),
    countryCode: place.countryCode, cityId: place.city?.cityId,
    replyEmail: fields.get("replyEmail"), shareWithMembers: true,
    ...(audience === "public" && { sharePublicly: true }),
  });
  if (!parsed.success) return { draft: null, field: String(parsed.error.issues[0]?.path[0]) };
  if (signInEmail !== undefined && parsed.data.replyEmail !== signInEmail) return { draft: null, field: "replyEmail" };
  return { draft: parsed.data };
}

export function prepareContactReveal(client: MarketClient, listingId: string, expectedContextId: string) {
  // A receipt check cannot return the address. Replay the same reveal only on explicit retry.
  const body = { operationId: crypto.randomUUID(), payload: { expectedContextId } };
  return (signal: AbortSignal) => client.revealMarketContact(listingId, body, { signal });
}

export function emailLink(email: string) {
  return `mailto:${encodeURIComponent(email).replace("%40", "@")}`;
}
