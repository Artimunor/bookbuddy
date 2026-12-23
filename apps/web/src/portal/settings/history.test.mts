import { expect, test } from "bun:test";
import type { HistoryController, HistoryState } from "@plannearby/api-client";
import type { AccountHistory } from "@plannearby/api-contract";
import { createWebTranslator } from "@plannearby/i18n/web";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Choose, Confirm, groupsNeeded } from "./history";

const places = Array.from({ length: 40 }, (_, index) => `place-${index + 1}`);
const history: AccountHistory = {
  asOf: 1, hiddenBefore: null, kept: { jobs: 1, attendance: 0, messages: 0, ratings: 0 },
  groups: { places, notices: ["notice"], posts: ["ad"], uploads: ["photo"], availability: [], live_location: [], check_in_locations: [] },
  names: { ...Object.fromEntries(places.map((id, index) => [id, `Flat ${index + 1}`])), ad: "Doors & locks" },
};
const state: HistoryState = {
  step: "choose", busy: null, history, chosen: ["places", "posts"], code: { expiresAt: Date.now() + 600_000, resendAt: 0 }, problem: null,
  visibilityProblem: null, deleted: [],
};
const { t } = createWebTranslator("en");
const props = { controller: {} as HistoryController, state, history, offline: false, t, locale: "en" };
const choose = (needed: Parameters<typeof Choose>[0]["needed"]) => renderToStaticMarkup(createElement(Choose, { ...props, needed, canHide: true }));
const items = (html: string) => [...html.matchAll(/<bdi>(.*?)<\/bdi>/g)].map((match) => match[1]);
const disabled = (html: string) => [...html.matchAll(/<input[^>]*>/g)].map(([input]) => input.includes("disabled"));
const everyName = [...places.map((_, index) => `Flat ${index + 1}`), "Doors &amp; locks"];

test("a place or upload that this tab's request still needs is blocked, and nothing else is", () => {
  const draft = (placeId: string | null, media: string[] = []) => ({ placeId, media: media.map((id) => ({ id, kind: "photo" as const })) });
  expect(groupsNeeded(history, null)).toEqual([]);
  expect(groupsNeeded(history, draft("used-place", ["sent-photo"]), "used-place")).toEqual([]);
  expect(groupsNeeded(history, draft("place-7"))).toEqual(["places"]);
  // Sent, but no answer came: the same request must still be able to go out.
  expect(groupsNeeded(history, null, "place-7")).toEqual(["places"]);
  expect(groupsNeeded(history, draft("place-7", ["photo"]))).toEqual(["places", "uploads"]);

  // The switches: places, notifications, ads, uploads, hiding.
  expect(disabled(choose([]))).toEqual([false, false, false, false, false]);
  const blocked = choose(["places"]);
  expect(disabled(blocked)).toEqual([true, false, false, false, false]);
  expect(blocked).toContain("still names one of these places");
});

test("every place and ad that goes is named in the list and again above Delete", () => {
  expect(items(choose([]))).toEqual(everyName);
  const confirm = renderToStaticMarkup(createElement(Confirm, { ...props, state: { ...state, step: "code" }, email: "claire@example.test" }));
  expect(items(confirm.slice(0, confirm.lastIndexOf("Delete</button>")))).toEqual(everyName);
  const adsOnly = renderToStaticMarkup(createElement(Confirm, { ...props, state: { ...state, step: "code", chosen: ["posts"] }, email: "claire@example.test" }));
  expect(items(adsOnly)).toEqual(["Doors &amp; locks"]);
});
