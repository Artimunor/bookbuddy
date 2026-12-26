import { expect, test } from "bun:test";
import { activeContextSchema, publicMarketQuerySchema, type MarketListing } from "@plannearby/api-contract";
import { createWebTranslator } from "@plannearby/i18n/web";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListingCard } from "../../market/feed";
import { changeArea, marketQuery, type Filters } from "../../market/model";
import { MemberListingCard } from "./feed";
import { publicationDraft, teamName } from "./model";

const filters: Filters = {
  area: "radius", q: "  Pilates  ", kind: "team", radiusKm: "15",
  place: { countryCode: "CH", region: { regionId: "CH.GE", name: "Genève" }, city: { cityId: "2660646", label: "Genève" } },
};

test("a region used to find the centre does not constrain a cross-border radius or leak into other scopes", () => {
  expect(publicMarketQuerySchema.parse(marketQuery("workers", filters))).toEqual({
    market: "workers", kind: "team", q: "Pilates", countryCode: "CH", cityId: "2660646", radiusKm: 15,
  });
  expect(marketQuery("work", changeArea(filters, "city"))).toEqual({ market: "work", q: "Pilates", countryCode: "CH", cityId: "2660646" });
  const region = changeArea(filters, "region");
  expect(marketQuery("work", region)).toEqual({ market: "work", q: "Pilates", countryCode: "CH", regionId: "CH.GE" });
  const country = changeArea(region, "country");
  expect(marketQuery("work", country)).toEqual({ market: "work", q: "Pilates", countryCode: "CH" });
  expect(publicMarketQuerySchema.safeParse(marketQuery("work", changeArea(country, "city"))).success).toBe(false);
  expect(marketQuery("work", changeArea(filters, "anywhere"))).toEqual({ market: "work", q: "Pilates" });
  expect(marketQuery("mine", filters)).toEqual({ market: "mine" });
});

test("a guest can narrow any specialty to individuals or include every worker without filtering work ads", () => {
  const search = { ...changeArea(filters, "anywhere"), q: "Bookbinding", kind: "individual" as const };
  expect(publicMarketQuerySchema.parse(marketQuery("workers", search))).toEqual({
    market: "workers", q: "Bookbinding", kind: "individual",
  });
  expect(marketQuery("workers", { ...search, kind: "all" })).toEqual({ market: "workers", q: "Bookbinding" });
  expect(marketQuery("work", search)).toEqual({ market: "work", q: "Bookbinding" });
});

test.each(["", "-3", "1.5", "1e2", "1 km", "1001"])("radius input %j cannot silently widen or truncate the search", radiusKm => {
  const query = marketQuery("work", { ...filters, radiusKm });
  expect(publicMarketQuerySchema.safeParse(query).success).toBe(false);
});

test("only an active provider admin can present a business as the advertiser", () => {
  const business = { contextId: "business-context", businessId: "team", businessName: "Atlas" };
  expect(teamName(activeContextSchema.parse({ contextId: "member", role: "customer", businessId: null }))).toBeUndefined();
  expect(teamName(activeContextSchema.parse({ ...business, role: "foreman" }))).toBeUndefined();
  expect(teamName(activeContextSchema.parse({ ...business, role: "provider_admin" }))).toBe("Atlas");
});

test.each(["work", "individual", "team"] as const)("a %s ad requires the publisher to enter their own sign-in email and agree to share it", kind => {
  const context = activeContextSchema.parse({ contextId: "admin", role: "provider_admin", businessId: "team", businessName: "Atlas" });
  const fields = new FormData();
  fields.set("displayName", "Pilates instructor");
  fields.set("service", "Pilates");
  fields.set("description", "Small groups");
  fields.set("audience", "members");
  fields.set("consent", "members");
  const email = "publisher@example.test";
  const draft = () => publicationDraft(fields, kind, context, filters.place, email).draft;
  expect(draft()).toBeNull();
  fields.set("replyEmail", "another@example.test");
  expect(draft()).toBeNull();
  fields.set("replyEmail", " Publisher@Example.test ");
  expect(draft()?.replyEmail).toBe(email);
  expect(draft()).not.toHaveProperty("sharePublicly");
  fields.set("audience", "public");
  expect(draft()).toBeNull();
  fields.set("consent", "public");
  expect(draft()).toMatchObject({ shareWithMembers: true, sharePublicly: true });
  fields.set("audience", "members");
  expect(draft()).toBeNull();
  fields.delete("consent");
  expect(draft()).toBeNull();
});

test("a missing country or city points the publisher at that field", () => {
  const context = activeContextSchema.parse({ contextId: "member", role: "customer", businessId: null });
  const fields = new FormData();
  const email = "publisher@example.test";
  for (const [name, value] of [["displayName", "Pilates instructor"], ["service", "Pilates"], ["description", "Small groups"],
    ["replyEmail", email], ["audience", "members"], ["consent", "members"]] as const) fields.set(name, value);
  expect(publicationDraft(fields, "individual", context, { countryCode: "" }, email)).toEqual({ draft: null, field: "countryCode" });
  expect(publicationDraft(fields, "individual", context, { countryCode: "CH" }, email)).toEqual({ draft: null, field: "cityId" });
});

test.each(["service", "description"])("public contact details identify the offending %s field before publishing", name => {
  const context = activeContextSchema.parse({ contextId: "member", role: "customer", businessId: null });
  const fields = new FormData();
  const email = "publisher@example.test";
  fields.set("displayName", "Pilates instructor");
  fields.set("service", "Pilates");
  fields.set("description", "Small groups");
  fields.set("replyEmail", email);
  fields.set("audience", "public");
  fields.set("consent", "public");
  fields.set(name, "Call +41 22 555 01 23");
  expect(publicationDraft(fields, "individual", context, filters.place, email)).toEqual({ draft: null, field: name });
});

test("guest cards show the ad without member names or actions, even for removable listings", () => {
  const { t } = createWebTranslator("en");
  const view = { t, dates: new Intl.DateTimeFormat("en"), countries: new Intl.DisplayNames("en", { type: "region" }) };
  const listing: MarketListing = {
    id: "ad", kind: "team", displayName: "Atlas", service: "Pilates", description: "Small groups",
    publishedAt: 1_800_000_000_000, canRemove: true, visible: false, distanceMeters: null,
    location: { countryCode: "CH", regionId: "CH.GE", regionName: "Genève", cityName: "Genève", cityId: "2660646" },
  };
  const guest = renderToStaticMarkup(createElement(ListingCard, { view, listing }));
  expect(guest).toContain(listing.service);
  expect(guest).toContain(listing.description);
  expect(guest).toContain(listing.location.cityName);
  expect(guest).not.toContain(listing.displayName);
  expect(guest).not.toContain(t("shared.market.hidden"));
  expect(guest).not.toContain(t("shared.market.remove"));
  expect(guest).not.toContain(t("shared.market.contact"));
  const render = (ad: MarketListing) => renderToStaticMarkup(createElement(MemberListingCard, {
    view, listing: ad, onSelect: () => { throw new Error("An action requires user input"); },
  }));
  const hidden = render(listing);
  expect(hidden).toContain(listing.displayName);
  expect(hidden).toContain(t("shared.market.hidden"));
  expect(hidden).toContain(t("shared.market.remove"));
  expect(hidden).not.toContain(t("shared.market.contact"));
  const visible = render({ ...listing, visible: true, canRemove: false });
  expect(visible).not.toContain(t("shared.market.remove"));
  expect(visible).toContain(t("shared.market.contact"));
  expect(visible).not.toContain("mailto:");
});
