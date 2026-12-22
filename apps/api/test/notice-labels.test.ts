import { expect, test } from "bun:test";
import { noticeLabelKey } from "@plannearby/domain";
import { inboxNoticeAllowed, pushNoticeAllowed } from "../src/modules/notifications/policy";

// The policy SQL is the only complete list of kinds the server delivers; reading it keeps a new kind from shipping unlabelled.
function policyKinds(): string[] {
  const kinds = new Set<string>();
  for (const sql of [inboxNoticeAllowed, pushNoticeAllowed]) {
    for (const [, one] of sql.matchAll(/WHEN n\.kind = '([a-z_]+)'/g)) kinds.add(one!);
    for (const [, list] of sql.matchAll(/WHEN n\.kind IN \(([^)]*)\)/g)) for (const [, kind] of list!.matchAll(/'([a-z_]+)'/g)) kinds.add(kind!);
  }
  return [...kinds];
}

test("every notice kind the policy delivers has a label of its own", () => {
  const kinds = policyKinds();
  expect(kinds).toContain("chat_message");
  expect(kinds).toContain("sign_off_reminder");
  expect(kinds.length).toBeGreaterThan(40);
  expect(kinds.filter((kind) => noticeLabelKey(kind) === "shared.notice.generic")).toEqual([]);
  expect(new Set(kinds.map((kind) => noticeLabelKey(kind))).size).toBe(kinds.length);
});
