import type { MailDelivery } from "../src/providers/mail";

// Other mail can hold anything a person wrote, so nothing of it is printed.
export function createFixtureMail(logCodes: boolean): MailDelivery {
  return {
    async send({ to, text, carriesCode, syntheticOtp }) {
      const code = logCodes && carriesCode ? syntheticOtp ?? /\b\d{6}\b/.exec(text)?.[0] : undefined;
      console.info(code ? `[local-mail] OTP for ${to}: ${code}` : "plannearby.mail.dev_delivery");
      return { state: "delivered" };
    },
  };
}
