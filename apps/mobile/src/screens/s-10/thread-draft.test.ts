import { expect, test } from "bun:test";
import { accountId, testRepository } from "../../repository/sqlite.test-kit";
import { chatTextKey } from "./thread-draft-key";

test("typed chat text is kept per thread and account, and discarding at sign-out removes it", async () => {
  const { repository: repo, mobile } = await testRepository();
  const other = mobile.openScope({ accountId: "another-account", contextId: repo.scope.contextId });
  await repo.saveDraft(chatTextKey("thread-a"), { text: "Running late" });
  await repo.saveDraft(chatTextKey("thread-b"), { text: "On my way" });
  await other.saveDraft(chatTextKey("thread-a"), { text: "Not yours" });
  expect((await repo.getDraft<{ text: string }>(chatTextKey("thread-a")))?.value.text).toBe("Running late");
  expect((await repo.getDraft<{ text: string }>(chatTextKey("thread-b")))?.value.text).toBe("On my way");
  expect((await other.getDraft<{ text: string }>(chatTextKey("thread-a")))?.value.text).toBe("Not yours");
  await repo.removeDraft(chatTextKey("thread-a"));
  expect(await repo.getDraft(chatTextKey("thread-a"))).toBeNull();
  expect(await repo.getDraft(chatTextKey("thread-b"))).not.toBeNull();
  await mobile.wipeAccount(accountId, async () => {});
  expect(await repo.getDraft(chatTextKey("thread-b"))).toBeNull();
  expect(await other.getDraft(chatTextKey("thread-a"))).not.toBeNull();
});
