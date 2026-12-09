import { opaqueLinkPathSchema, type EmailAttempt, type RouteRequest, type emailStartRoute } from "@plannearby/api-contract";

export type Device = Omit<RouteRequest<typeof emailStartRoute.input>["body"], "attemptId">;
type Challenge = { device: Device; attempt: EmailAttempt; offset: number };

export const authDraft: { challenge: Challenge | null; email: string; displayName: string } = {
  challenge: null,
  email: "",
  displayName: "",
};

export function sanitizeNextTarget(value: string | null): string {
  if (!value) return "/portal/now";
  if (opaqueLinkPathSchema.safeParse(value).success) return value;
  if (/^\/portal\/(?!sign-in(?:[/?#]|$)|register(?:[/?#]|$)|verify(?:[/?#]|$)|setup(?:[/?#]|$))[^\\]*$/.test(value)) {
    return value;
  }
  return "/portal/now";
}

export function initialSetupClocks(viewerZone: string) {
  return { twoClock: viewerZone !== "Europe/Madrid", shareDisplayZone: false };
}
