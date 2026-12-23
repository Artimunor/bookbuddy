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

export const deviceId = (() => {
  const fresh = crypto.randomUUID();
  try {
    const stored = localStorage.getItem("plannearby.otp-device-id.v1");
    if (stored && /^[a-z0-9-]{36}$/i.test(stored)) return stored;
    localStorage.setItem("plannearby.otp-device-id.v1", fresh);
  } catch { /* Storage may be unavailable; the ID is not a credential. */ }
  return fresh;
})();

export function attemptToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
