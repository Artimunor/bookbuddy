import { JOURNEY_STEPS } from "@plannearby/domain";
import type { JourneyProjection } from "@plannearby/domain";
import { z } from "zod";
import { idSchema, timestampSchema } from "./common";

// Serialize the domain projection of confirmed facts, never a mutable stage or an inferred milestone.
export const jobJourneySchema = z.strictObject({
  step: z.enum(JOURNEY_STEPS), cancelled: z.boolean(), complete: z.boolean(),
}) satisfies z.ZodType<JourneyProjection>;

export const nextStepFields = { recordId: idSchema.nullable(), at: timestampSchema.nullable(), waitingOn: z.string().min(1).nullable() };
export const customerNextStepSchema = z.object({
  ...nextStepFields,
  kind: z.enum([
    "wait_for_provider", "wait_for_quote", "review_quote", "read_quote", "wait_for_approver", "wait_for_windows", "pick_window",
    "review_revised_visit", "visit", "review_change", "review_completion", "sign_off", "see_bill", "open_case", "rate_job",
  ]),
});
