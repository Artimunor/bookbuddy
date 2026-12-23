import { expect, test } from "bun:test";
import { languageNotChosen, languageUnsure, sourceLanguage, sourceLanguageOptions } from "./language";

test("the form offers the reading language, then the app language, until the person chooses", () => {
  expect(sourceLanguage(languageNotChosen, "es", "en")).toBe("es");
  expect(sourceLanguage(languageNotChosen, null, "pt-PT")).toBe("pt-PT");
  expect(sourceLanguage(languageNotChosen, undefined, "en")).toBe("en");
  expect(sourceLanguage("de", "es", "en")).toBe("de");
});

test("Not sure sends no language, whatever the defaults are", () => {
  expect(sourceLanguage(languageUnsure, "es", "en")).toBeNull();
});

test("a language the list does not know stays selectable so it is not silently replaced", () => {
  const options = sourceLanguageOptions("en", "fr-CA");
  expect(options.map(option => option.tag)).toContain("fr-CA");
  expect(options.map(option => option.tag)).toEqual(expect.arrayContaining(["en", "pt-PT", "ar"]));
  expect(options.find(option => option.tag === "es")?.label).toBe("Spanish");
});
