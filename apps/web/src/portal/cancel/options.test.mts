import { expect, test } from "bun:test";
import { chosenOption, manageOptions } from "./options";

type Visit = NonNullable<Parameters<typeof manageOptions>[0]>;
const visit = (canCancelFeeFree: boolean, canRequestReschedule: boolean, patch: object = {}) =>
  ({ actions: { canCancelFeeFree, canRequestReschedule }, bookedWindow: { id: "window" }, offeredWindows: [], ...patch }) as unknown as Visit;
const rescheduleRequest = { id: "request", state: "requested", requestedAt: 1, replyBy: 2 };

test("a requested move does not take cancelling away, and a fresh request returns when the server allows it", () => {
  expect(manageOptions(visit(true, false, { rescheduleRequest }))).toEqual(["cancel"]);
  expect(manageOptions(visit(true, true, { rescheduleRequest }))).toEqual(["request", "cancel"]);
});

test("each option stands on its own permission", () => {
  const offeredWindows = [{ id: "offer", confirmationMode: "direct_reschedule" }];
  expect(manageOptions(visit(true, true, { offeredWindows }))).toEqual(["choose", "request", "cancel"]);
  expect(manageOptions(visit(false, false, { offeredWindows }))).toEqual(["choose"]);
  expect(manageOptions(visit(false, false, { offeredWindows: [{ id: "offer", confirmationMode: null }] }))).toEqual([]);
  expect(manageOptions(visit(false, true, { bookedWindow: null }))).toEqual(["request"]);
  expect(manageOptions(null)).toEqual([]);
});

test("cancelling is never preselected, and a choice the server withdrew does not stay chosen", () => {
  expect(chosenOption(["request", "cancel"], null)).toBe("request");
  expect(chosenOption(["cancel"], null)).toBeNull();
  expect(chosenOption(["cancel"], "request")).toBeNull();
  expect(chosenOption(["request", "cancel"], "cancel")).toBe("cancel");
});
