import { idSchema, marketListSchema, publicMarketListSchema, timestampSchema } from "@plannearby/api-contract";
import type {
  MarketKind, MarketList, MarketQuery, PublicMarketList, PublicMarketListing, PublicMarketQuery,
} from "@plannearby/api-contract";
import { metersForSquaredChord, squaredChordForMeters } from "@plannearby/domain";
import type { CommandInput, CommandStatement } from "../../db/commit";
import { scopedStatement } from "../access/policy";
import type { SessionAccess } from "../auth/session";
import type { ResolvedMarketCity } from "./locations";
import { canRemove, foldSearch, publicationJoins, visible } from "./policy";

const pageSize = 50;
type Position = [publishedAt: number, id: string];
export type MarketRadius = { center: ResolvedMarketCity; km: number };

export function marketPosition(cursor: string): Position | null {
  const [time, id, extra] = cursor.split("~");
  if (extra !== undefined || !time || !/^-?\d+$/.test(time) || !id || !idSchema.safeParse(id).success) return null;
  const parsed = timestampSchema.safeParse(Number(time));
  return parsed.success ? [parsed.data, id] : null;
}

// A unit-sphere chord avoids SQLite trig extensions and longitude wraparound.
function nearbyCities({ center: { x, y, z }, km }: MarketRadius): CommandStatement {
  const chordSquared = squaredChordForMeters(km * 1000);
  const bound = Math.sqrt(chordSquared);
  return {
    sql: `, candidates AS MATERIALIZED (
      SELECT c.*, (c.x - ?) * (c.x - ?) + (c.y - ?) * (c.y - ?) + (c.z - ?) * (c.z - ?) AS chord_squared
      FROM market_cities c WHERE c.z BETWEEN ? AND ? AND c.x BETWEEN ? AND ? AND c.y BETWEEN ? AND ?
    ), nearby AS (SELECT * FROM candidates WHERE chord_squared <= ?)`,
    params: [x, x, y, y, z, z, z - bound, z + bound, x - bound, x + bound, y - bound, y + bound, chordSquared],
  };
}

function listingPage(
  viewer: { access: SessionAccess } | { now: number }, query: MarketQuery, after: Position | null, radius?: MarketRadius,
): CommandStatement {
  const member = "access" in viewer;
  const mine = member && query.market === "mine";
  const where = member ? [mine ? canRemove : visible] : ["l.is_public = 1", visible];
  const params: unknown[] = [];
  if (query.market === "work") where.push("l.kind = 'work'");
  if (query.market === "workers") {
    if (query.kind) {
      where.push("l.kind = ?");
      params.push(query.kind);
    } else where.push("l.kind IN ('individual', 'team')");
  }
  if (query.q) {
    where.push("instr(l.search_text, ?) > 0");
    params.push(foldSearch(query.q));
  }
  const nearby = radius && nearbyCities(radius);
  if (!radius && query.cityId) {
    where.push("l.city_id = ?");
    params.push(query.cityId);
  } else if (!radius && query.countryCode) {
    where.push("city.country_code = ?");
    params.push(query.countryCode);
    if (query.regionId) {
      where.push("city.region_id = ?");
      params.push(query.regionId);
    }
  }
  if (after) {
    where.push("(l.published_at, l.id) < (?, ?)");
    params.push(...after);
  }
  const memberFields = member ? `, coalesce(business.public_name, l.display_name) AS display_name,
    ${mine ? "1" : canRemove} AS can_remove, ${mine ? visible : "1"} AS visible` : "";
  const page = `SELECT l.id, l.kind, l.service, l.description, l.published_at,
      l.city_id, city.city_name, city.region_id, city.region_name, city.country_code,
      ${nearby ? "city.chord_squared" : "NULL"} AS chord_squared${memberFields}
    FROM ${member ? "market_member scope CROSS JOIN " : ""}market_listings l
    JOIN ${nearby ? "nearby" : "market_cities"} city ON city.id = l.city_id
    ${publicationJoins}
    WHERE ${where.join(" AND ")}
    ORDER BY l.published_at DESC, l.id DESC LIMIT ${pageSize + 1}`;
  if (!member) return {
    sql: `WITH clock AS (SELECT ? AS at)${nearby?.sql ?? ""} ${page}`,
    params: [viewer.now, ...nearby?.params ?? [], ...params],
  };
  return scopedStatement(viewer.access, `${nearby?.sql ?? ""}, page AS (${page})
    SELECT EXISTS (SELECT 1 FROM market_member) AS allowed, page.*
    FROM acting_session LEFT JOIN page ON 1 ORDER BY page.published_at DESC, page.id DESC`,
  ...nearby?.params ?? [], ...params);
}

interface ListingRow {
  id: string | null; kind: MarketKind; service: string; description: string;
  published_at: number; city_id: string; city_name: string; country_code: string; region_id: string | null;
  region_name: string | null; chord_squared: number | null;
  display_name?: string; can_remove?: number | null; visible?: number;
}

function decodePage(records: readonly unknown[], audience: "public" | "member") {
  const rows = records as readonly ListingRow[];
  const items: PublicMarketListing[] = [];
  for (const row of rows) {
    if (row.id === null || items.length === pageSize) break;
    items.push({
      id: row.id, kind: row.kind, service: row.service, description: row.description,
      location: { cityId: row.city_id, cityName: row.city_name, countryCode: row.country_code,
        regionId: row.region_id, regionName: row.region_name },
      publishedAt: row.published_at,
      distanceMeters: row.chord_squared === null ? null : metersForSquaredChord(row.chord_squared),
      ...(audience === "member" ? {
        displayName: row.display_name, canRemove: row.can_remove === 1, visible: row.visible === 1,
      } : undefined),
    });
  }
  const last = rows.length > pageSize && items.at(-1);
  return { items, page: { hasMore: !!last, cursor: last ? `${last.publishedAt}~${last.id}` : null } };
}

export function readPublicListings(now: number, query: PublicMarketQuery, after: Position | null, radius?: MarketRadius):
  CommandInput<PublicMarketList> {
  return {
    statements: [listingPage({ now }, query, after, radius)],
    decode: ([result]) => publicMarketListSchema.parse(decodePage(result?.results ?? [], "public")),
  };
}

export function readListings(access: SessionAccess, query: MarketQuery, after: Position | null, radius?: MarketRadius):
  CommandInput<MarketList | "UNAUTHENTICATED" | "NOT_FOUND"> {
  return {
    statements: [listingPage({ access }, query, after, radius)],
    decode: ([result]) => {
      const records = result?.results ?? [];
      const row = records[0] as { allowed: number } | undefined;
      if (!row) return "UNAUTHENTICATED";
      if (!row.allowed) return "NOT_FOUND";
      return marketListSchema.parse(decodePage(records, "member"));
    },
  };
}
