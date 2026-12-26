import { expect, test } from "bun:test";
import { languageName } from "../src/locales";

test("European Portuguese is named as plain Portuguese in every language", () => {
  expect(languageName("pt-PT", "en")).toBe("Portuguese");
  expect(languageName("pt-PT", "de")).toBe("Portugiesisch");
  expect(languageName("pt-PT", "pt-PT")).toBe("Português");
});

test("other variants keep their country", () => {
  expect(languageName("pt-BR", "en")).toBe("Portuguese (Brazil)");
  expect(languageName("de-CH", "en")).toBe("German (Switzerland)");
});

test("an unknown or malformed tag has no name", () => {
  expect(languageName("qaa", "en")).toBeUndefined();
  expect(languageName("not a tag", "en")).toBeUndefined();
});

test("a runtime without Intl.DisplayNames has no names", () => {
  const { DisplayNames } = Intl;
  Object.assign(Intl, { DisplayNames: undefined });
  try {
    expect(languageName("pt-PT", "en")).toBeUndefined();
  } finally {
    Object.assign(Intl, { DisplayNames });
  }
});
