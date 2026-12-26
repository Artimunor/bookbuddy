import type { EmailPurpose } from "@plannearby/api-contract";
import { resolveLocale } from "@plannearby/i18n/locales";
import { createPushTranslator } from "@plannearby/i18n/push";
import type { EffectHandler } from "../../effects/index";
import { isSyntheticMailbox } from "../../providers/mail";
import { openDelivery } from "./crypto";

export const otpEmailEffectKind = "otp_email";

// Without `portuguese` a Worker from before deletion codes refuses the message instead of mailing it as a sign-in code.
type OtpMessage = { email: string; code: string; synthetic: boolean } & (
  | { portuguese: boolean; deletesHistory?: never }
  | { deletesHistory: string }
);

export function otpMessage(email: string, code: string, synthetic: boolean, language: string | undefined, purpose: EmailPurpose | undefined): string {
  const preferred = language?.split(",", 1)[0]?.trim() ?? "";
  const wording = purpose === "delete_history" ? { deletesHistory: resolveLocale([preferred]) } : { portuguese: /^pt(?:-|$)/i.test(preferred) };
  return JSON.stringify({ email, code, synthetic, ...wording } satisfies OtpMessage);
}

function isOtpMessage(value: unknown): value is OtpMessage {
  if (!value || typeof value !== "object") return false;
  const { email, code, synthetic, portuguese, deletesHistory } = value as Record<string, unknown>;
  return typeof email === "string" && typeof code === "string" && /^\d{6}$/.test(code) && typeof synthetic === "boolean"
    && (deletesHistory === undefined ? typeof portuguese === "boolean" : typeof deletesHistory === "string");
}

function mailText(value: OtpMessage) {
  if (value.deletesHistory !== undefined) {
    const { t } = createPushTranslator(value.deletesHistory);
    return { subject: t("push.deleteHistory.subject"), text: t("push.deleteHistory.body", { code: value.code }) };
  }
  return {
    subject: value.portuguese ? "Código Plan Nearby" : "Plan Nearby code",
    text: value.portuguese ? `O seu código é ${value.code}. É válido durante 10 minutos após o pedido.`
      : `Your code is ${value.code}. It is valid for 10 minutes after you requested it.`,
  };
}

// The prefix (43-character keyed attempt ID + '.' + 43-character command proof)
// survives settlement for idempotency; only the short-lived ciphertext is scrubbed.
export const otpEmailEffect: EffectHandler = {
  kind: otpEmailEffectKind,
  eligible: `EXISTS (SELECT 1 FROM otp_attempts a WHERE a.id = substr(e.resource_ref, 1, 43)
    AND a.state = 'pending' AND e.dedupe_key = 'otp_email:' || a.id || ':' || a.generation)`,
  scrub: "substr(resource_ref, 1, 87)",
  async prepareMail(key, { id, resource_ref }) {
    const value = await openDelivery(key, id, resource_ref.slice(88));
    if (!isOtpMessage(value)) return null;
    return {
      to: value.email,
      carriesCode: true,
      ...mailText(value),
      ...(value.synthetic && isSyntheticMailbox(value.email) ? { syntheticOtp: value.code } : {}),
    };
  },
};
