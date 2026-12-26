import { expect, spyOn, test } from "bun:test";
import { homeProjectionSchema } from "@plannearby/api-contract";
import { createWebTranslator } from "@plannearby/i18n/web";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { createTimes } from "../time";
import { VisitSummaryCard } from "./summary";

const start = Date.parse("2026-11-25T08:00:00Z");
const base = {
  jobId: "job-1", reference: "BB-1", title: "plumbing", siteZone: "Europe/Madrid", providerName: "Reform Archive", crewName: null,
  journey: { step: "visit", cancelled: false, complete: false },
};
const visitFor = (patch: object) => ({
  visitId: "visit-1", window: { startsAt: start, endsAt: start + 3_600_000 }, step: null, status: "confirmed", arrival: null, nextUpdateAt: null,
  source: { at: start - 600_000, by: "Mateo" }, ...patch,
});
function card(visit: object) {
  const home = homeProjectionSchema.parse({ audience: "customer", unreadCount: 0, place: null, liveVisits: [{ ...base, visit }], decisions: [], upcoming: [], recent: [] });
  if (home.audience !== "customer") throw new Error("customer fixture expected");
  const { t } = createWebTranslator("en");
  return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(VisitSummaryCard, { item: home.liveVisits[0]!, to: "/portal/jobs/job-1/visits/visit-1", t, times: createTimes("en") })));
}

function before<R>(at: number, run: () => R): R {
  const now = spyOn(Date, "now").mockReturnValue(at);
  try { return run(); } finally { now.mockRestore(); }
}

test("a visit reads booked before the crew sets off and on the way after, with or without a shared position", () => {
  expect(before(start, () => card(visitFor({})))).toContain("Visit booked");
  const departed = card(visitFor({ step: "on_the_way", status: "on_the_way", source: { at: start - 60_000, by: null } }));
  expect(departed).toContain("On the way");
  expect(departed).toContain('aria-label="Step 2 of 5: On the way"');
  expect(departed).not.toContain("Visit booked");
  expect(departed).toContain("09:00");
});

test("on the way, the booked window is named and the crew's own estimate is not taken for it", () => {
  const travelling = { step: "on_the_way", status: "on_the_way" };
  expect(before(start, () => card(visitFor(travelling)))).toContain("Agreed window");
  const estimated = before(start, () => card(visitFor({ ...travelling, arrival: { startsAt: start + 600_000, endsAt: start + 1_200_000 } })));
  expect(estimated).toContain("09:10");
  expect(estimated).not.toContain("Agreed window");
});

test("once the crew has checked in the card follows the check-in", () => {
  const onSite = card(visitFor({ step: "on_site", status: "on_site" }));
  expect(onSite).toContain("Crew on site");
  expect(onSite).not.toContain("data-status=\"on-the-way\"");
});

test("a booked visit nobody reported on stops reading booked when its window ends", () => {
  const passed = before(start + 3_600_000, () => card(visitFor({})));
  expect(passed).not.toContain("Visit booked");
  expect(passed).toContain("Arrival window passed; no arrival update yet");
  expect(passed).toContain("09:00");
});
