import type { PlaceSummary } from "@plannearby/api-contract";
import type { Translator } from "@plannearby/i18n";

export function placeLocationLabel(t: Translator<"mobile">["t"], state: PlaceSummary["state"]): string {
  return state === "pending_location" ? t("mobile.places.locationNeeded") : "";
}
