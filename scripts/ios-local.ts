import { existsSync, realpathSync } from "node:fs";
import { networkInterfaces, userInfo } from "node:os";
import { dirname, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const mobileDir = resolve(root, "apps/mobile");
const args = new Set(Bun.argv.slice(2));
const noOpen = args.has("--no-open");
const noInstall = args.has("--no-install");

function detectLanIp(): string | null {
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

function defaultBundleId(): string {
  const raw = userInfo().username.toLowerCase().replace(/[^a-z0-9]/g, "") || "dev";
  return `app.bookbuddy.mobile.${raw}.local`;
}

function findXcodeDeveloperDir(): string | null {
  const candidates = [
    process.env.DEVELOPER_DIR,
    "/Applications/Xcode.app/Contents/Developer",
  ].filter((v): v is string => Boolean(v));
  for (const dir of candidates) {
    if (existsSync(resolve(dir, "usr/bin/xcodebuild"))) return dir;
  }
  return null;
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

function findRealNode(): string | null {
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

const developerDir = findXcodeDeveloperDir();
if (!developerDir) {
  console.error("Xcode was not found at /Applications/Xcode.app. Install Xcode from the Mac App Store first.");
  process.exit(1);
}

const realNode = findRealNode();
const missingTools: string[] = [];
if (!noInstall && !realNode) {
  missingTools.push("node");
}
if (!noInstall && !Bun.which("pod")) {
  missingTools.push("cocoapods");
}
if (missingTools.length > 0) {
  console.error(`Missing required iOS build tool(s): ${missingTools.join(", ")}.`);
  if (missingTools.includes("node")) {
    console.error("  CocoaPods Podfile autolinking & Xcode bundling phases require real Node.js.");
    console.error("  (Bun's temporary `node` shim inserts `[eval]` into process.argv under `node --eval`, breaking expo-modules-autolinking.)");
  }
  console.error("\nRun this one-time setup, then re-run `bun run ios:local`:");
  console.error(`  brew install ${missingTools.join(" ")}`);
  process.exit(1);
}

const lanIp = detectLanIp();
const apiBaseUrl = process.env.BOOKBUDDY_API_BASE_URL ?? (lanIp ? `http://${lanIp}:8787/api/v1` : "http://localhost:8787/api/v1");
const bundleId = process.env.BOOKBUDDY_IOS_BUNDLE_ID ?? defaultBundleId();
const skipLiveActivities = process.env.BOOKBUDDY_SKIP_LIVE_ACTIVITIES === "1";

console.log("Preparing BookBuddy for free local Xcode signing:");
console.log(`  Xcode:          ${developerDir}`);
if (realNode) console.log(`  Node:           ${realNode}`);
console.log(`  Bundle ID:      ${bundleId}`);
if (!skipLiveActivities) {
  console.log(`  Widget ID:      ${bundleId}.status-widget`);
}
console.log(`  API Base URL:   ${apiBaseUrl}`);
console.log(`  Push / APNs:    disabled (free Personal Team mode)`);
console.log("");

// Strip Bun's temporary `bun-node-*` PATH shim when real Node is present so
// CocoaPods (`pod install`) invokes real Node for expo-modules-autolinking.
const cleanPathParts = (process.env.PATH ?? "")
  .split(":")
  .filter((dir) => dir && !dir.includes("bun-node-"));
if (realNode) {
  const nodeDir = dirname(realNode);
  if (!cleanPathParts.includes(nodeDir)) cleanPathParts.unshift(nodeDir);
  else {
    cleanPathParts.splice(cleanPathParts.indexOf(nodeDir), 1);
    cleanPathParts.unshift(nodeDir);
  }
}

const expoCli = resolve(mobileDir, "node_modules/.bin/expo");
const prebuildCmd = !noInstall && realNode
  ? [realNode, expoCli, "prebuild", "--platform", "ios", "--clean"]
  : ["bunx", "--bun", "--no-install", "expo", "prebuild", "--platform", "ios", "--clean", ...(noInstall ? ["--no-install"] : [])];

const proc = Bun.spawn(prebuildCmd, {
  cwd: mobileDir,
  stdio: ["inherit", "inherit", "inherit"],
  env: {
    ...process.env,
    PATH: cleanPathParts.join(":"),
    APP_ENV: "local",
    DEVELOPER_DIR: developerDir,
    BOOKBUDDY_LOCAL_FREE_SIGNING: "1",
    BOOKBUDDY_IOS_BUNDLE_ID: bundleId,
    BOOKBUDDY_API_BASE_URL: apiBaseUrl,
  },
});

const exitCode = await proc.exited;
if (exitCode !== 0) {
  process.exit(exitCode);
}

const workspacePath = resolve(mobileDir, "ios/BookBuddy.xcworkspace");
const projectPath = resolve(mobileDir, "ios/BookBuddy.xcodeproj");
if (!noInstall && !existsSync(workspacePath)) {
  console.error("\nCocoaPods did not generate ios/BookBuddy.xcworkspace. Check the pod install output above.");
  process.exit(1);
}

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
  ? "     on the BookBuddy target."
  : "     on BOTH BookBuddy and BookBuddyStatusWidget targets.");
console.log("  2. Select your plugged-in iPhone at the top of Xcode and press ⌘R.");
console.log("  3. Run the local API & Metro dev server in two terminals:");
console.log("       bun run db:migrate:local && bun run dev:api:lan");
console.log("       bun run dev:mobile");
