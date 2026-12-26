import { createFieldClient, createScheduleClient } from "@plannearby/api-client";
import type { JobWindows } from "@plannearby/api-contract";
import { useEffect, useMemo, useState } from "react";
import { usePortal } from "../now/common";

export function useScheduleClients() {
  const { api } = usePortal();
  return useMemo(() => ({ schedule: createScheduleClient(api), field: createFieldClient(api) }), [api]);
}
export function currentVisit(data: JobWindows | null, visitId?: string | null) {
  return visitId ? data?.visits.find(v => v.id === visitId) ?? null : data?.visits.find(v => v.offeredWindows.length) ?? data?.visits.find(v => v.bookedWindow && v.state === "booked") ?? data?.visits[0] ?? null;
}
export function useWindows(id: string) {
  const { schedule } = useScheduleClients(); const { bootstrap, activeContext } = usePortal(); const [data, setData] = useState<JobWindows | null>(null); const [failed, setFailed] = useState(false); const [serverAhead, setServerAhead] = useState(0);
  async function refresh(signal?: AbortSignal) { const r = await schedule.getJobWindows(id, signal ? { signal } : undefined); if (signal?.aborted) return; if (r.ok) { setData(r.data); setServerAhead(r.meta.serverTime - Date.now()); setFailed(false); } else { setData(null); setFailed(true); } }
  useEffect(() => { const controller = new AbortController(); setData(null); setFailed(false); void refresh(controller.signal); return () => controller.abort(); }, [schedule, id, bootstrap?.sessionId, activeContext?.contextId]);
  return { schedule, data, setData, serverAhead, failed, refresh };
}
