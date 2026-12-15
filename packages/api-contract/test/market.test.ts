import { expect, test } from "bun:test";
import {
  marketDraftSchema, marketListSchema, marketQuerySchema, publicMarketListSchema, publicMarketQuerySchema,
  publishMarketListingRoute, removeMarketListingRoute, revealMarketContactRoute,
} from "../src";

const city = { countryCode: "FR", cityId: "2988507" };
const center = { market: "workers", kind: "individual", ...city, regionId: "FR.11" };

test("market geography accepts a real hierarchy, not partial or contradictory scopes", () => {
  expect(marketQuerySchema.parse({ ...center, radiusKm: "25" })).toEqual({ ...center, radiusKm: 25 });
  const search = { ...center, q: " coupe ", radiusKm: "25", cursor: "page.2" };
  expect(publicMarketQuerySchema.parse(search)).toEqual({ ...search, q: "coupe", radiusKm: 25 });
  expect(publicMarketQuerySchema.parse({ market: "work" })).toEqual({ market: "work" });
  expect(publicMarketQuerySchema.parse({ market: "workers", kind: "team" })).toEqual({ market: "workers", kind: "team" });
  expect(publicMarketQuerySchema.safeParse({ market: "mine" }).success).toBe(false);
  expect(marketQuerySchema.parse({ market: "mine" })).toEqual({ market: "mine" });
  for (const query of [
    { market: "work", regionId: "FR.11" }, { market: "mine", cityId: city.cityId },
    { market: "work", countryCode: "FR", radiusKm: "2" }, { ...center, regionId: "DE.11" },
    { ...center, regionId: "FR.00" }, { ...center, cityId: "001" }, { ...center, countryCode: "ZZ", regionId: "ZZ.11" },
    { ...center, market: "work" }, { ...center, market: "mine" }, { ...center, kind: "work" },
    { ...center, lat: "48.8" }, { ...center, q: "\t" }, { ...center, q: "cut\0hair" },
  ]) {
    expect(marketQuerySchema.safeParse(query).success).toBe(false);
    expect(publicMarketQuerySchema.safeParse(query).success).toBe(false);
  }
  for (const radiusKm of [0, -1, 0.1, 1001, "", " 1", "+1", "01", "1e2", "1.5", "1km", true, ["1", "2"]]) {
    expect(marketQuerySchema.safeParse({ ...center, radiusKm }).success).toBe(false);
  }
});

test("the public projection accepts geography and pagination but no member or account fields", () => {
  const item = {
    id: "ad-1", kind: "team", service: "Massage", description: "À domicile", distanceMeters: 560, publishedAt: 1_800_000_000_000,
    location: { ...city, regionId: "FR.11", regionName: "Île-de-France", cityName: "Paris" },
  };
  const page = { cursor: "page.2", hasMore: true };
  const feed = { items: [item], page };
  expect(publicMarketListSchema.parse(feed)).toEqual(feed);
  expect(marketListSchema.safeParse(feed).success).toBe(false);
  const member = { displayName: "Studio", visible: true, canRemove: false };
  expect(marketListSchema.safeParse({ items: [{ ...item, ...member }], page }).success).toBe(true);
  for (const [field, value] of Object.entries({ ...member, replyEmail: "private@example.test", accountId: "private" })) {
    expect(publicMarketListSchema.safeParse({ items: [{ ...item, [field]: value }], page }).success).toBe(false);
  }
  expect(publicMarketListSchema.safeParse({ ...feed, page: { ...page, accountId: "private" } }).success).toBe(false);
});

const ad = {
  ...city, expectedContextId: "ctx-1", service: "剪发 & coiffure", description: "Coupe, soin et coiffage à domicile.",
  replyEmail: "reply+market@example.test", shareWithMembers: true,
};

test("publication requires deliberate contact consent and cannot forge a business identity", () => {
  const personal = { ...ad, kind: "individual", displayName: "Zoë" };
  expect(marketDraftSchema.parse({ ...personal, service: ` ${personal.service} ` })).toEqual(personal);
  const team = { ...ad, kind: "team" };
  expect(marketDraftSchema.parse(team)).toEqual(team);
  expect(marketDraftSchema.parse({ ...team, replyEmail: "  Reply+MARKET@Example.Test  " })).toEqual(team);
  for (const payload of [
    { ...ad, kind: "work" }, { ...personal, kind: "team" }, { ...team, businessId: "other" },
    { ...personal, expectedContextId: undefined }, { ...personal, shareWithMembers: false }, { ...personal, shareWithMembers: "true" },
    { ...personal, replyEmail: undefined }, { ...team, replyEmail: undefined },
    { ...personal, replyEmail: "reply@example.test?bcc=other@example.test" }, { ...personal, description: "https://example.test/" },
    { ...personal, service: "ask me at reply@example.test" }, { ...personal, displayName: "   " },
  ]) expect(publishMarketListingRoute.input.safeParse({ body: { operationId: "op-1", payload } }).success).toBe(false);
  expect(removeMarketListingRoute.input.safeParse({ params: { id: "ad-1" }, body: { operationId: "op-2", payload: {} } }).success).toBe(false);
});

test("public consent is additional, explicit and absent on legacy drafts", () => {
  const legacy = { ...ad, kind: "team", description: "Ask @studio" };
  expect(marketDraftSchema.parse(legacy)).not.toHaveProperty("sharePublicly");
  const draft = { ...ad, kind: "team", sharePublicly: true };
  expect(marketDraftSchema.parse(draft)).toEqual(draft);
  for (const sharePublicly of [false, null, "true", 1]) {
    expect(marketDraftSchema.safeParse({ ...draft, sharePublicly }).success).toBe(false);
  }
  expect(marketDraftSchema.safeParse({ ...draft, shareWithMembers: undefined }).success).toBe(false);
});

test("public ad copy rejects common contact details without treating prices or years as phones", () => {
  const draft = { ...ad, kind: "work", displayName: "Zoë", sharePublicly: true };
  for (const contact of [
    "zoe＠example．com", "Zoë @ example . com", "@studio", "＠\u200bstudio", "t.me/studio", "studio．ex\u200bample",
    "ｈｔｔｐｓ：／／studio", "+33 (0)6 12 34 56 78", "555-0123", "０６１２３４５６７８", "٠١٢٣ ٤٥٦ ٧٨٩",
    "2020–2025. Call (415) 555‑0123",
  ]) {
    for (const field of ["service", "description"]) {
      expect(marketDraftSchema.safeParse({ ...draft, [field]: contact }).success).toBe(false);
    }
  }
  const description = "2018–2024 experience, from 2026-03-01. €12 500.00 or 10 classes @25 € each. 1200–2500 €. 欢迎。谢谢";
  expect(marketDraftSchema.parse({ ...draft, description }).description).toBe(description);
});

test("contact requires a scoped command and never accepts a caller-selected address", () => {
  const params = { id: "ad-1" };
  const body = { operationId: "op-2", payload: { expectedContextId: "ctx-1" } };
  for (const input of [
    { params }, { params, body: { payload: body.payload } }, { params, body: { ...body, payload: {} } },
    { params, body: { ...body, payload: { ...body.payload, replyEmail: ad.replyEmail } } },
  ]) expect(revealMarketContactRoute.input.safeParse(input).success).toBe(false);
  expect(publishMarketListingRoute.output.safeParse({ id: params.id, replyEmail: ad.replyEmail }).success).toBe(false);
});
