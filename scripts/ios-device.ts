import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  defaultBundleId,
  findRealNode,
  freeSigningEnv,
  loadMobileEnv,
  mobileDir,
  prebuild,
  printPlan,
  requireBuildTools,
  requireXcode,
  workspacePath,
} from "./ios-prebuild";

const usage = `Usage: bun run deploy:ios [options]

Builds Plan Nearby in Release with its JavaScript embedded, signs it with your free
Personal Team, then installs and launches it on your iPhone.

Options:
  --device <udid|name>  iPhone to deploy to; overrides PLANNEARBY_IOS_DEVICE.
  --no-prebuild         Build the existing apps/mobile/ios project instead of regenerating it.
  -h, --help            Show this help.

Read from apps/mobile/.env (copy apps/mobile/.env.example); a variable set in the shell wins:
  PLANNEARBY_IOS_DEVICE          iPhone UDID (required unless --device is given).
  PLANNEARBY_APPLE_TEAM_ID       Personal Team id that signs the app (required).
  PLANNEARBY_API_BASE_URL        API the app talks to (required).
  PLANNEARBY_CARTO_BASEMAPS_KEY  Unrestricted CARTO basemap API key (required).
  PLANNEARBY_IOS_BUNDLE_ID       Bundle id; defaults to ${defaultBundleId()}.`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv: string[]): { device?: string; prebuild: boolean } {
  const options: { device?: string; prebuild: boolean } = { prebuild: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      console.log(usage);
      process.exit(0);
    } else if (arg === "--no-prebuild") {
      options.prebuild = false;
    } else if (arg === "--device") {
      options.device = argv[++i] ?? fail("--device needs a UDID or device name.");
    } else {
      fail(`Unknown option: ${arg}\n\n${usage}`);
    }
  }
  return options;
}

function run(cmd: string[], env?: Record<string, string>): { code: number; output: string } {
  const proc = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe", env });
  return { code: proc.exitCode, output: `${proc.stdout.toString()}${proc.stderr.toString()}`.trim() };
}

interface Device {
  name: string;
  udid: string;
}

function connectedIphone(wanted: string): Device {
  const dir = mkdtempSync(join(tmpdir(), "plannearby-devices-"));
  const jsonPath = join(dir, "devices.json");
  try {
    const listed = run(["xcrun", "devicectl", "list", "devices", "--json-output", jsonPath]);
    if (listed.code !== 0) fail(`xcrun devicectl could not list devices:\n${listed.output}`);
    const { result } = JSON.parse(readFileSync(jsonPath, "utf8")) as {
      result: {
        devices: {
          deviceProperties: { name: string; developerModeStatus?: string };
          hardwareProperties: { udid: string; reality: string; deviceType: string };
          connectionProperties: { pairingState: string; tunnelState?: string };
        }[];
      };
    };
    const phones = result.devices.filter(
      (d) => d.hardwareProperties.reality === "physical"
        && d.hardwareProperties.deviceType === "iPhone"
        && d.connectionProperties.tunnelState === "connected",
    );
    const phone = phones.find((d) => d.hardwareProperties.udid === wanted || d.deviceProperties.name === wanted);
    if (!phone) {
      const connected = phones.map((d) => `  ${d.hardwareProperties.udid}  ${d.deviceProperties.name}`).join("\n");
      fail(`The iPhone ${wanted} is not connected. Plug it in by USB, unlock it, and tap Trust if it asks about this Mac.${connected ? `\nConnected iPhones:\n${connected}` : ""}`);
    }
    if (phone.connectionProperties.pairingState !== "paired") {
      fail(`${phone.deviceProperties.name} is not paired with this Mac. Unlock it and tap Trust.`);
    }
    if (phone.deviceProperties.developerModeStatus !== "enabled") {
      fail(`Developer Mode is off on ${phone.deviceProperties.name}. Turn it on in Settings → Privacy & Security → Developer Mode, then restart the phone.`);
    }
    return { name: phone.deviceProperties.name, udid: phone.hardwareProperties.udid };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const options = parseArgs(Bun.argv.slice(2));
loadMobileEnv();
const missing = (name: string) => fail(`${name} is not set. Add it to apps/mobile/.env (see apps/mobile/.env.example) or set it in the shell.`);
const deviceId = options.device || process.env.PLANNEARBY_IOS_DEVICE || missing("PLANNEARBY_IOS_DEVICE");
const inputs = {
  apiBaseUrl: process.env.PLANNEARBY_API_BASE_URL || missing("PLANNEARBY_API_BASE_URL"),
  bundleId: process.env.PLANNEARBY_IOS_BUNDLE_ID ?? defaultBundleId(),
  appleTeamId: process.env.PLANNEARBY_APPLE_TEAM_ID || missing("PLANNEARBY_APPLE_TEAM_ID"),
};
const apiBaseUrl = inputs.apiBaseUrl;
const cartoBasemapsKey = process.env.PLANNEARBY_CARTO_BASEMAPS_KEY || missing("PLANNEARBY_CARTO_BASEMAPS_KEY");
if (!cartoBasemapsKey.trim()) missing("PLANNEARBY_CARTO_BASEMAPS_KEY");
const developerDir = requireXcode();
const realNode = findRealNode();
printPlan(developerDir, realNode, inputs);
console.log(`  Device:         ${deviceId}\n`);

const device = connectedIphone(deviceId);
requireBuildTools(realNode, "bun run deploy:ios");
const env = freeSigningEnv(inputs, developerDir, realNode);

if (options.prebuild) await prebuild(env, realNode, true);
else if (!existsSync(workspacePath)) fail("apps/mobile/ios is missing; run without --no-prebuild.");

// Kept outside apps/mobile/ios so `prebuild --clean` does not discard incremental build products.
const derivedData = join(homedir(), "Library/Developer/Xcode/DerivedData/PlanNearby-device");
const logPath = join(derivedData, "xcodebuild.log");
const started = performance.now();
console.log(`Building Release for ${device.name}; log: ${logPath}`);
const build = Bun.spawn([
  "xcodebuild",
  "-workspace", workspacePath,
  "-scheme", "PlanNearby",
  "-configuration", "Release",
  "-destination", `id=${device.udid}`,
  "-derivedDataPath", derivedData,
  "-allowProvisioningUpdates",
  "-allowProvisioningDeviceRegistration",
  "build",
], { cwd: mobileDir, env, stdout: "pipe", stderr: "pipe" });
mkdirSync(derivedData, { recursive: true });
const log = Bun.file(logPath).writer();
const drain = async (stream: ReadableStream<Uint8Array>) => {
  for await (const chunk of stream) log.write(chunk);
};
await Promise.all([drain(build.stdout), drain(build.stderr)]);
const buildCode = await build.exited;
await log.end();
const minutes = ((performance.now() - started) / 60_000).toFixed(1);
if (buildCode !== 0) {
  const errors = (await Bun.file(logPath).text()).split("\n").filter((line) => /\berror\b:/.test(line));
  fail(`Build failed after ${minutes} min. First errors:\n${[...new Set(errors)].slice(0, 5).join("\n") || "(none matched; read the log)"}\nLog: ${logPath}`);
}
console.log(`Build succeeded in ${minutes} min.`);

const appPath = join(derivedData, "Build/Products/Release-iphoneos/PlanNearby.app");
const embeddedConfigPath = join(appPath, "EXConstants.bundle/app.config");
const embedded = existsSync(embeddedConfigPath)
  ? (JSON.parse(readFileSync(embeddedConfigPath, "utf8")) as {
    extra?: { apiBaseUrl?: unknown; cartoBasemapsKey?: unknown };
    ios?: { bundleIdentifier?: unknown };
  })
  : undefined;
if (
  embedded?.extra?.apiBaseUrl !== apiBaseUrl
  || embedded?.extra?.cartoBasemapsKey !== cartoBasemapsKey
  || embedded.ios?.bundleIdentifier !== inputs.bundleId
) {
  fail(
    `The built app's embedded config does not match (apiBaseUrl ${String(embedded?.extra?.apiBaseUrl)}, bundle id ${String(embedded?.ios?.bundleIdentifier)}, cartoBasemapsKey ${embedded?.extra?.cartoBasemapsKey === cartoBasemapsKey ? "ok" : "mismatch"}); not installing.`,
  );
}
if (!existsSync(join(appPath, "main.jsbundle"))) fail("The built app has no embedded main.jsbundle; not installing.");
console.log(`Embedded config points at ${apiBaseUrl}.`);

const install = run(["xcrun", "devicectl", "device", "install", "app", "--device", device.udid, appPath]);
if (install.code !== 0) fail(`Install failed:\n${install.output}`);
console.log(`Installed on ${device.name}.`);

const launch = run(["xcrun", "devicectl", "device", "process", "launch", "--device", device.udid, "--terminate-existing", inputs.bundleId]);
if (launch.code !== 0) {
  fail(`Launch failed:\n${launch.output}\nIf iOS says the developer is not trusted: on the phone open Settings → General → VPN & Device Management and trust your Apple Development profile.`);
}
console.log(`Launched ${inputs.bundleId} on ${device.name}.`);
