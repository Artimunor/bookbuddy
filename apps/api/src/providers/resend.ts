import type { MailDelivery } from "./mail";

export type MailFetch = (url: string, request: RequestInit) => Promise<Response>;

const endpoint = "https://api.resend.com/emails";
const userAgent = "plannearby-api";
const timeoutMs = 10_000;

export function createResendDelivery(apiKey: string, from: string, transport: MailFetch = fetch): MailDelivery {
  return {
    refusesDuplicates: true,
    async send({ to, replyTo, subject, text }, effectId) {
      let response: Response;
      try {
        response = await transport(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "User-Agent": userAgent,
            "Idempotency-Key": effectId,
          },
          body: JSON.stringify({ from, to: [to], reply_to: replyTo, subject, text }),
          // Workers on compatibility_date 2026-11-24 reject redirect: "error"; manual prevents forwarding the key to another host.
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return { state: "unknown", tryAgain: true };
      }

      if (response.status >= 200 && response.status < 300) {
        try {
          const body = await response.json() as { id?: unknown };
          if (typeof body?.id === "string" && body.id) return { state: "delivered", providerRef: body.id };
        } catch {
          // Acceptance is established by 2xx; an unreadable body must not trigger ambiguity.
        }
        return { state: "delivered" };
      }

      if (response.status === 409) {
        try {
          const body = await response.json() as { name?: unknown };
          // The content changed since an earlier try. That one may have been accepted, and this key gives no other answer.
          if (body?.name === "invalid_idempotent_request") return { state: "unknown" };
        } catch {
          // Another try under the same key can still find out.
        }
        return { state: "unknown", tryAgain: true };
      }

      if (response.status === 429) {
        try {
          const body = await response.json() as { name?: unknown };
          if (body?.name === "daily_quota_exceeded" || body?.name === "monthly_quota_exceeded") return { state: "failed", tryAgain: true };
        } catch {
          // Unreadable 429 defaults to rate-limit retry.
        }
        return { state: "retryable" };
      }

      void response.body?.cancel().catch(() => {});

      // The key or the sending domain, not the message.
      if (response.status === 401 || response.status === 403) return { state: "failed", tryAgain: true };
      if (response.status >= 400 && response.status < 500) return { state: "failed" };
      return { state: "unknown", tryAgain: true };
    },
  };
}
