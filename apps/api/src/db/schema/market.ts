import { sql } from "drizzle-orm";
import { check, index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { membershipRoles } from "./access";
import { accounts } from "./identity";

export const marketCities = sqliteTable("market_cities", {
  id: text().notNull().primaryKey(),
  countryCode: text("country_code").notNull(),
  regionId: text("region_id"),
  regionName: text("region_name"),
  cityName: text("city_name").notNull(),
  x: real().notNull(),
  y: real().notNull(),
  z: real().notNull(),
}, (t) => [
  check("market_cities_identity", sql`${t.id} GLOB '[1-9]*' AND ${t.id} NOT GLOB '*[^0-9]*' AND ${t.countryCode} GLOB '[A-Z][A-Z]'`),
  check("market_cities_region", sql`(${t.regionId} IS NULL AND ${t.regionName} IS NULL) OR
    (${t.regionId} IS NOT NULL AND ${t.regionName} IS NOT NULL AND ${t.regionId} GLOB ${t.countryCode} || '.?*')`),
  check("market_cities_vector", sql`${t.x} BETWEEN -1 AND 1 AND ${t.y} BETWEEN -1 AND 1 AND ${t.z} BETWEEN -1 AND 1`),
  index("market_cities_region").on(t.countryCode, t.regionId, t.id),
  index("market_cities_z").on(t.z),
]);

export const marketListings = sqliteTable("market_listings", {
  id: text().notNull().primaryKey(),
  authorId: text("author_id").notNull().references(() => accounts.id),
  teamGrantId: text("team_grant_id").references(() => membershipRoles.id),
  kind: text({ enum: ["work", "individual", "team"] }).notNull(),
  cityId: text("city_id").notNull().references(() => marketCities.id),
  displayName: text("display_name"),
  service: text().notNull(),
  description: text().notNull(),
  searchText: text("search_text").notNull(),
  publishedAt: integer("published_at").notNull(),
  isPublic: integer("is_public", { mode: "boolean" }).notNull().default(false),
}, (t) => [
  check("market_listings_kind", sql`${t.kind} IN ('work', 'individual', 'team')`),
  check("market_listings_scope", sql`(${t.kind} = 'team' AND ${t.teamGrantId} IS NOT NULL AND ${t.displayName} IS NULL) OR
    (${t.kind} <> 'team' AND ${t.teamGrantId} IS NULL AND ${t.displayName} IS NOT NULL)`),
  check("market_listings_public", sql`${t.isPublic} IN (0, 1)`),
  index("market_listings_kind_page").on(t.kind, t.publishedAt, t.id),
  index("market_listings_workers_page").on(t.publishedAt, t.id).where(sql`${t.kind} IN ('individual', 'team')`),
  index("market_listings_public_page").on(t.publishedAt, t.id).where(sql`${t.isPublic} = 1`),
  index("market_listings_city_page").on(t.cityId, t.kind, t.publishedAt, t.id),
  index("market_listings_author").on(t.authorId, t.publishedAt, t.id),
  index("market_listings_team").on(t.teamGrantId).where(sql`${t.teamGrantId} IS NOT NULL`),
]);
