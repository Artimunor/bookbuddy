import { jobDetailSchema } from "@plannearby/api-contract";
import type { ScreenPreview } from "../../preview/screens/types";
import { OpenRequestView, type Outcome } from "./Screen";

const at = 1795417500000;
const detail = jobDetailSchema.parse({ audience: "foreman", job: {
  view: "open", source: "open", jobId: "job1", reference: "BB-1042", title: "Terrace door repair", siteZone: "Europe/Madrid",
  journey: { step: "requested", cancelled: false, complete: false }, submittedAt: at, approximatePin: { latitude: 38.79, longitude: 0.17 },
  request: { submitted: { at, by: null }, originalText: "The terrace door sticks when I close it and no longer slides smoothly. It has got worse over the last month.",
    originalLanguage: "en", translation: { status: "ready", language: "es", text: "La puerta de la terraza se atasca al cerrarla y ya no se desliza bien. Ha empeorado durante el último mes." },
    attachmentIds: ["photo1"], photos: [{ attachmentId: "photo1", availability: "available" }], originalVoice: null },
} });
if (detail.audience !== "foreman" || detail.job.view !== "open") throw new Error("Invalid preview");
const job = detail.job;
const noop = () => {};
type State = "open" | "taken" | "offline" | "translation-pending" | "translation-unavailable" | "no-translation";
const outcomes: Record<State, Outcome> = { open: null, taken: "taken", offline: null, "translation-pending": null, "translation-unavailable": null, "no-translation": null };
const translations = { "translation-pending": { status: "pending" }, "translation-unavailable": { status: "unavailable" }, "no-translation": null } as const;
export const previews: ScreenPreview[] = (["open", "taken", "offline", "translation-pending", "translation-unavailable", "no-translation"] as const).map(state => ({
  id: "F-18", state,
  render: () => <OpenRequestView job={state in translations ? { ...job, request: { ...job.request, translation: translations[state as keyof typeof translations] } } : job} status="ready" offline={state === "offline"} outcome={outcomes[state]} busy={false} checking={false} failed={false}
    onBack={noop} onRetry={noop} onAccept={noop} onNavigate={noop} />,
}));
