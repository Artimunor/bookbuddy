import { expect, test } from "bun:test";
import { createWebTranslator } from "@plannearby/i18n/web";
import { sanitizeNextTarget } from "./flow";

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
