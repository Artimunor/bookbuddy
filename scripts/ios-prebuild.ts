import { existsSync, realpathSync } from "node:fs";
import { networkInterfaces, userInfo } from "node:os";
import { dirname, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
export const mobileDir = resolve(root, "apps/mobile");
export const workspacePath = resolve(mobileDir, "ios/PlanNearby.xcworkspace");
export const projectPath = resolve(mobileDir, "ios/PlanNearby.xcodeproj");
export const mobileEnvPath = resolve(mobileDir, ".env");

/**
 * Loads this machine's `apps/mobile/.env` into `process.env`; a variable already
 * set in the shell wins. Expo reads the same file when it evaluates
 * `app.config.ts`, so scripts and builds see one set of values.
 */
export function loadMobileEnv(): void {
  try {
    process.loadEnvFile(mobileEnvPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export function detectLanIp(): string | null {
  const ifaces = networkInterfaces();
  const preferred = ["en0", "en1"];
  for (const name of [...preferred, ...Object.keys(ifaces)]) {
    const entries = ifaces[name];
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === "IPv4" && !entry.internal && !entry.address.startsWith("169.254.")) {
        return entry.address;
      }
    }
  }
  return null;
}

export function defaultBundleId(): string {
  const raw = userInfo().username.toLowerCase().replace(/[^a-z0-9]/g, "") || "dev";
  return `app.plannearby.mobile.${raw}.local`;
}

export function requireXcode(): string {
  const candidates = [
    process.env.DEVELOPER_DIR,
    "/Applications/Xcode.app/Contents/Developer",
  ].filter((v): v is string => Boolean(v));
  for (const dir of candidates) {
    if (existsSync(resolve(dir, "usr/bin/xcodebuild"))) return dir;
  }
  console.error("Xcode was not found at /Applications/Xcode.app. Install Xcode from the Mac App Store first.");
  process.exit(1);
}

function isRealNode(candidate: string): boolean {
  if (!existsSync(candidate)) return false;
  try {
    const resolved = realpathSync(candidate);
    if (resolved.endsWith("/bun") || resolved.endsWith("/bunx")) return false;
    const probe = Bun.spawnSync([candidate, "-e", "process.stdout.write(process.versions.bun ? 'bun' : 'node')"], {
      stdout: "pipe",
      stderr: "ignore",
    });
    return probe.exitCode === 0 && probe.stdout.toString().trim() === "node";
  } catch {
    return false;
  }
}

export function findRealNode(): string | null {
  const pathDirs = (process.env.PATH ?? "").split(":").filter(Boolean);
  const candidates = [
    ...pathDirs.map((dir) => resolve(dir, "node")),
    "/opt/homebrew/bin/node",
    "/usr/local/bin/node",
  ];
  for (const candidate of new Set(candidates)) {
    if (isRealNode(candidate)) return candidate;
  }
  return null;
}

/** Exits with setup instructions when Node or CocoaPods is missing; `rerun` names the command to run afterwards. */
export function requireBuildTools(realNode: string | null, rerun: string): asserts realNode is string {
  const missingTools: string[] = [];
  if (!realNode) missingTools.push("node");
  if (!Bun.which("pod")) missingTools.push("cocoapods");
  if (missingTools.length === 0) return;
  console.error(`Missing required iOS build tool(s): ${missingTools.join(", ")}.`);
  if (missingTools.includes("node")) {
    console.error("  CocoaPods Podfile autolinking & Xcode bundling phases require real Node.js.");
    console.error("  (Bun's temporary `node` shim inserts `[eval]` into process.argv under `node --eval`, breaking expo-modules-autolinking.)");
  }
  console.error(`\nRun this one-time setup, then re-run \`${rerun}\`:`);
  console.error(`  brew install ${missingTools.join(" ")}`);
  process.exit(1);
}

// Bun prepends a temporary `bun-node-*` shim to PATH; CocoaPods and Xcode's
// script phases must reach real Node for expo-modules-autolinking and bundling.
export function toolPath(realNode: string | null): string {
  const parts = (process.env.PATH ?? "").split(":").filter((dir) => dir && !dir.includes("bun-node-"));
  if (!realNode) return parts.join(":");
  const nodeDir = dirname(realNode);
  return [nodeDir, ...parts.filter((dir) => dir !== nodeDir)].join(":");
}

export interface FreeSigningInputs {
  apiBaseUrl: string;
  bundleId: string;
  appleTeamId?: string;
}

/**
 * `app.config.ts` is evaluated at prebuild and again by expo-constants during
 * the Xcode build, which embeds the result in the app; both runs must see
 * this same environment or the shipped config differs from the native project.
 */
export function freeSigningEnv(inputs: FreeSigningInputs, developerDir: string, realNode: string | null): Record<string, string> {
  const env: Record<string, string> = {
    ...(process.env as Record<string, string>),
    PATH: toolPath(realNode),
    APP_ENV: "local",
    DEVELOPER_DIR: developerDir,
    PLANNEARBY_LOCAL_FREE_SIGNING: "1",
    PLANNEARBY_IOS_BUNDLE_ID: inputs.bundleId,
    PLANNEARBY_API_BASE_URL: inputs.apiBaseUrl,
  };
  if (inputs.appleTeamId) env.PLANNEARBY_APPLE_TEAM_ID = inputs.appleTeamId;
  return env;
}

export function printPlan(developerDir: string, realNode: string | null, inputs: FreeSigningInputs): void {
  console.log("Preparing Plan Nearby for free local Xcode signing:");
  console.log(`  Xcode:          ${developerDir}`);
  if (realNode) console.log(`  Node:           ${realNode}`);
  console.log(`  Bundle ID:      ${inputs.bundleId}`);
  if (process.env.PLANNEARBY_SKIP_LIVE_ACTIVITIES !== "1") {
    console.log(`  Widget ID:      ${inputs.bundleId}.status-widget`);
  }
  if (inputs.appleTeamId) console.log(`  Apple Team:     ${inputs.appleTeamId}`);
  console.log(`  API Base URL:   ${inputs.apiBaseUrl}`);
  console.log(`  Push / APNs:    disabled (free Personal Team mode)`);
  console.log("");
}

/** Regenerates `apps/mobile/ios` from scratch; exits with the prebuild's code on failure. */
export async function prebuild(env: Record<string, string>, realNode: string | null, install: boolean): Promise<void> {
  const expoCli = resolve(mobileDir, "node_modules/.bin/expo");
  const cmd = install && realNode
    ? [realNode, expoCli, "prebuild", "--platform", "ios", "--clean"]
    : ["bunx", "--bun", "--no-install", "expo", "prebuild", "--platform", "ios", "--clean", ...(install ? [] : ["--no-install"])];
  const proc = Bun.spawn(cmd, { cwd: mobileDir, stdio: ["inherit", "inherit", "inherit"], env });
  const exitCode = await proc.exited;
  if (exitCode !== 0) process.exit(exitCode);
  if (install && !existsSync(workspacePath)) {
    console.error("\nCocoaPods did not generate ios/PlanNearby.xcworkspace. Check the pod install output above.");
    process.exit(1);
  }
}
