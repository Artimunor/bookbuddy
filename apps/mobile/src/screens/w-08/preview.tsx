import { crewAvailabilitySchema } from "@plannearby/api-contract";
import { useState } from "react";
import type { ScreenPreview } from "../../preview/screens/types";
import { AvailabilityView } from "./Screen";
const start = Date.parse("2026-11-24T09:30:00Z"), end = Date.parse("2026-11-24T11:30:00Z");
const data = crewAvailabilitySchema.parse({ membershipId: "member_diego", businessId: "business_ruiz", siteZone: "Europe/Madrid", days: Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-${23 + i}`, revision: 1, preference: { kind: "available", hours: [{ startsAt: Date.parse(`2026-11-${23 + i}T07:00:00Z`), endsAt: Date.parse(`2026-11-${23 + i}T17:00:00Z`) }], openToCover: true, savedAt: 1795420800000, source: "worker" }, confirmedShifts: i === 1 ? [{ shiftId: "shift_later", assignmentId: "assignment_later", startsAt: start, endsAt: end, siteZone: "Europe/Madrid", conflictsWithPreference: false }] : [] })) });
const noop = () => {};
function Editing() {
  const [edit, setEdit] = useState<Parameters<typeof AvailabilityView>[0]["edit"]>({ date: "2026-11-24", kind: "available", start: Date.parse("2026-11-24T07:00:00Z"), end: Date.parse("2026-11-24T23:00:00Z"), cover: true });
  return <AvailabilityView over={false} data={data} day={data.days[1]!} status="ready" lastConfirmedAt={null} edit={edit} invalid={false} busy={false} checking={false} failed={false} onBack={noop} onRetry={noop} onDay={noop} onWeek={noop}
    onBegin={(day, kind) => setEdit({ date: day.date, kind, start: null, end: null, cover: true })} onEdit={setEdit} onSave={noop} onShift={noop} />;
}
export const previews: ScreenPreview[] = [{ id: "W-08", state: "editing", render: () => <Editing /> }, ...["available", "unavailable", "conflict"].map(state => { const day = state === "unavailable" ? { ...data.days[0]!, preference: { kind: "unavailable" as const, savedAt: 1795420800000, source: "worker" as const } } : data.days[1]!; return { id: "W-08", state, render: () => <AvailabilityView over={false} data={data} day={day} status="ready" lastConfirmedAt={null} edit={state === "conflict" ? { date: "2026-11-24", kind: "unavailable", start: null, end: null, cover: false } : null} invalid={false} busy={false} checking={false} failed={false} onBack={noop} onRetry={noop} onDay={noop} onWeek={noop} onBegin={noop} onEdit={noop} onSave={noop} onShift={noop} /> }; })];
