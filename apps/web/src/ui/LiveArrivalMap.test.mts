import { expect, test } from "bun:test";
import { createWebTranslator } from "@plannearby/i18n/web";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { liveMapCopy } from "../portal/live/copy";
import { LiveArrivalMap } from "./LiveArrivalMap";

test("a reader who stopped sharing is not told they share, though the last read still holds their fresh point", () => {
  const now = Date.parse("2026-11-25T08:10:00Z");
  const map = { destination: { latitude: 38.79, longitude: 0.17, label: "Villa" }, viewerSharing: true, travelers: [{
    id: "viewer", role: "customer" as const, label: "Claire Martin", initials: "CM", latitude: 38.8, longitude: 0.15, heading: null, accuracyMeters: 10,
    updatedAt: now - 1000, expiresAt: now + 3_600_000, isViewer: true,
  }] };
  const render = (sharing: boolean) => renderToStaticMarkup(createElement(LiveArrivalMap, {
    map, now, sharing, onToggleShare: () => {}, copy: liveMapCopy(createWebTranslator("en").t, "en", "Europe/Madrid"),
  }));
  expect(render(true)).toContain("Sharing live");
  const stopped = render(false);
  expect(stopped).toContain("Share my location");
  expect(stopped).not.toContain("Sharing live");
});
