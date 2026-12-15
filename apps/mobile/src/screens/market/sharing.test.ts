import { marketDraftSchema } from "@plannearby/api-contract";
import { expect, test } from "bun:test";
import { initialSharing, updateSharing } from "./sharing";

const draft = {
  expectedContextId: "provider", kind: "team", service: "Pilates", description: "Small classes",
  countryCode: "US", cityId: "4990729", replyEmail: "admin@example.test",
};

function publication(sharing: typeof initialSharing) {
  return marketDraftSchema.safeParse({ ...draft, ...sharing.consent });
}

test("public is offered first but an edited ad or changed audience needs a new agreement", () => {
  expect(publication(initialSharing).success).toBe(false);
  const agreed = updateSharing(initialSharing, { confirmed: true });
  expect(publication(agreed)).toMatchObject({ success: true, data: { shareWithMembers: true, sharePublicly: true } });
  expect(publication(updateSharing(agreed, "edit")).success).toBe(false);
  expect(publication(updateSharing(agreed, { confirmed: false })).success).toBe(false);

  const members = updateSharing(agreed, { audience: "membersOnly" });
  expect(publication(members).success).toBe(false);
  const privateAd = updateSharing(members, { confirmed: true });
  expect(publication(privateAd).data).toEqual({ ...draft, shareWithMembers: true });
  expect(publication(updateSharing(privateAd, { audience: "public" })).success).toBe(false);
});
