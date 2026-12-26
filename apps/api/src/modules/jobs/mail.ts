import type { submitSupportRoute, RouteResponse } from "@plannearby/api-contract";
import { mailSenderPattern } from "../../providers/mail";
import type { MailMessage } from "../../providers/mail";
import { openDelivery } from "../auth/crypto";

export const supportMailKind = "support_intake";

export type SupportCase = {
  id: string; kind: RouteResponse<(typeof submitSupportRoute)["input"]>["body"]["payload"]["kind"]; message: string; receivedAt: number;
  reportedReference: string | null; sealedReplyEmail: string | null; accountEmail: string | null;
};
const topics: Record<SupportCase["kind"], string> = {
  sign_in: "Sign-in", access: "Access", eligibility: "Eligibility", property: "Property", other: "Other",
};

export const supportCase = `SELECT json_object('id', c.id, 'kind', c.kind, 'message', c.message, 'receivedAt', c.received_at,
  'reportedReference', c.reported_reference, 'sealedReplyEmail', c.reply_email_ciphertext, 'accountEmail', a.email_normalized)
  FROM support_cases c LEFT JOIN accounts a ON a.id = c.reporter_id WHERE c.id = resource_ref`;

export async function prepareSupportMail(key: CryptoKey, support: SupportCase, recipient: string | undefined): Promise<MailMessage | null> {
  const to = recipient?.trim();
  if (!to || !mailSenderPattern.test(to)) return null;
  const replyTo = support.sealedReplyEmail === null ? undefined : await openDelivery(key, support.id, support.sealedReplyEmail) as string;
  const topic = topics[support.kind];
  const lines = [
    `Topic: ${topic}`,
    `Received: ${new Date(support.receivedAt).toISOString().slice(0, 16).replace("T", " ")} UTC`,
    `Reference: ${support.id}`,
    support.accountEmail === null ? "Account: not signed in" : `Account: ${support.accountEmail}`,
    replyTo ? `Reply address: ${replyTo}` : "Reply address: none given. An answer to this email does not reach the sender.",
    ...(support.reportedReference === null ? [] : [`Reference the sender came with: ${support.reportedReference}`]),
  ];
  // Plain text only, so nothing in the message can act as markup. It comes last, so nothing in it can pass for our own lines.
  return {
    to, replyTo, subject: `Plan Nearby support ${support.id}: ${topic}`,
    text: `${lines.join("\n")}\n\nMessage:\n\n${support.message}`,
  };
}
