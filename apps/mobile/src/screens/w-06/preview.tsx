import { PreviewLocaleProvider } from "../../i18n";
import type { ScreenPreview } from "../../preview/screens/types";
import { BeaconThemeProvider } from "../../ui/theme";
import { arrival, fixture } from "../w-04/preview";
import { AttendanceSheet } from "./Screen";
const noop = () => {};
const at = Date.parse("2026-11-24T08:14:00Z");
export const previews: ScreenPreview[] = ["ready", "large-text", "saved-on-device", "recorded", "needs-review", "attendance-only", "check-out", "check-out-in-review", "save-location", "location-refused", "location-adding", "location-missed"].map(state => ({ id: "W-06", state, render: () => {
  const progress = state === "saved-on-device" || state === "location-adding" ? { ...arrival, status: "saved_on_device" as const, receivedAt: null } : state === "recorded" || state === "location-missed" ? arrival : state === "needs-review" ? { ...arrival, status: "needs_review" as const, receivedAt: null } : null;
  return <BeaconThemeProvider field><PreviewLocaleProvider><AttendanceSheet data={fixture} event={state.startsWith("check-out") ? "departure" : "arrival"} progress={progress} offline={state === "saved-on-device"} lastConfirmedAt={at - 120000} eligible={!progress} bothInReview={state === "check-out-in-review"} busy={state === "location-adding"} failed={false}
    pointChoice={{ on: state === "save-location", asking: false, refused: state === "location-refused", change: noop }} point={state === "location-adding" ? "adding" : state === "location-missed" ? "missed" : null} now={at} onRecord={noop} onClose={noop} /></PreviewLocaleProvider></BeaconThemeProvider>;
} }));
