import { existsSync } from "node:fs";
import {
  defaultBundleId,
  detectLanIp,
  findRealNode,
  freeSigningEnv,
  loadMobileEnv,
  prebuild,
  printPlan,
  projectPath,
  requireBuildTools,
  requireXcode,
  workspacePath,
} from "./ios-prebuild";

const args = new Set(Bun.argv.slice(2));
const noOpen = args.has("--no-open");
const noInstall = args.has("--no-install");

const developerDir = requireXcode();
const realNode = findRealNode();
if (!noInstall) requireBuildTools(realNode, "bun run ios:local");

// The dev client gets its API address from Metro, which serves the LAN API by
// default; the address in apps/mobile/.env is the deployed one for deploy:ios.
const shellApiBaseUrl = process.env.PLANNEARBY_API_BASE_URL;
loadMobileEnv();
const lanIp = detectLanIp();
const inputs = {
  apiBaseUrl: shellApiBaseUrl ?? (lanIp ? `http://${lanIp}:8787/api/v1` : "http://localhost:8787/api/v1"),
  bundleId: process.env.PLANNEARBY_IOS_BUNDLE_ID ?? defaultBundleId(),
  appleTeamId: process.env.PLANNEARBY_APPLE_TEAM_ID || undefined,
};
const skipLiveActivities = process.env.PLANNEARBY_SKIP_LIVE_ACTIVITIES === "1";

printPlan(developerDir, realNode, inputs);
await prebuild(freeSigningEnv(inputs, developerDir, realNode), realNode, !noInstall);

const targetToOpen = existsSync(workspacePath) ? workspacePath : projectPath;
if (!noOpen && existsSync(targetToOpen)) {
  const openProc = Bun.spawn(["open", targetToOpen], {
    stdio: ["inherit", "inherit", "inherit"],
  });
  await openProc.exited;
}

console.log("");
console.log("Ready in Xcode!");
console.log("Next steps:");
console.log("  1. In Xcode → Signing & Capabilities, pick your free Apple ID (Personal Team)");
console.log(skipLiveActivities
  ? "     on the PlanNearby target."
  : "     on BOTH PlanNearby and PlanNearbyStatusWidget targets.");
console.log("  2. Select your plugged-in iPhone at the top of Xcode and press ⌘R.");
console.log("  3. Run the local API & Metro dev server in two terminals:");
console.log("       bun run db:migrate:local && bun run dev:api:lan");
console.log("       bun run dev:mobile");
