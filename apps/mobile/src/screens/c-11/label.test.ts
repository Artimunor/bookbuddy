import { expect, test } from "bun:test";
import { billPayGuidance } from "@plannearby/domain";
import { createMobileTranslator } from "@plannearby/i18n/mobile";
import { billLabel } from "./label";

const { t } = createMobileTranslator("en");
const due = { number: "RR-0412", state: "issued", totalMinor: 24000, outcome: { status: "due" }, activeDeferral: null } as const;

test("a bill is called due only while its collection is not on hold", () => {
  expect(billLabel(t, due)).toBe("Bill due");
  expect(billLabel(t, { ...due, activeDeferral: { amountMinor: 8000 } })).toBe("Not recorded as paid yet");
  expect(billLabel(t, { ...due, activeDeferral: { amountMinor: 24000 } })).toBe("Payment collection deferred");
});

test("a bill that is not due says why", () => {
  expect(billLabel(t, { ...due, outcome: { status: "checking" } })).toBe("Checking payment");
  expect(billLabel(t, { ...due, outcome: { status: "paid" } })).toBe("Marked paid by the provider");
  expect(billLabel(t, { ...due, state: "replaced" })).toBe("Replaced · RR-0412");
});

test("what is still collected keeps its way to pay, with or without instructions of its own", () => {
  const guidance = (amountMinor: number | null, paymentInstructions: object | null) =>
    billPayGuidance({ ...due, paymentInstructions, activeDeferral: amountMinor === null ? null : { amountMinor } });
  for (const amountMinor of [null, 8000]) {
    expect(guidance(amountMinor, {})).toBe("instructions");
    expect(guidance(amountMinor, null)).toBe("provider_bill");
  }
  // The server sends no instructions for a wholly held bill; neither case may show a way to pay.
  expect(guidance(24000, {})).toBeNull();
  expect(guidance(24000, null)).toBeNull();
});
