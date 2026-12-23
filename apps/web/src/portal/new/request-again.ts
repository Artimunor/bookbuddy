import { idSchema, localeTagSchema } from "@plannearby/api-contract";

export type RequestAgain = { text: string; placeId: string | null; language: string | null };

// Sent by the job hub; a page reload can replay history state, so anything malformed is ignored.
export function requestAgainFrom(state: unknown): RequestAgain | null {
  const value = state && typeof state === "object" && "requestAgain" in state ? state.requestAgain : null;
  if (!value || typeof value !== "object" || !("text" in value) || typeof value.text !== "string" || !value.text.trim() || value.text.length > 16000) return null;
  const place = "placeId" in value ? idSchema.safeParse(value.placeId) : null;
  const language = "language" in value ? localeTagSchema.safeParse(value.language) : null;
  return { text: value.text, placeId: place?.success ? place.data : null, language: language?.success ? language.data : null };
}
