import { workerFieldShiftSchema } from "@plannearby/api-contract";
import type { ScreenPreview } from "../../preview/screens/types";
import { briefing } from "../w-09/preview";
import { previews as shiftPreviews } from "../w-04/preview";
import { DepartSheet } from "./Screen";
const now = Date.UTC(2026, 10, 24, 8, 1); const noop = () => {}; const props = { offline: false, arrived: false, departure: null, share: false, shareRefused: false, notificationsOff: false, sharing: false, onShareChange: noop, onSend: noop, onRetry: noop, onClose: noop, now };
const estimate = { id: "estimate1", band: { startsAt: now + 9 * 60000, endsAt: now + 19 * 60000 }, at: now, audience: "crew_only" as const, foremanName: "Mateo Ruiz" };
const ShiftBackdrop = shiftPreviews.find(({ state }) => state === "confirmed")!.render;
export const previews: ScreenPreview[] = [
  { id: "W-10", state: "ready", render: () => <><ShiftBackdrop /><DepartSheet {...props} data={briefing.shift} share /></> },
  { id: "W-10", state: "share-refused", render: () => <><ShiftBackdrop /><DepartSheet {...props} data={briefing.shift} shareRefused /></> },
  { id: "W-10", state: "notifications-off", render: () => <><ShiftBackdrop /><DepartSheet {...props} data={briefing.shift} share notificationsOff /></> },
  { id: "W-10", state: "days-ahead", render: () => <><ShiftBackdrop /><DepartSheet {...props} data={briefing.shift} share now={now - 2 * 24 * 60 * 60000} /></> },
  { id: "W-10", state: "crew-lead", render: () => <><ShiftBackdrop /><DepartSheet {...props} data={{ ...briefing.shift, isLead: true }} viewerZone="Europe/London" share /></> },
  { id: "W-10", state: "late-update", render: () => <><ShiftBackdrop /><DepartSheet {...props} data={workerFieldShiftSchema.parse({ ...briefing.shift, estimate })} now={now + 21 * 60000} /></> },
  { id: "W-10", state: "sent", render: () => <><ShiftBackdrop /><DepartSheet {...props} data={briefing.shift} departure={{ assignmentId: briefing.shift.id, state: "recorded", at: now }} /></> },
  { id: "W-10", state: "sent-share-refused", render: () => <><ShiftBackdrop /><DepartSheet {...props} data={briefing.shift} departure={{ assignmentId: briefing.shift.id, state: "recorded", at: now }} shareRefused /></> },
  { id: "W-10", state: "unanswered", render: () => <><ShiftBackdrop /><DepartSheet {...props} data={briefing.shift} share departure={{ assignmentId: briefing.shift.id, state: "unanswered" }} /></> },
  { id: "W-10", state: "offline", render: () => <><ShiftBackdrop /><DepartSheet {...props} data={briefing.shift} offline /></> },
];
