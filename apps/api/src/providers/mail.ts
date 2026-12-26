import { createResendDelivery } from "./resend";
import type { MailFetch } from "./resend";
import { localMailDelivery } from "../config";
import type { AuthBindings } from "../config";

export interface MailMessage {
  readonly to: string;
  readonly replyTo?: string;
  readonly subject: string;
  readonly text: string;
  readonly carriesCode?: true;
  // Only the isolated local fixture supplies a code here, never generated OTPs.
  readonly syntheticOtp?: string;
}
export type MailResult = { state: "delivered"; providerRef?: string } | { state: "retryable" | "unknown" }
  // canPass: the refusal is about our account, not about this message, so the same message may be accepted later.
  | { state: "failed"; canPass?: true };
export interface MailDelivery {
  // Without this a send whose outcome is unknown must not be repeated: it may have arrived.
  readonly refusesDuplicates?: boolean;
  // effectId names the outbox intent on every attempt; a transport may give it to its provider to refuse duplicates.
  send(message: MailMessage, effectId: string): Promise<MailResult>;
}

export const mailSenderPattern = /^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/;
// Deployment vars never select the in-process fixture. A stray fixture flag disables every real transport.
export const mailFixtureVars = ["OTP_MAIL_DEV", "OTP_DEV_LOG_CODE", "OTP_DEV_TEST_CODE"] as const;

type ResolvedTransport =
  | { kind: "resend"; from: string; apiKey: string }
  | { kind: "cloudflare"; from: string; binding: SendEmail };

const senderName = "Plan Nearby";

function resolveTransport(env: AuthBindings): ResolvedTransport | null {
  if (mailFixtureVars.some((key) => env[key] !== undefined)) return null;
  const from = env.MAIL_FROM?.trim();
  if (!from || !mailSenderPattern.test(from)) return null;
  switch (env.MAIL_TRANSPORT) {
    case "resend": {
      const apiKey = env.RESEND_API_KEY?.trim();
      return apiKey ? { kind: "resend", from, apiKey } : null;
    }
    case "cloudflare":
      return typeof env.SEND_EMAIL?.send === "function" ? { kind: "cloudflare", from, binding: env.SEND_EMAIL } : null;
    default:
      return null;
  }
}

export function canSendMail(env: AuthBindings): boolean {
  return !!env[localMailDelivery] || resolveTransport(env) !== null;
}

export function isSyntheticMailbox(email: string): boolean {
  return /@(?:[a-z0-9-]+\.)*(?:test|invalid)$/.test(email);
}

export function createMailDelivery(env: AuthBindings, fetcher?: MailFetch): MailDelivery | null {
  const fixture = env[localMailDelivery];
  if (fixture) return fixture;
  const transport = resolveTransport(env);
  if (!transport) return null;
  if (transport.kind === "resend") return createResendDelivery(transport.apiKey, `${senderName} <${transport.from}>`, fetcher);
  const from = { name: senderName, email: transport.from };
  const { binding } = transport;
  return { async send({ to, replyTo, subject, text }) {
    try {
      const result = await binding.send({ from, to, subject, text, ...(replyTo && { replyTo }) });
      return typeof result?.messageId === "string" && result.messageId
        ? { state: "delivered", providerRef: result.messageId }
        : { state: "delivered" };
    } catch (error) {
      // Only definite provider refusals are safe to classify. Never log the error or message.
      switch (error instanceof Error && "code" in error ? error.code : undefined) {
        case "E_RATE_LIMIT_EXCEEDED":
        case "E_DAILY_LIMIT_EXCEEDED":
          return { state: "retryable" };
        case "E_SENDER_DOMAIN_NOT_AVAILABLE":
        case "E_SENDER_NOT_VERIFIED":
          return { state: "failed", canPass: true };
        case "E_RECIPIENT_SUPPRESSED":
        case "E_HEADER_NOT_ALLOWED":
        case "E_HEADER_USE_API_FIELD":
        case "E_TOO_MANY_RECIPIENTS":
          return { state: "failed" };
        default:
          return { state: "unknown" };
      }
    }
  } };
}
