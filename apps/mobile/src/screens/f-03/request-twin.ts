import type { TwinContent } from "../../ui/controls/cards";

export type RequestTwinSource = {
  originalText: string | null;
  originalLanguage: string | null;
  translation?: { status: "pending" | "unavailable" } | { status: "ready"; language: string; text: string } | null;
};

export type RequestTwinCopy = {
  original: (language: string) => string;
  translation: (language: string) => string;
  pending: string;
  unavailable: string;
  showOriginal: string;
  hideOriginal: string;
  unknownLanguage: string;
};

// A request with no text (a voice message) has nothing to show here, so it returns null and the caller says so.
// The original stays reachable in every state: as the main text, or behind the disclosure under a translation.
export function requestTwin(
  request: RequestTwinSource,
  languageName: (tag: string) => string | undefined,
  copy: RequestTwinCopy,
  initiallyOpen = false,
): TwinContent | null {
  if (!request.originalText) return null;
  const original = {
    text: request.originalText,
    label: copy.original((request.originalLanguage && languageName(request.originalLanguage)) || copy.unknownLanguage),
  };
  const { translation } = request;
  if (!translation) return { state: "original", original };
  if (translation.status === "ready") {
    return {
      state: "translated",
      original,
      translation: { text: translation.text, label: copy.translation(languageName(translation.language) ?? copy.unknownLanguage) },
      disclosure: { showLabel: copy.showOriginal, hideLabel: copy.hideOriginal, initiallyOpen },
    };
  }
  return { state: translation.status, original, status: translation.status === "pending" ? copy.pending : copy.unavailable };
}

// Opening twice must not read twice: once requested, the read stays enabled and closing only hides it.
export type RequestDisclosure = { open: boolean; requested: boolean };
export const closedRequest: RequestDisclosure = { open: false, requested: false };
export function toggleRequest({ open }: RequestDisclosure): RequestDisclosure {
  return { open: !open, requested: true };
}
