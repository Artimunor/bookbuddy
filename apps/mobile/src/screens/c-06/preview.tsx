import { customerQuoteVersionSchema } from "@plannearby/api-contract";
import type { ScreenPreview } from "../../preview/screens/types";
import { QuoteView } from "./Screen";

export const quote = customerQuoteVersionSchema.parse({ audience: "customer", id: "quote_v1", quoteId: "quote", no: 1, state: "issued", totalMinor: 24000, currency: "EUR", publisherDisplayName: "Mateo Ruiz", issuedAt: 1795421640000, expiresAt: 1796036400000, job: { jobId: "job", reference: "BB-1042", jobTitle: "Terrace door repair", placeAlias: "Villa Mar", siteZone: "Europe/Madrid", providerDisplayName: "Reformas Ruiz", namedApproverDisplayName: "Claire Martin" }, viewerIsNamedApprover: true, actions: { approve: true, decline: true }, decision: null, replacedBy: null, hasProposedWindows: false, originalLocale: "es", scope: "Ajustar la puerta de la terraza y sustituir los rodillos. No incluye la sustitución del vidrio.", exclusions: "No incluye la sustitución del vidrio.", netMinor: 24000, taxMinor: 0, items: [{ lineNo: 1, originalLabel: "Mano de obra", quantity: 1, evidenceRule: "Photo", netMinor: 16000, taxMinor: 0 }, { lineNo: 2, originalLabel: "Rodillos", quantity: 1, evidenceRule: "Photo", netMinor: 8000, taxMinor: 0 }], readingAid: { status: "ready", ref: "translation", locale: "en", scope: "Adjust the terrace door and replace the rollers. Glass replacement is not included.", exclusions: "Glass replacement is not included.", items: [{ lineNo: 1, label: "Labour" }, { lineNo: 2, label: "Rollers" }], termsText: null }, terms: { id: "terms", version: 1, providerLegalSnapshot: "Reformas Ruiz", originalText: "Terms for the agreed work.", contractLocale: "en", consentText: "I agree to the scope and price.", hash: "terms_hash" }, evidence: [] });
const empty = () => {};
const spanishTerms = { ...quote.terms, contractLocale: "es" as const, originalText: "Condiciones del trabajo acordado.", consentText: "Acepto el alcance y el precio de esta versión." };
const unreviewed = { ...quote, readingAid: { status: "original_only" as const }, terms: spanishTerms };
const machineScope = { status: "ready" as const, language: "en" as const, scope: "Adjust the terrace door and replace the rollers. Glass replacement is not included.", exclusions: "Glass replacement is not included.", items: [{ lineNo: 1, label: "Labour" }, { lineNo: 2, label: "Rollers" }] };
const machineTerms = { status: "ready" as const, language: "en" as const, text: "Terms for the agreed work.", consent: "I agree to the scope and price of this version." };
/** Quote states a customer can meet for translation; the approval screen reuses them. */
export const translationStates = [
  { state: "machine-translation", data: { ...unreviewed, translation: machineScope, termsTranslation: machineTerms } },
  { state: "machine-pending", data: { ...unreviewed, translation: { status: "pending" as const }, termsTranslation: { status: "pending" as const } } },
  { state: "machine-unavailable", data: { ...unreviewed, translation: { status: "unavailable" as const }, termsTranslation: { status: "unavailable" as const } } },
  { state: "machine-partial", data: { ...unreviewed, translation: { ...machineScope, exclusions: null, items: [{ lineNo: 1, label: "Labour" }] }, termsTranslation: { ...machineTerms, text: null } } },
  { state: "reviewed-over-machine", data: { ...quote, translation: machineScope, termsTranslation: machineTerms } },
  { state: "no-translation", data: unreviewed },
];
const variants = [
  { state: "current", data: quote },
  { state: "checking", data: quote },
  { state: "superseded", data: { ...quote, state: "superseded" as const, actions: { approve: false, decline: false }, replacedBy: { id: quote.id, no: 2, issuedAt: quote.issuedAt } } },
  { state: "expired", data: { ...quote, state: "expired" as const, actions: { approve: false, decline: false } } },
  { state: "declined", data: { ...quote, state: "declined" as const, actions: { approve: false, decline: false } } },
  { state: "read-only", data: { ...quote, viewerIsNamedApprover: false, actions: { approve: false, decline: false } } },
  ...translationStates,
];
export const previews: ScreenPreview[] = variants.map(({ state, data }) => ({ id: "C-06", state, render: () => <QuoteView data={data} status="ready" checking={state === "checking"} onBack={empty} onRetry={empty} onOpen={empty} onReview={empty} onHistory={empty} /> }));
