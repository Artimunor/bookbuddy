import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { checkMonorepoLayout, extractImportSpecifiers } from "./check-layout";

test("extractImportSpecifiers captures static, type, export-from, and dynamic imports", () => {
  const sample = `
    // import { ignored } from "@plannearby/api";
    /* import "ignored-block"; */
    import { foo } from "@plannearby/domain";
    import type { Bar } from "@plannearby/api-contract";
    export { baz } from "../local";
    const mod = await import("@plannearby/i18n/web");
  `;
  expect(extractImportSpecifiers(sample)).toEqual([
    "@plannearby/domain",
    "@plannearby/api-contract",
    "../local",
    "@plannearby/i18n/web",
  ]);
});

test("monorepo layout satisfies workspace boundaries, pins, and web route parity", async () => {
  const root = resolve(import.meta.dir, "..");
  const { workspaces, problems } = await checkMonorepoLayout(root);
  expect(problems).toEqual([]);
  expect(workspaces).toEqual([
    "packages/api-client",
    "packages/api-contract",
    "packages/design-tokens",
    "packages/domain",
    "packages/i18n",
    "apps/api",
    "apps/mobile",
    "apps/web",
  ]);
});
