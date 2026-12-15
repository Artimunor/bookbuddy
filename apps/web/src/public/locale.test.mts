import { createWebTranslator } from "@plannearby/i18n/web";
import { expect, test } from "bun:test";
import { publicPageMeta, readLocaleCookie, stripLocalePrefix, switchLocalePath } from "./locale";

test("stripLocalePrefix normalizes localized public paths", () => {
  expect(stripLocalePrefix("/en/")).toBe("/");
  expect(stripLocalePrefix("/en")).toBe("/");
  expect(stripLocalePrefix("/pt-PT/deck")).toBe("/deck");
  expect(stripLocalePrefix("/pt-PT/deck/")).toBe("/deck");
  expect(stripLocalePrefix("/en/services/repairs")).toBe("/services/repairs");
  expect(stripLocalePrefix("/unknown/path")).toBe("/");
});

test("switchLocalePath maps current page across locales", () => {
  expect(switchLocalePath("/en/", "pt-PT")).toBe("/pt-PT/");
  expect(switchLocalePath("/en/deck", "pt-PT")).toBe("/pt-PT/deck");
  expect(switchLocalePath("/pt-PT/services/repairs", "en")).toBe("/en/services/repairs");
});

test("switching languages keeps the public marketplace and its guest metadata", () => {
  const { t } = createWebTranslator("pt-PT");
  expect(switchLocalePath("/en/market/", "pt-PT")).toBe("/pt-PT/market");
  const meta = publicPageMeta("pt-PT", "/market");
  expect(meta.title).toContain(t("shared.market.title"));
  expect(meta.description).toBe(t("shared.market.guestHint"));
});

test("readLocaleCookie reads valid enabled tags and ignores unknown values", () => {
  expect(readLocaleCookie("foo=1; plannearby_ui_locale=pt-PT; bar=2")).toBe("pt-PT");
  expect(readLocaleCookie("plannearby_ui_locale=en")).toBe("en");
  expect(readLocaleCookie("plannearby_ui_locale=fr")).toBe("fr");
  expect(readLocaleCookie("plannearby_ui_locale=ga")).toBe("ga");
  expect(readLocaleCookie("plannearby_ui_locale=nb")).toBe("nb");
  expect(readLocaleCookie("plannearby_ui_locale=de-CH")).toBe("de-CH");
  expect(readLocaleCookie("plannearby_ui_locale=is")).toBe("is");
  expect(readLocaleCookie("plannearby_ui_locale=ja")).toBeUndefined();
  expect(readLocaleCookie(undefined)).toBeUndefined();
});

test("publicPageMeta returns localized title and description for landing and deck", () => {
  expect(publicPageMeta("en", "/").title).toContain("Plan Nearby");
  expect(publicPageMeta("en", "/deck").title).toContain("Commercial Deck");
  expect(publicPageMeta("pt-PT", "/deck").title).toContain("Apresentação Comercial");
});
