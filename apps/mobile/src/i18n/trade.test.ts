import { expect, test } from "bun:test";
import { createMobileTranslator } from "@plannearby/i18n/mobile";
import { tradeName } from "./trade";

const { t } = createMobileTranslator("en");

test("every trade code reads as its name", () => {
  expect(["carpentry", "electrical", "plumbing", "painting", "locksmith", "general", "other"].map(code => tradeName(t, code)))
    .toEqual(["Carpentry", "Electrical work", "Plumbing", "Painting", "Locksmithing", "General work", "Other trade"]);
});

test("a reference, free text and a missing title stay as they are", () => {
  expect(tradeName(t, "BB-1042")).toBe("BB-1042");
  expect(tradeName(t, "Door fitting")).toBe("Door fitting");
  expect(tradeName(t, null)).toBeNull();
  expect(tradeName(t, undefined)).toBeUndefined();
});
