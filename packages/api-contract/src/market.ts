import { isMarketCountry } from "@plannearby/domain";
import { z } from "zod";
import { signInEmailMaxLength, signInEmailSchema } from "./auth";
import { commandInputSchema, contextIdSchema, cursorSchema, idSchema, paginationSchema, timestampSchema } from "./common";
import { defineRoute } from "./route";

export const marketLimits = {
  displayName: 100, service: 120, description: 1000, replyEmail: signInEmailMaxLength, q: 120, radiusKm: 1000,
} as const;

const countryCode = z.string().regex(/^[A-Z]{2}$/).refine(isMarketCountry);
const regionId = z.string().regex(/^[A-Z]{2}\.(?!00$)[A-Za-z0-9]{1,20}$/);
const cityId = z.string().regex(/^[1-9]\d{0,14}$/);
const label = z.string().min(1);
const listingParams = z.strictObject({ id: idSchema });

export const marketLocationsSchema = z.strictObject({
  countryCode,
  regions: z.array(z.strictObject({ regionId, name: label })),
  cities: z.array(z.tuple([cityId, label, regionId.nullable(), label.nullable()])),
});
export const marketLocationSchema = z.strictObject({
  countryCode, regionId: regionId.nullable(), regionName: label.nullable(), cityId, cityName: label,
}).refine((location) => location.regionId === null
  ? location.regionName === null
  : location.regionName !== null && location.regionId.startsWith(`${location.countryCode}.`));

export const marketKindSchema = z.enum(["work", "individual", "team"]);
const radius = z.int().positive().max(marketLimits.radiusKm);
const queryRadius = z.union([radius, z.string().regex(/^[1-9]\d{0,3}$/).transform(Number).pipe(radius)]);

const text = z.string().trim().min(1)
  .refine((value) => !/[\p{Cs}\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value));

export const marketQuerySchema = z.strictObject({
  market: z.enum(["work", "workers", "mine"]),
  kind: marketKindSchema.exclude(["work"]).optional(),
  q: text.max(marketLimits.q).optional(),
  countryCode: countryCode.optional(), regionId: regionId.optional(), cityId: cityId.optional(),
  radiusKm: queryRadius.optional(), cursor: cursorSchema.optional(),
}).refine(({ market, kind }) => kind === undefined || market === "workers", { path: ["kind"] })
  .refine((query) => query.regionId === undefined ||
    (query.countryCode !== undefined && query.regionId.startsWith(`${query.countryCode}.`)), { path: ["regionId"] })
  .refine((query) => query.cityId === undefined || query.countryCode !== undefined, { path: ["cityId"] })
  .refine((query) => query.radiusKm === undefined || query.cityId !== undefined, { path: ["radiusKm"] });
export const publicMarketQuerySchema = marketQuerySchema.safeExtend({
  market: marketQuerySchema.shape.market.exclude(["mine"]),
});

// Keep links and email addresses out of the feed; contact is a separate, explicit action.
const adText = text.refine((value) => !/(?:\/\/|\bwww\.|\b(?:https?|mailto|tel|javascript|data):\S|@[^\s@]+\.\S)/iu.test(value));

const yearRange = /^(?:19|20)\d{2}\s*[\p{Pd}/]\s*(?:19|20)\d{2}$/u;
const calendarDate = /^(?:(?:19|20)\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.](?:19|20)\d{2})$/;
const price = /^(?:\p{Sc}\s*)?(?:\d{1,8}|\d{1,3}(?:[. ]\d{3}){1,2})(?:\.\d{2})?(?:\s*[\p{Pd}]\s*\d{1,8}(?:\.\d{2})?)?(?:\s*\p{Sc})?$/u;

function containsPublicContact(value: string): boolean {
  const plain = value.normalize("NFKC").replace(/[\p{M}\p{Cf}]/gu, "");
  if (/@(?:\s*[\p{L}_.]|\p{Nd}+[\p{L}_]|\p{Nd}{4})|\/\s*\/|\b(?:www\s*\.|(?:https?|mailto|tel|sms)\s*:)/iu.test(plain)) return true;
  if (/[\p{L}\p{N}]\.\p{L}{2}|[a-z0-9]。[a-z]{2}/iu.test(plain)) return true;
  for (const [number] of plain.matchAll(/(?:\p{Sc}\s*)?\p{Nd}(?:[\s()./\p{Pd}]*\p{Nd}){6,}(?:\s*\p{Sc})?/gu)) {
    if (yearRange.test(number) || calendarDate.test(number)) continue;
    if (/\p{Sc}/u.test(number) && price.test(number)) continue;
    return true;
  }
  return false;
}

const commandContext = z.strictObject({ expectedContextId: contextIdSchema });
const draft = commandContext.extend({
  service: adText.max(marketLimits.service), description: adText.max(marketLimits.description), countryCode, cityId,
  replyEmail: signInEmailSchema, shareWithMembers: z.literal(true), sharePublicly: z.literal(true).optional(),
});
export const marketDraftSchema = z.discriminatedUnion("kind", [
  draft.extend({ kind: marketKindSchema.exclude(["team"]), displayName: adText.max(marketLimits.displayName) }),
  draft.extend({ kind: z.literal("team") }),
]).refine((ad) => !ad.sharePublicly || !containsPublicContact(ad.service), { path: ["service"] })
  .refine((ad) => !ad.sharePublicly || !containsPublicContact(ad.description), { path: ["description"] });

export const publicMarketListingSchema = z.strictObject({
  id: idSchema, kind: marketKindSchema, service: label, description: label,
  location: marketLocationSchema, publishedAt: timestampSchema, distanceMeters: z.number().nonnegative().nullable(),
});
export const publicMarketListSchema = z.strictObject({ items: z.array(publicMarketListingSchema), page: paginationSchema.strict() });
export const marketListingSchema = publicMarketListingSchema.extend({
  displayName: label, canRemove: z.boolean(), visible: z.boolean(),
});
export const marketListSchema = z.strictObject({ items: z.array(marketListingSchema), page: paginationSchema });
export const marketContactSchema = z.strictObject({ replyEmail: signInEmailSchema });
export const marketReceiptSchema = z.strictObject({ id: idSchema });

export type MarketKind = z.output<typeof marketKindSchema>;
export type MarketLocations = z.output<typeof marketLocationsSchema>;
export type MarketLocation = z.output<typeof marketLocationSchema>;
export type MarketQuery = z.output<typeof marketQuerySchema>;
export type PublicMarketQuery = z.output<typeof publicMarketQuerySchema>;
export type PublicMarketListing = z.output<typeof publicMarketListingSchema>;
export type PublicMarketList = z.output<typeof publicMarketListSchema>;
export type MarketDraft = z.input<typeof marketDraftSchema>;
export type MarketListing = z.output<typeof marketListingSchema>;
export type MarketList = z.output<typeof marketListSchema>;
export type MarketContact = z.output<typeof marketContactSchema>;
export type MarketReceipt = z.output<typeof marketReceiptSchema>;

export const getMarketLocationsRoute = defineRoute({
  method: "GET", path: "/market/locations/:countryCode", auth: "public",
  input: z.strictObject({ params: z.strictObject({ countryCode }) }), output: marketLocationsSchema,
});
export const listPublicMarketListingsRoute = defineRoute({
  method: "GET", path: "/market/public-listings", auth: "public",
  input: z.strictObject({ query: publicMarketQuerySchema }), output: publicMarketListSchema,
});
export const listMarketListingsRoute = defineRoute({
  method: "GET", path: "/market/listings", auth: "context",
  input: z.strictObject({ query: marketQuerySchema }), output: marketListSchema,
});

const marketCommand = commandInputSchema(commandContext).omit({ expectedRevision: true }).strict();
const listingCommand = z.strictObject({ params: listingParams, body: marketCommand });

export const revealMarketContactRoute = defineRoute({
  method: "POST", path: "/market/listings/:id/contact", auth: "context", command: true,
  input: listingCommand, output: marketContactSchema,
});

export const publishMarketListingRoute = defineRoute({
  method: "POST", path: "/market/listings", auth: "context", command: true,
  input: z.strictObject({ body: marketCommand.extend({ payload: marketDraftSchema }) }), output: marketReceiptSchema,
});
export const removeMarketListingRoute = defineRoute({
  method: "POST", path: "/market/listings/:id/remove", auth: "context", command: true,
  input: listingCommand, output: marketReceiptSchema,
});
