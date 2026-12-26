import type { submitSupportRoute, RouteResponse } from "@plannearby/api-contract";
import type { EffectHandler } from "../../effects/index";
import { mailSenderPattern } from "../../providers/mail";
import { openDelivery } from "../auth/crypto";

export const supportMailKind = "support_intake";

type SupportCase = {
  id: string; kind: RouteResponse<(typeof submitSupportRoute)["input"]>["body"]["payload"]["kind"]; message: string; receivedAt: number;
  reportedReference: string | null; sealedReplyEmail: string | null; accountEmail: string | null; accountName: string | null;
};
const topics: Record<SupportCase["kind"], string> = {
  sign_in: "Sign-in", access: "Access", eligibility: "Eligibility", property: "Property", other: "Other",
};

const minute = 60_000, hour = 60 * minute;

export const supportMailEffect: EffectHandler = {
  kind: supportMailKind,
  // Resend forgets an idempotency key after 24 hours. Gaps well below that let a later try find out that an
  // unanswered one was accepted. If all of them stay unanswered for longer, a second copy is possible, and
  // preferred to losing the message: both carry the same reference.
  retryGaps: [minute, 5 * minute, 15 * minute, hour, 3 * hour, 6 * hour],
  eligible: "1",
  claimResource: `SELECT json_object('id', c.id, 'kind', c.kind, 'message', c.message, 'receivedAt', c.received_at,
    'reportedReference', c.reported_reference, 'sealedReplyEmail', c.reply_email_ciphertext,
    'accountEmail', a.email_normalized, 'accountName', a.display_name)
    FROM support_cases c LEFT JOIN accounts a ON a.id = c.reporter_id WHERE c.id = e.resource_ref`,
  scrub: "resource_ref",
  async prepareMail(key, { resource_ref }, { SUPPORT_EMAIL }) {
    const to = SUPPORT_EMAIL?.trim();
    if (!to || !mailSenderPattern.test(to)) return null;
    const support = JSON.parse(resource_ref) as SupportCase;
    const replyTo = support.sealedReplyEmail === null ? undefined : await openDelivery(key, support.id, support.sealedReplyEmail) as string;
    const topic = topics[support.kind];
    // A line break in the name would let its owner add lines that look like ours. The message comes last for the same reason.
    const name = support.accountName?.replace(/\s+/g, " ");
    const lines = [
      `Topic: ${topic}`,
      `Received: ${new Date(support.receivedAt).toISOString().slice(0, 16).replace("T", " ")} UTC`,
      `Reference: ${support.id}`,
      support.accountEmail === null ? "Account: not signed in" : `Account: ${name ? `${name}, ` : ""}${support.accountEmail}`,
      replyTo ? `Reply address: ${replyTo}` : "Reply address: none given. An answer to this email does not reach the sender.",
      ...(support.reportedReference === null ? [] : [`Reference the sender came with: ${support.reportedReference}`]),
    ];
    // Plain text only, so nothing in the message can act as markup.
    return {
      to, replyTo, subject: `Plan Nearby support ${support.id}: ${topic}`,
      text: `${lines.join("\n")}\n\nMessage:\n\n${support.message}`,
    };
  },
};
