import { customerChangeVersionSchema, type QuoteTranslation } from "@plannearby/api-contract";
import type { ScreenPreview } from "../../preview/screens/types";
import { quote } from "../c-06/preview";
import { ChangeView } from "./Screen";
const approval = { id: "decision", decision: "approve", termsHash: "terms_hash", actorDisplayName: "Claire Martin", at: 1795422000000 };
const change = customerChangeVersionSchema.parse({ audience: "customer", id: "change_v1", proposalId: "change", baseQuoteVersionId: "quote_v1", no: 1, state: "issued", deltaMinor: 4000, totalMinor: 28000, currency: "EUR", publisherDisplayName: "Mateo Ruiz", issuedAt: quote.issuedAt, expiresAt: quote.expiresAt, job: quote.job, viewerIsNamedApprover: true, actions: { approve: true, decline: true }, decision: null, replacedBy: null, approvedBase: { ...quote, state: "approved", approval }, originalLocale: "es", originalText: "Sustituir también la guía.", timing: "No change to the visit.", affectedItems: "La guía está en espera.", items: [{ lineNo: 1, originalLabel: "Guía", quantity: 1, evidenceRule: "Photo", netMinor: 4000, taxMinor: 0 }], readingAid: { status: "ready", ref: "change_translation", locale: "en", text: "Also replace the track.", timing: "No change to the visit.", affectedItems: "The track replacement is on hold.", items: [{ lineNo: 1, label: "Track" }], termsText: null }, terms: quote.terms, evidence: [] });
const empty = () => {};
const unreviewed = { ...change, readingAid: { status: "original_only" as const }, approvedBase: { ...change.approvedBase, readingAid: { status: "original_only" as const } } };
const machineBase = { status: "ready" as const, language: "en" as const, scope: "Adjust the terrace door and replace the rollers. Glass replacement is not included.", exclusions: "Glass replacement is not included.", items: [] };
const machineChange = { status: "ready" as const, language: "en" as const, text: "Also replace the track.", timing: "No change to the visit.", affectedItems: "The track replacement is on hold.", items: [{ lineNo: 1, label: "Track" }] };
const withBase = (translation: QuoteTranslation) => ({ ...unreviewed.approvedBase, translation });
const translationStates = [
  { state: "machine-translation", data: { ...unreviewed, approvedBase: withBase(machineBase), translation: machineChange } },
  { state: "machine-pending", data: { ...unreviewed, approvedBase: withBase({ status: "pending" }), translation: { status: "pending" as const } } },
  { state: "machine-unavailable", data: { ...unreviewed, approvedBase: withBase({ status: "unavailable" }), translation: { status: "unavailable" as const } } },
  { state: "machine-partial", data: { ...unreviewed, approvedBase: withBase({ ...machineBase, scope: null }), translation: { ...machineChange, timing: null } } },
  { state: "reviewed-over-machine", data: { ...change, translation: machineChange } },
  { state: "no-translation", data: unreviewed },
];
const states = [
  { state: "open", data: change },
  { state: "checking", data: change },
  { state: "approved", data: { ...change, state: "approved" as const, actions: { approve: false, decline: false } } },
  { state: "rejected", data: { ...change, state: "rejected" as const, actions: { approve: false, decline: false } } },
  { state: "superseded", data: { ...change, state: "superseded" as const, actions: { approve: false, decline: false }, replacedBy: { id: change.id, no: 2, issuedAt: change.issuedAt } } },
  ...translationStates,
];
export const previews: ScreenPreview[] = states.map(({ state, data }) => ({ id: "C-15", state, render: () => <ChangeView data={data} status="ready" twoClock busy={state === "checking"} checking={state === "checking"} failed={false} onBack={empty} onRetry={empty} onApprove={empty} onReject={empty} onOpen={empty} onJob={empty} /> }));
