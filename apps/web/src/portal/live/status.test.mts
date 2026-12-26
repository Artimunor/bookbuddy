import { expect, spyOn, test } from "bun:test";
import { customerLiveVisitSchema } from "@plannearby/api-contract";
import { createWebTranslator } from "@plannearby/i18n/web";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTimes } from "../time";
import { VisitStatus } from "./status";

const times = createTimes("en");

const start = Date.parse("2026-11-25T08:10:00Z");
const end = start + 600_000;
const at = start - 300_000;
const arrival = { id: "arrival", kind: "on_the_way", recordedAt: at, sharedByName: "Mateo", band: { startsAt: start, endsAt: end } };
const visit = customerLiveVisitSchema.parse({
  visitId: "visit-1", job: { id: "job-1", reference: "BB-1", title: "plumbing", placeAlias: "Villa" },
  window: { id: "window-1", startsAt: at, endsAt: end + 600_000 },
  siteZone: "Europe/Madrid", providerName: "Reform Archive", foremanName: null, jobThreadId: null, completionId: null,
  confirmedCrewNames: ["Lia Ramos"],
  live: { status: "on_the_way", step: "on_the_way", since: at, source: { at, sharedByName: "Mateo" }, arrival, nextUpdateAt: null },
  moments: [arrival], page: { hasMore: false, cursor: null },
});

test("Live stops announcing the travel stage at estimate expiry", () => {
  const { t } = createWebTranslator("en");
  const now = spyOn(Date, "now").mockReturnValue(end - 1);
  const render = (data = visit) => renderToStaticMarkup(createElement(VisitStatus, { visit: data, t, times }));
  try {
    const active = render();
    expect(active).toContain('data-state="live"');
    expect(active).toContain('aria-label="Step 2 of 5: On the way"');

    now.mockReturnValue(end);
    for (const expired of [render(), render({ ...visit, live: { ...visit.live, status: null, step: "confirmed", arrival: null } })]) {
      expect(expired).toContain('data-state="quiet"');
      expect(expired).toContain("Arrival window passed; no arrival update yet");
      expect(expired).not.toContain('aria-label="Step 2 of 5: On the way"');
      expect(expired).toContain('aria-label="Step 1 of 5: Crew confirmed"');
    }
  } finally { now.mockRestore(); }
});

test("an expired estimate does not announce a milestone without crew confirmation", () => {
  const { t } = createWebTranslator("en");
  const now = spyOn(Date, "now").mockReturnValue(end);
  try {
    const unconfirmed = { ...visit, confirmedCrewNames: [] };
    for (const data of [unconfirmed, { ...unconfirmed, live: { ...visit.live, status: null, step: null, arrival: null } }]) {
      const expired = renderToStaticMarkup(createElement(VisitStatus, { visit: data, t, times }));
      expect(expired).toContain("Arrival window passed; no arrival update yet");
      expect(expired).not.toContain('data-step="current"');
      expect(expired).not.toContain('aria-label="Step ');
    }
  } finally { now.mockRestore(); }
});

test("a crew that set off without a published estimate reads on the way and keeps the booked time", () => {
  const { t } = createWebTranslator("en");
  const now = spyOn(Date, "now").mockReturnValue(at);
  try {
    const departed = { ...visit, live: { status: "on_the_way" as const, step: "on_the_way" as const, since: at, source: null, arrival: null, nextUpdateAt: null }, moments: [] };
    const html = renderToStaticMarkup(createElement(VisitStatus, { visit: departed, t, times }));
    expect(html).toContain('data-state="live"');
    expect(html).toContain('aria-label="Step 2 of 5: On the way"');
    expect(html).toContain("Agreed window");
    expect(html).toContain("09:05");
  } finally { now.mockRestore(); }
});

test("a visit nobody reported on says its booked window has passed and keeps the booked time", () => {
  const { t } = createWebTranslator("en");
  const now = spyOn(Date, "now").mockReturnValue(visit.window.endsAt - 1);
  const booked = { ...visit, moments: [], live: { status: null, step: null, since: null, source: null, arrival: null, nextUpdateAt: null } };
  const confirmed = { ...booked, live: { ...booked.live, status: "confirmed" as const, step: "confirmed" as const } };
  const render = (data: typeof visit) => renderToStaticMarkup(createElement(VisitStatus, { visit: data, t, times }));
  try {
    expect(render(booked)).toContain("Visit booked");
    now.mockReturnValue(visit.window.endsAt);
    for (const html of [render(booked), render(confirmed)]) {
      expect(html).toContain("Arrival window passed; no arrival update yet");
      expect(html).toContain("09:05");
    }
  } finally { now.mockRestore(); }
});
