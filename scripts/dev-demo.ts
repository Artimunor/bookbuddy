import { copyFileSync, existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const apiDir = resolve(root, "apps/api");
const devVars = resolve(apiDir, ".dev.vars");
const devVarsExample = resolve(apiDir, ".dev.vars.example");
const demoDb = resolve(apiDir, ".wrangler/bun-dev/demo.sqlite");
const reset = Bun.argv.includes("--reset");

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

if (!existsSync(devVars)) {
  copyFileSync(devVarsExample, devVars);
  console.log("Created apps/api/.dev.vars from .dev.vars.example");
}

if (reset || !existsSync(demoDb)) {
  console.log("Seeding local Plan Nearby demo database (on-the-way visit + sessions)...");
  const seedProc = Bun.spawn(
    [
      "bun",
      "scripts/seed.ts",
      "--scenario",
      "construction",
      "--until",
      "on-the-way",
      "--with-sessions",
      ...(reset ? ["--reset"] : []),
      "--target",
      "bun-sqlite",
      demoDb,
    ],
    {
      cwd: root,
      stdio: ["inherit", "inherit", "inherit"],
      env: { ...process.env, SEED_EMAIL_DOMAIN: "plannearby.test" },
    },
  );
  const seedCode = await seedProc.exited;
  if (seedCode !== 0) process.exit(seedCode);
}

const lanIp = detectLanIp();
console.log("");
console.log("Plan Nearby Local Demo API (LAN-enabled)");
if (lanIp) console.log(`  Phone API URL:  http://${lanIp}:8787/api/v1`);
console.log("  Seeded accounts (OTP code: 123456):");
console.log("    claire@plannearby.test  (Customer)");
console.log("    mateo@plannearby.test   (Foreman & Provider Admin)");
console.log("    diego@plannearby.test   (Worker)");
console.log("  Or sign up with ANY email — the 6-digit OTP code prints right below.");
console.log("");

const serverProc = Bun.spawn(["bun", "apps/api/dev/server.ts", demoDb], {
  cwd: root,
  stdio: ["inherit", "inherit", "inherit"],
  env: { ...process.env, PLANNEARBY_DEV_LAN: "1" },
});
process.exit(await serverProc.exited);
