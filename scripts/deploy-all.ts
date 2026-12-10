import { resolve } from "node:path";

export const root = resolve(import.meta.dir, "..");
export const apiDir = resolve(root, "apps/api");
export const webDir = resolve(root, "apps/web");

export interface DeployStep {
  id: string;
  label: string;
  cwd: string;
  cmd: string[];
}

export interface DeployOptions {
  skipTests: boolean;
  dryRun: boolean;
  help: boolean;
}

const usage = `Usage: bun run deploy:all [options]

Deploys all Plan Nearby Cloudflare resources in safe dependency order:
  1. Verify Wrangler configs (--deploy) and run API tests
  2. Warm up Wrangler auth token
  3. Apply remote D1 database migrations (plannearby-db, production)
  4. Deploy the API Worker (plannearby-api, production)
  5. Build & prerender the web app, stamp _headers, and deploy the Web Worker + assets (plannearby-web)

Options:
  --skip-tests  Skip running apps/api unit tests before deploying the API Worker.
  --dry-run     Print the planned commands without executing them.
  -h, --help    Show this help.`;

export function parseArgs(argv: readonly string[]): DeployOptions {
  const options: DeployOptions = { skipTests: false, dryRun: false, help: false };
  for (const arg of argv) {
    if (arg === "--skip-tests") options.skipTests = true;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "-h" || arg === "--help") options.help = true;
    else throw new Error(`Unknown option: ${arg}\n\n${usage}`);
  }
  return options;
}

export function buildDeployPlan(options: Pick<DeployOptions, "skipTests">): DeployStep[] {
  const steps: DeployStep[] = [
    {
      id: "check-wrangler",
      label: "Verify Wrangler configuration",
      cwd: root,
      cmd: ["bun", "run", "check:wrangler", "--deploy"],
    },
    {
      id: "check-web-env",
      label: "Verify web production environment",
      cwd: webDir,
      cmd: ["bun", "scripts/headers.ts", "--check-env"],
    },
  ];

  if (!options.skipTests) {
    steps.push({
      id: "api-test",
      label: "Run API test suite",
      cwd: apiDir,
      cmd: ["bun", "test"],
    });
  }

  steps.push(
    {
      id: "auth-warmup",
      label: "Warm up Wrangler OAuth token",
      cwd: apiDir,
      cmd: ["sh", "../../scripts/wrangler-auth-warmup.sh"],
    },
    {
      id: "d1-migrate",
      label: "Apply remote D1 database migrations (production)",
      cwd: apiDir,
      cmd: ["bunx", "--no-install", "wrangler", "d1", "migrations", "apply", "DB", "--remote", "--env", "production", "--force"],
    },
    {
      id: "deploy-api",
      label: "Deploy API Worker (plannearby-api)",
      cwd: apiDir,
      cmd: ["bunx", "--no-install", "wrangler", "deploy", "--env", "production"],
    },
    {
      id: "build-web",
      label: "Build and prerender web app",
      cwd: webDir,
      cmd: ["bun", "run", "build"],
    },
    {
      id: "stamp-web-headers",
      label: "Write production CSP headers for web assets",
      cwd: webDir,
      cmd: ["bun", "scripts/headers.ts"],
    },
    {
      id: "deploy-web",
      label: "Deploy Web Worker and static assets (plannearby-web)",
      cwd: apiDir,
      cmd: ["bunx", "--no-install", "wrangler", "deploy", "--config", "../web/wrangler.jsonc"],
    },
  );

  return steps;
}

async function run(): Promise<void> {
  let options: DeployOptions;
  try {
    options = parseArgs(Bun.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  if (options.help) {
    console.log(usage);
    return;
  }

  const plan = buildDeployPlan(options);
  const started = performance.now();

  for (const [index, step] of plan.entries()) {
    const prefix = `[${index + 1}/${plan.length}] ${step.label}`;
    if (options.dryRun) {
      console.log(`${prefix}\n  cwd: ${step.cwd}\n  cmd: ${step.cmd.join(" ")}`);
      continue;
    }

    console.log(`\n==> ${prefix}`);
    const proc = Bun.spawn(step.cmd, {
      cwd: step.cwd,
      stdio: ["inherit", "inherit", "inherit"],
    });
    const code = await proc.exited;
    if (code !== 0) {
      console.error(`\n✗ Failed at step ${index + 1}/${plan.length} (${step.id}) with exit code ${code}.`);
      process.exit(code);
    }
  }

  if (!options.dryRun) {
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.log(`\n✓ Deployed all Cloudflare resources in ${seconds}s.`);
  }
}

if (import.meta.main) {
  await run();
}
