import { expect, test } from "bun:test";
import { closedRequest, requestTwin, toggleRequest, type RequestTwinCopy } from "./request-twin";

const copy: RequestTwinCopy = {
  original: language => `Original · ${language}`,
  translation: language => `Machine translation · ${language}`,
  pending: "pending", unavailable: "unavailable",
  showOriginal: "Show original", hideOriginal: "Hide original", unknownLanguage: "unknown",
};
const names: Record<string, string> = { en: "English", es: "Spanish" };
const name = (tag: string) => names[tag];
const text = { originalText: "The door sticks.", originalLanguage: "en" };

test("a ready translation leads and keeps the original behind the disclosure", () => {
  expect(requestTwin({ ...text, translation: { status: "ready", language: "es", text: "La puerta se atasca." } }, name, copy)).toEqual({
    state: "translated",
    translation: { text: "La puerta se atasca.", label: "Machine translation · Spanish" },
    original: { text: "The door sticks.", label: "Original · English" },
    disclosure: { showLabel: "Show original", hideLabel: "Hide original", initiallyOpen: false },
  });
});

test("pending, unavailable and missing translations show the original as the main text", () => {
  expect(requestTwin({ ...text, translation: { status: "pending" } }, name, copy)).toMatchObject({ state: "pending", status: "pending", original: { text: "The door sticks." } });
  expect(requestTwin({ ...text, translation: { status: "unavailable" } }, name, copy)).toMatchObject({ state: "unavailable", status: "unavailable", original: { text: "The door sticks." } });
  expect(requestTwin({ ...text, translation: null }, name, copy)).toEqual({ state: "original", original: { text: "The door sticks.", label: "Original · English" } });
});

test("an unnamed language falls back to the unknown label and a voice-only request has no card", () => {
  expect(requestTwin({ originalText: "Hola", originalLanguage: null }, name, copy)).toMatchObject({ original: { label: "Original · unknown" } });
  expect(requestTwin({ originalText: "Hola", originalLanguage: "xx", translation: { status: "ready", language: "yy", text: "Hi" } }, name, copy))
    .toMatchObject({ original: { label: "Original · unknown" }, translation: { label: "Machine translation · unknown" } });
  expect(requestTwin({ originalText: null, originalLanguage: null }, name, copy)).toBeNull();
});

test("opening the customer's request twice requests it once", () => {
  const opened = toggleRequest(closedRequest);
  expect(opened).toEqual({ open: true, requested: true });
  expect(toggleRequest(opened)).toEqual({ open: false, requested: true });
  expect(toggleRequest(toggleRequest(opened))).toEqual({ open: true, requested: true });
});
