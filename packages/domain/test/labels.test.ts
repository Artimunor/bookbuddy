import { expect, test } from "bun:test";
import { noticeLabelKey } from "../src/index";

test("a notice kind maps to its own event label", () => {
  expect(noticeLabelKey("chat_message")).toBe("shared.notice.chatMessage");
  expect(noticeLabelKey("quote_ready")).toBe("shared.notice.quoteReady");
});

test("a kind this build does not know reads as a neutral update, never as the raw code", () => {
  for (const kind of ["message", "future_kind", "toString", "", null, undefined]) {
    expect(noticeLabelKey(kind)).toBe("shared.notice.generic");
  }
});
