import { expect, test } from "bun:test";
import { accountSettingsPatchSchema } from "@plannearby/api-contract";
import { createWebTranslator } from "@plannearby/i18n/web";
import { initialSetupClocks, sanitizeNextTarget } from "./flow";

test.each([["Europe/Madrid", false], ["Europe/Lisbon", true]] as const)(
  "setup keeps time-zone sharing off independently of the local second clock (%s)", (zone, twoClock) => {
    const clocks = initialSetupClocks(zone);
    expect(accountSettingsPatchSchema.parse({ ...clocks, displayZone: twoClock ? zone : null }))
      .toEqual({ twoClock, shareDisplayZone: false, displayZone: twoClock ? zone : null });
  },
);

test("time-zone sharing consent is separately labeled in both portal locales", () => {
  expect(createWebTranslator("en").t("web.portal.auth.shareDisplayZone"))
    .toBe("Share my time zone with my provider’s crew");
  expect(createWebTranslator("pt-PT").t("web.portal.auth.shareDisplayZone"))
    .toBe("Partilhar o meu fuso horário com a equipa do meu prestador de serviços");
});

test("sanitizeNextTarget blocks auth loops and external URLs while keeping valid portal and opaque paths", () => {
  expect(sanitizeNextTarget(null)).toBe("/portal/now");
  expect(sanitizeNextTarget("/portal/sign-in")).toBe("/portal/now");
  expect(sanitizeNextTarget("/portal/register?foo=1")).toBe("/portal/now");
  expect(sanitizeNextTarget("/portal/verify")).toBe("/portal/now");
  expect(sanitizeNextTarget("/portal/setup")).toBe("/portal/now");
  expect(sanitizeNextTarget("https://evil.example")).toBe("/portal/now");
  expect(sanitizeNextTarget("/portal/new/describe")).toBe("/portal/new/describe");
  expect(sanitizeNextTarget("/portal/jobs/job-123?tab=live")).toBe("/portal/jobs/job-123?tab=live");
});

test("sign-in and registration headings exist in both portal locales", () => {
  expect(createWebTranslator("en").t("web.portal.auth.registerHeading")).toBe("Create your account");
  expect(createWebTranslator("pt-PT").t("web.portal.auth.registerHeading")).toBe("Crie a sua conta");
});
