import { PreviewLocaleProvider } from "../../i18n";
import type { ScreenPreview } from "../../preview/screens/types";
import { BeaconThemeProvider } from "../../ui/theme";
import { arrival, fixture } from "../w-04/preview";
import { AttendanceSheet } from "./Screen";
const noop = () => {};
const at = Date.parse("2026-11-24T08:14:00Z");
export const previews: ScreenPreview[] = ["ready", "large-text", "saved-on-device", "recorded", "needs-review", "attendance-only", "check-out", "check-out-in-review"].map(state => ({ id: "W-06", state, render: () => {
  const progress = state === "saved-on-device" ? { ...arrival, status: "saved_on_device" as const, receivedAt: null } : state === "recorded" ? arrival : state === "needs-review" ? { ...arrival, status: "needs_review" as const, receivedAt: null } : null;
  return <BeaconThemeProvider field><PreviewLocaleProvider><AttendanceSheet data={fixture} event={state.startsWith("check-out") ? "departure" : "arrival"} progress={progress} offline={state === "saved-on-device"} lastConfirmedAt={at - 120000} eligible={!progress} bothInReview={state === "check-out-in-review"} busy={false} failed={false} now={at} onRecord={noop} onClose={noop} /></PreviewLocaleProvider></BeaconThemeProvider>;
} }));
