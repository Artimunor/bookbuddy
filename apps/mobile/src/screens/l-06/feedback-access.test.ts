import { expect, test } from "bun:test";
import { canReadFeedback } from "./feedback-access";

const slot = (state: string, coordinator: string | null) =>
  ({ state, coordinator: coordinator ? { membershipId: coordinator, name: "Marina" } : null }) as Parameters<typeof canReadFeedback>[2];

test("an admin reads feedback on finished slots only", () => {
  expect(canReadFeedback("provider_admin", "", slot("finished", null))).toBe(true);
  for (const state of ["draft", "published", "paused", "cancelled"]) expect(canReadFeedback("provider_admin", "", slot(state, null))).toBe(false);
  expect(canReadFeedback("provider_admin", "", undefined)).toBe(false);
});

test("a foreman reads feedback only on a finished slot they coordinate", () => {
  expect(canReadFeedback("foreman", "marina", slot("finished", "marina"))).toBe(true);
  expect(canReadFeedback("foreman", "marina", slot("finished", "elena"))).toBe(false);
  expect(canReadFeedback("foreman", "marina", slot("finished", null))).toBe(false);
  expect(canReadFeedback("foreman", "", slot("finished", ""))).toBe(false);
});

test("other roles never read feedback", () => {
  expect(canReadFeedback("worker", "marina", slot("finished", "marina"))).toBe(false);
  expect(canReadFeedback("customer", "marina", slot("finished", "marina"))).toBe(false);
  expect(canReadFeedback(null, "marina", slot("finished", "marina"))).toBe(false);
});
