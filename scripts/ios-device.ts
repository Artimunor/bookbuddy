import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  defaultBundleId,
  findRealNode,
  freeSigningEnv,
  mobileDir,
  prebuild,
  printPlan,
  requireBuildTools,
  requireXcode,
  workspacePath,
} from "./ios-prebuild";

const usage = `Usage: PLANPAL_API_BASE_URL=<url> bun run deploy:ios [options]

Builds Plan Pal in Release with its JavaScript embedded, signs it with your free
Personal Team, then installs and launches it on the iPhone connected to this Mac.

Options:
  --device <udid|name>  Pick the iPhone when more than one is connected.
  --no-prebuild         Build the existing apps/mobile/ios project instead of regenerating it.
  -h, --help            Show this help.

Environment:
  PLANPAL_API_BASE_URL   API the app talks to (required), e.g. https://planpal-web.planpal.workers.dev/api/v1
  PLANPAL_APPLE_TEAM_ID  Signing team; defaults to the one free Personal Team signed in to Xcode.
  PLANPAL_IOS_BUNDLE_ID  Bundle id; defaults to ${defaultBundleId()}.`;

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

function personalTeamId(): string {
  const fromEnv = process.env.PLANPAL_APPLE_TEAM_ID;
  if (fromEnv) return fromEnv;
  const prefs = run(["sh", "-c", "defaults export com.apple.dt.Xcode - | plutil -extract IDEProvisioningTeamByIdentifier json -o - -"]);
  const accounts: Record<string, { teamID: string; isFreeProvisioningTeam?: boolean }[]> = prefs.code === 0 ? JSON.parse(prefs.output) : {};
  const teams = [...new Set(Object.values(accounts).flat().filter((team) => team.isFreeProvisioningTeam).map((team) => team.teamID))];
  if (teams.length === 1) return teams[0]!;
  if (teams.length === 0) {
    fail("No free Personal Team found in Xcode. Sign in under Xcode → Settings → Accounts, or set PLANPAL_APPLE_TEAM_ID.");
  }
  fail(`Several Personal Teams are signed in to Xcode (${teams.join(", ")}); set PLANPAL_APPLE_TEAM_ID to one of them.`);
}

interface Device {
  name: string;
  udid: string;
}

function connectedIphone(wanted: string | undefined): Device {
  const dir = mkdtempSync(join(tmpdir(), "planpal-devices-"));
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
        && d.connectionProperties.tunnelState === "connected"
        && (!wanted || d.hardwareProperties.udid === wanted || d.deviceProperties.name === wanted),
    );
    if (phones.length === 0) {
      fail(wanted
        ? `No connected iPhone matches ${wanted}. Plug it in by USB and unlock it.`
        : "No iPhone is connected. Plug it in by USB, unlock it, and tap Trust if it asks about this Mac.");
    }
    if (phones.length > 1) {
      fail(`Several iPhones are connected; pick one with --device:\n${phones.map((d) => `  ${d.hardwareProperties.udid}  ${d.deviceProperties.name}`).join("\n")}`);
    }
    const phone = phones[0]!;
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
const apiBaseUrl = process.env.PLANPAL_API_BASE_URL
  || fail("PLANPAL_API_BASE_URL is required, e.g. PLANPAL_API_BASE_URL=https://planpal-web.planpal.workers.dev/api/v1 bun run deploy:ios");
const developerDir = requireXcode();
const device = connectedIphone(options.device);
const inputs = {
  apiBaseUrl,
  bundleId: process.env.PLANPAL_IOS_BUNDLE_ID ?? defaultBundleId(),
  appleTeamId: personalTeamId(),
};
const realNode = findRealNode();
requireBuildTools(realNode, "bun run deploy:ios");
const env = freeSigningEnv(inputs, developerDir, realNode);

printPlan(developerDir, realNode, inputs);
console.log(`  Device:         ${device.name} (${device.udid})\n`);

if (options.prebuild) await prebuild(env, realNode, true);
else if (!existsSync(workspacePath)) fail("apps/mobile/ios is missing; run without --no-prebuild.");

// Kept outside apps/mobile/ios so `prebuild --clean` does not discard incremental build products.
const derivedData = join(homedir(), "Library/Developer/Xcode/DerivedData/PlanPal-device");
const logPath = join(derivedData, "xcodebuild.log");
const started = performance.now();
console.log(`Building Release for ${device.name}; log: ${logPath}`);
const build = Bun.spawn([
  "xcodebuild",
  "-workspace", workspacePath,
  "-scheme", "PlanPal",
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

const appPath = join(derivedData, "Build/Products/Release-iphoneos/PlanPal.app");
const embeddedConfigPath = join(appPath, "EXConstants.bundle/app.config");
const embedded = existsSync(embeddedConfigPath)
  ? (JSON.parse(readFileSync(embeddedConfigPath, "utf8")) as { extra?: { apiBaseUrl?: unknown }; ios?: { bundleIdentifier?: unknown } })
  : undefined;
if (embedded?.extra?.apiBaseUrl !== apiBaseUrl || embedded.ios?.bundleIdentifier !== inputs.bundleId) {
  fail(`The built app's embedded config does not match (apiBaseUrl ${String(embedded?.extra?.apiBaseUrl)}, bundle id ${String(embedded?.ios?.bundleIdentifier)}); not installing.`);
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
