import { savedAttendanceLocationSchema } from "@plannearby/api-contract";
import type { ScreenPreview } from "../../preview/screens/types";
import { SavedLocationsView } from "./Screen";

const at = Date.parse("2026-11-24T08:14:00Z");
const own = savedAttendanceLocationSchema.parse({
  id: "event_1", kind: "arrival", actualAt: at, jobReference: "BB-1042", siteZone: "Europe/Madrid", point: { latitude: 36.51012, longitude: -4.88243 },
  distanceMeters: 37, sharedDistanceMeters: 40, accuracyMeters: 11.6, fixedAt: at + 2000, sharedAt: null,
});
const shared = { ...own, id: "event_2" as typeof own.id, kind: "departure" as const, actualAt: at + 7_200_000, fixedAt: at + 7_202_000, sharedAt: at + 7_800_000 };
const erased = { ...shared, id: "event_3" as typeof own.id, point: null, distanceMeters: 1_240, sharedDistanceMeters: 1_200 };
const noop = () => {};
export const previews: ScreenPreview[] = ["list", "empty", "offline", "share", "delete", "delete-shared", "failed"].map((state) => ({ id: "S-19", state, render: () =>
  <SavedLocationsView locations={state === "offline" ? null : state === "empty" ? [] : [erased, shared, own]} status={state === "offline" ? "offline" : "ready"}
    question={state === "share" || state === "failed" ? { action: "share", location: own } : state === "delete" ? { action: "delete", location: own } : state === "delete-shared" ? { action: "delete", location: shared } : null}
    busy={false} failed={state === "failed"} onAsk={noop} onConfirm={noop} onCancel={noop} onRetry={noop} onBack={noop} /> }));
