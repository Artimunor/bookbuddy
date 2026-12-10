import { expect, test } from "bun:test";
import { buildDeployPlan, parseArgs } from "./deploy-all";

test("buildDeployPlan runs local checks before remote D1 migration, API Worker, and Web Worker in order", () => {
  const steps = buildDeployPlan({ skipTests: false });
  expect(steps.map((step) => step.id)).toEqual([
    "check-wrangler",
    "check-web-env",
    "api-test",
    "auth-warmup",
    "d1-migrate",
    "deploy-api",
    "build-web",
    "stamp-web-headers",
    "deploy-web",
  ]);
  const testIndex = steps.findIndex((step) => step.id === "api-test");
  const webEnvIndex = steps.findIndex((step) => step.id === "check-web-env");
  const migrateIndex = steps.findIndex((step) => step.id === "d1-migrate");
  const apiIndex = steps.findIndex((step) => step.id === "deploy-api");
  const webIndex = steps.findIndex((step) => step.id === "deploy-web");
  expect(testIndex).toBeLessThan(migrateIndex);
  expect(webEnvIndex).toBeLessThan(migrateIndex);
  expect(migrateIndex).toBeLessThan(apiIndex);
  expect(apiIndex).toBeLessThan(webIndex);
  expect(steps[migrateIndex]?.cmd).toContain("--remote");
  expect(steps[migrateIndex]?.cmd).toContain("--force");
});

test("buildDeployPlan with skipTests omits only api-test while keeping migration and deploys", () => {
  const steps = buildDeployPlan({ skipTests: true });
  expect(steps.map((step) => step.id)).toEqual([
    "check-wrangler",
    "check-web-env",
    "auth-warmup",
    "d1-migrate",
    "deploy-api",
    "build-web",
    "stamp-web-headers",
    "deploy-web",
  ]);
});

test("parseArgs parses known flags and rejects unknown options", () => {
  expect(parseArgs([])).toEqual({ skipTests: false, dryRun: false, help: false });
  expect(parseArgs(["--skip-tests", "--dry-run"])).toEqual({ skipTests: true, dryRun: true, help: false });
  expect(parseArgs(["-h"])).toEqual({ skipTests: false, dryRun: false, help: true });
  expect(() => parseArgs(["--unknown"])).toThrow("Unknown option");
});
