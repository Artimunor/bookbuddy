import { marketContactSchema } from "@plannearby/api-contract";
import type {
  ErrorBody, MarketContact, RouteResponse, publishMarketListingRoute, removeMarketListingRoute, revealMarketContactRoute,
} from "@plannearby/api-contract";
import type { CommandInput } from "../../db/commit";
import { planOperation, receiptQuota } from "../../db/operations";
import type { RequestScope } from "../../db/scope";
import { scopedStatement } from "../access/policy";
import { hashSessionCredential } from "../auth/session";
import type { SessionAccess } from "../auth/session";
import type { ResolvedMarketCity } from "./locations";
import { canRemove, foldSearch, memberScope, publicationJoins, visible } from "./policy";

const dailyPublications = 10;
const dailyReveals = 20;

type Publish = RouteResponse<typeof publishMarketListingRoute.input>["body"];
type Remove = RouteResponse<typeof removeMarketListingRoute.input>;
type Reveal = RouteResponse<typeof revealMarketContactRoute.input>;

export function publishListing(ctx: RequestScope, access: SessionAccess, { operationId, payload }: Publish, city: ResolvedMarketCity) {
  const command = "market.publish";
  const id = crypto.randomUUID();
  const { kind, service, description } = payload;
  const originalGrant = kind === "team" ? "(SELECT role_grant_id FROM account_contexts WHERE id = scope.context_id)" : "NULL";
  return planOperation(ctx, {
    access, scope: memberScope, operationId, command, input: payload, resultRef: id,
    authorize: kind === "team" ? { sql: "scope.role = 'provider_admin'" } : undefined,
    eligible: receiptQuota([command], dailyPublications, ctx.now).open,
    ineligible: { code: "RATE_LIMITED" },
    writes: (guard) => ({ statements: [
      { sql: `INSERT INTO market_cities (id, country_code, region_id, region_name, city_name, x, y, z)
          SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard.sql} ON CONFLICT (id) DO NOTHING`,
        params: [city.cityId, city.countryCode, city.regionId, city.regionName, city.cityName, city.x, city.y, city.z, ...guard.params ?? []] },
      scopedStatement(access, `INSERT INTO market_listings (id, author_id, team_grant_id, kind, city_id,
          display_name, service, description, search_text, published_at, is_public)
        SELECT ?, scope.account_id, ${originalGrant}, ?, ?, ?, ?, ?, ?, ?, ? FROM market_member scope WHERE ${guard.sql}`,
      id, kind, city.cityId, payload.kind === "team" ? null : payload.displayName, service, description,
      foldSearch(`${service} ${description}`), ctx.now, payload.sharePublicly === true ? 1 : 0, ...guard.params ?? []),
    ] }),
  });
}

export function removeListing(ctx: RequestScope, access: SessionAccess, { params: { id }, body }: Remove) {
  return planOperation(ctx, {
    access, scope: memberScope, operationId: body.operationId, command: "market.remove", input: [id, body.payload], resultRef: id,
    // Deletion must not invalidate an already committed receipt.
    eligible: { sql: `EXISTS (SELECT 1 FROM market_listings l WHERE l.id = ? AND ${canRemove})`, params: [id] },
    ineligible: { code: "NOT_FOUND" },
    writes: (guard) => ({ statements: [
      { sql: `DELETE FROM market_listings WHERE id = ? AND ${guard.sql}`, params: [id, ...guard.params ?? []] },
    ] }),
  });
}

export async function revealContact(ctx: RequestScope, access: SessionAccess, { params: { id }, body }: Reveal):
  Promise<CommandInput<MarketContact | ErrorBody>> {
  const command = "market.contact";
  const { operationId, payload } = body;
  const hash = await hashSessionCredential(JSON.stringify([command, id, payload.expectedContextId]));
  const quota = receiptQuota([command], dailyReveals, ctx.now).open;
  const listing = `CROSS JOIN market_listings l ${publicationJoins} WHERE l.id = ? AND ${visible}`;
  // The receipt is the only mutation. Even an exact replay needs current consent.
  return {
    statements: [
      scopedStatement(access, `INSERT INTO operation_receipts
          (account_id, context_id, operation_id, input_hash, command, result_ref, committed_at)
        SELECT scope.account_id, scope.context_id, ?, ?, ?, ?, ? FROM market_member scope ${listing} AND ${quota.sql}
        ON CONFLICT (account_id, context_id, operation_id) DO NOTHING`,
      operationId, hash, command, operationId, ctx.now, id, ...quota.params),
      scopedStatement(access, `, contact_scope AS (
          SELECT r.command = ? AND r.input_hash = ? AS matches_input
          FROM market_member scope LEFT JOIN operation_receipts r
            ON r.account_id = scope.account_id AND r.context_id = scope.context_id AND r.operation_id = ?
        ) SELECT contact.available, contact.matches_input, contact.reply_email FROM acting_session
        LEFT JOIN (
          SELECT 1 AS available, scope.matches_input,
            CASE WHEN scope.matches_input THEN author.email_normalized END AS reply_email
          FROM contact_scope scope ${listing}
        ) contact ON 1`, command, hash, operationId, id),
    ],
    decode: ([, result]) => {
      const row = result?.results[0] as { available: number | null; matches_input: number | null; reply_email: string | null } | undefined;
      if (!row) return { code: "UNAUTHENTICATED" };
      if (!row.available) return { code: "NOT_FOUND" };
      if (row.matches_input === null) return { code: "RATE_LIMITED" };
      if (!row.matches_input) return { code: "OPERATION_ID_REUSED", current: { kind: "operation_id_reused" } };
      return marketContactSchema.parse({ replyEmail: row.reply_email });
    },
  };
}
