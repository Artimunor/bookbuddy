import { networkInterfaces } from "node:os";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const mobileDir = resolve(root, "apps/mobile");

function detectLanIp(): string | null {
  const ifaces = networkInterfaces();
  for (const name of ["en0", "en1", ...Object.keys(ifaces)]) {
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

const lanIp = detectLanIp();
const apiBaseUrl = process.env.PLANNEARBY_API_BASE_URL
  ?? (lanIp ? `http://${lanIp}:8787/api/v1` : "http://localhost:8787/api/v1");

console.log(`Plan Nearby Mobile Dev Server`);
console.log(`  API Base URL: ${apiBaseUrl}`);
console.log("");

const extraArgs = Bun.argv.slice(2);
const proc = Bun.spawn(
  ["bunx", "--bun", "--no-install", "expo", "start", "--dev-client", ...extraArgs],
  {
    cwd: mobileDir,
    stdio: ["inherit", "inherit", "inherit"],
    env: {
      ...process.env,
      APP_ENV: process.env.APP_ENV ?? "local",
      PLANNEARBY_API_BASE_URL: apiBaseUrl,
    },
  },
);

process.exit(await proc.exited);
