import { expect, test } from "bun:test";
import { portalDocumentPath, redirectPublicEntry } from "./host";
import { localizedPath, matchPublicEntry, publicPaths } from "./public-paths";

test("matchPublicEntry matches all public paths including /deck with or without trailing slash", () => {
  expect(matchPublicEntry("/")).toBe("/");
  expect(matchPublicEntry("/deck")).toBe("/deck");
  expect(matchPublicEntry("/deck/")).toBe("/deck");
  expect(matchPublicEntry("/services/repairs/")).toBe("/services/repairs");
  expect(matchPublicEntry("/en/deck")).toBeUndefined();
  expect(matchPublicEntry("/portal/sign-in")).toBeUndefined();
});

test("the public market negotiates language without intercepting localized or member routes", () => {
  for (const pathname of ["/market", "/market/"]) {
    const response = redirectPublicEntry("GET", new URL(`https://plannearby.com${pathname}`), undefined, "fr-FR");
    expect(response?.headers.get("Location")).toBe("/fr/market");
    expect(portalDocumentPath.test(pathname)).toBe(false);
  }
  expect(matchPublicEntry("/fr/market")).toBeUndefined();
  expect(portalDocumentPath.test("/fr/market")).toBe(false);
  expect(matchPublicEntry("/portal/market")).toBeUndefined();
  expect(portalDocumentPath.test("/portal/market")).toBe(true);
});

test("redirectPublicEntry negotiates locale cookie before Accept-Language and preserves query", () => {
  const deckFromHeader = redirectPublicEntry(
    "GET",
    new URL("https://plannearby.com/deck?slide=6"),
    undefined,
    "pt-PT,pt;q=0.9,en;q=0.8",
  );
  expect(deckFromHeader?.status).toBe(302);
  expect(deckFromHeader?.headers.get("Location")).toBe("/pt-PT/deck?slide=6");
  expect(deckFromHeader?.headers.get("Cache-Control")).toBe("private, no-store");

  const cookieOverridesHeader = redirectPublicEntry(
    "GET",
    new URL("https://plannearby.com/deck/"),
    "plannearby_ui_locale=en",
    "pt-PT,pt;q=0.9",
  );
  expect(cookieOverridesHeader?.headers.get("Location")).toBe("/en/deck");

  const euLocaleFromHeader = redirectPublicEntry("HEAD", new URL("https://plannearby.com/"), undefined, "de-AT,de;q=0.9");
  expect(euLocaleFromHeader?.headers.get("Location")).toBe("/de/");

  const swissFromHeader = redirectPublicEntry("HEAD", new URL("https://plannearby.com/"), undefined, "de-CH,de;q=0.9");
  expect(swissFromHeader?.headers.get("Location")).toBe("/de-CH/");

  const norwegianFromHeader = redirectPublicEntry("HEAD", new URL("https://plannearby.com/"), undefined, "no-NO,nb;q=0.8");
  expect(norwegianFromHeader?.headers.get("Location")).toBe("/nb/");

  const icelandicFromHeader = redirectPublicEntry("HEAD", new URL("https://plannearby.com/"), undefined, "is-IS");
  expect(icelandicFromHeader?.headers.get("Location")).toBe("/is/");

  const homeDefault = redirectPublicEntry("HEAD", new URL("https://plannearby.com/"), undefined, "ja-JP");
  expect(homeDefault?.headers.get("Location")).toBe("/en/");

  const postIgnored = redirectPublicEntry("POST", new URL("https://plannearby.com/deck"), undefined, "en");
  expect(postIgnored).toBeUndefined();
});

test("portalDocumentPath matches portal and opaque link paths without capturing public pages", () => {
  expect(portalDocumentPath.test("/portal")).toBe(true);
  expect(portalDocumentPath.test("/portal/")).toBe(true);
  expect(portalDocumentPath.test("/portal/sign-in")).toBe(true);
  expect(portalDocumentPath.test("/portal/register")).toBe(true);
  expect(portalDocumentPath.test("/l/abc123")).toBe(true);
  expect(portalDocumentPath.test("/deck")).toBe(false);
  expect(portalDocumentPath.test("/en/deck")).toBe(false);
  expect(portalDocumentPath.test("/api/v1/session")).toBe(false);
});

test("localizedPath formats canonical paths cleanly for every public path", () => {
  for (const path of publicPaths) {
    expect(localizedPath("en", path)).toBe(`/en${path}`);
    expect(localizedPath("pt-PT", path)).toBe(`/pt-PT${path}`);
  }
});
