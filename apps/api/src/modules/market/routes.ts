import {
  getMarketLocationsRoute, listMarketListingsRoute, listPublicMarketListingsRoute, marketReceiptSchema, operationIdHeader,
  publishMarketListingRoute, removeMarketListingRoute, revealMarketContactRoute,
} from "@plannearby/api-contract";
import type { MarketQuery } from "@plannearby/api-contract";
import { Hono } from "hono";
import type { Context } from "hono";
import type { ApiEnv } from "../../bindings";
import { commitCommand, prepareCommand } from "../../db/commit";
import type { CommandInput } from "../../db/commit";
import type { OperationResult } from "../../db/operations";
import { openRequestScope } from "../../db/scope";
import type { RequestScope } from "../../db/scope";
import { resolveSession } from "../auth/session";
import { boundedBody, transportFailure, transportSuccess } from "../sync/http";
import { publishListing, removeListing, revealContact } from "./commands";
import { getMarketLocations, resolveMarketCity, validateMarketRegion } from "./locations";
import { marketAccess } from "./policy";
import { marketPosition, readListings, readPublicListings } from "./read";
import type { MarketRadius } from "./read";

export const marketRoutes = new Hono<ApiEnv>();

marketRoutes.get(getMarketLocationsRoute.path, async (c) => {
  const input = getMarketLocationsRoute.input.safeParse({ params: c.req.param() });
  if (!input.success || c.req.url.includes("?")) return transportFailure(c, "VALIDATION_FAILED");
  const locations = await getMarketLocations(c.env, input.data.params.countryCode);
  return typeof locations === "string" ? transportFailure(c, locations) : transportSuccess(c, locations, Date.now());
});

async function authorize(c: Context<ApiEnv>, payload?: { expectedContextId: string; replyEmail?: string }) {
  const ctx = openRequestScope(c.env.DB, c.var.requestId);
  const session = await resolveSession(c.req.raw, payload?.expectedContextId ?? null, ctx.now);
  return session && { ctx, access: marketAccess(session, ctx.now, payload?.replyEmail) };
}

function listingInput<Query extends MarketQuery>(url: string, schema: {
  safeParse(value: unknown): { success: false } | { success: true; data: { query: Query } };
}) {
  const fields: Record<string, string> = Object.create(null);
  for (const [key, value] of new URL(url).searchParams) {
    if (Object.hasOwn(fields, key)) return null;
    fields[key] = value;
  }
  const input = schema.safeParse({ query: fields });
  if (!input.success) return null;
  const query = input.data.query;
  const after = query.cursor ? marketPosition(query.cursor) : null;
  return query.cursor && !after ? null : { query, after };
}

async function listingRadius(c: Context<ApiEnv>, query: MarketQuery):
  Promise<MarketRadius | "UNAVAILABLE" | "VALIDATION_FAILED" | undefined> {
  const { countryCode, regionId, cityId, radiusKm } = query;
  if (countryCode && cityId) {
    const center = await resolveMarketCity(c.env, { countryCode, regionId, cityId });
    if (typeof center === "string") return center;
    if (radiusKm) return { center, km: radiusKm };
  } else if (countryCode && regionId) {
    const error = await validateMarketRegion(c.env, countryCode, regionId);
    if (error) return error;
  }
  return undefined;
}

marketRoutes.get(listPublicMarketListingsRoute.path, async (c) => {
  const input = listingInput(c.req.url, listPublicMarketListingsRoute.input);
  if (!input) return transportFailure(c, "VALIDATION_FAILED");
  const radius = await listingRadius(c, input.query);
  if (typeof radius === "string") return transportFailure(c, radius);
  const ctx = openRequestScope(c.env.DB, c.var.requestId);
  const result = await commitCommand(ctx, prepareCommand(ctx, readPublicListings(ctx.now, input.query, input.after, radius)));
  return transportSuccess(c, result, ctx.now);
});

marketRoutes.get(listMarketListingsRoute.path, async (c) => {
  const input = listingInput(c.req.url, listMarketListingsRoute.input);
  if (!input) return transportFailure(c, "VALIDATION_FAILED");
  const authorized = await authorize(c);
  if (!authorized) return transportFailure(c, "UNAUTHENTICATED");
  const { ctx, access } = authorized;
  const radius = await listingRadius(c, input.query);
  if (typeof radius === "string") return transportFailure(c, radius);
  const result = await commitCommand(ctx, prepareCommand(ctx, readListings(access, input.query, input.after, radius)));
  return typeof result === "string" ? transportFailure(c, result) : transportSuccess(c, result, ctx.now);
});

marketRoutes.post(revealMarketContactRoute.path, async (c) => {
  const input = revealMarketContactRoute.input.safeParse({ params: c.req.param(), body: await boundedBody(c.req.raw) });
  if (!input.success || c.req.url.includes("?") || input.data.body.operationId !== c.req.header(operationIdHeader)) {
    return transportFailure(c, "VALIDATION_FAILED");
  }
  const authorized = await authorize(c, input.data.body.payload);
  if (!authorized) return transportFailure(c, "UNAUTHENTICATED");
  const { ctx, access } = authorized;
  const result = await commitCommand(ctx, prepareCommand(ctx, await revealContact(ctx, access, input.data)));
  return "code" in result ? transportFailure(c, result) : transportSuccess(c, result, ctx.now);
});

async function respond(c: Context<ApiEnv>, ctx: RequestScope, command: CommandInput<OperationResult>) {
  const { outcome } = await commitCommand(ctx, prepareCommand(ctx, command));
  if (outcome.status === "rejected") return transportFailure(c, outcome.error);
  if (outcome.status === "unchanged") return transportFailure(c, "CONFLICT");
  return transportSuccess(c, marketReceiptSchema.parse({ id: outcome.resultRef }), ctx.now);
}

marketRoutes.post(publishMarketListingRoute.path, async (c) => {
  const input = publishMarketListingRoute.input.safeParse({ body: await boundedBody(c.req.raw) });
  if (!input.success || c.req.url.includes("?") || input.data.body.operationId !== c.req.header(operationIdHeader)) {
    return transportFailure(c, "VALIDATION_FAILED");
  }
  const { body } = input.data;
  const authorized = await authorize(c, body.payload);
  if (!authorized) return transportFailure(c, "UNAUTHENTICATED");
  const city = await resolveMarketCity(c.env, body.payload);
  if (typeof city === "string") return transportFailure(c, city);
  const { ctx, access } = authorized;
  return respond(c, ctx, await publishListing(ctx, access, body, city));
});

marketRoutes.post(removeMarketListingRoute.path, async (c) => {
  const input = removeMarketListingRoute.input.safeParse({ params: c.req.param(), body: await boundedBody(c.req.raw) });
  if (!input.success || c.req.url.includes("?") || input.data.body.operationId !== c.req.header(operationIdHeader)) {
    return transportFailure(c, "VALIDATION_FAILED");
  }
  const authorized = await authorize(c, input.data.body.payload);
  if (!authorized) return transportFailure(c, "UNAUTHENTICATED");
  const { ctx, access } = authorized;
  return respond(c, ctx, await removeListing(ctx, access, input.data));
});
