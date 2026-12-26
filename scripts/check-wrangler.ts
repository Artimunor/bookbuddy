import { existsSync } from "node:fs";
import { join } from "node:path";
import { mailFixtureVars, mailSenderPattern } from "../apps/api/src/providers/mail";

const root = join(import.meta.dir, "..");
const datePattern = /^\d{4}-\d{2}-\d{2}$/u;
const placeholder = /^<[^<>]+>$/u;

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function checkApiMail(config: Record<string, unknown>, path: string, problems: string[]): void {
  const production = object(object(config.env)?.production);
  const email = production?.send_email;
  const binding = Array.isArray(email) && email.some((entry: unknown) => object(entry)?.name === "SEND_EMAIL");
  const vars = object(production?.vars);
  const topVars = object(config.vars);
  const transport = vars?.MAIL_TRANSPORT;
  const sender = vars?.MAIL_FROM;
  const secrets = object(production?.secrets);
  const requiredSecrets = Array.isArray(secrets?.required) ? secrets.required : [];
  const requiresResendKey = requiredSecrets.includes("RESEND_API_KEY");

  if (typeof sender !== "string" || !mailSenderPattern.test(sender.trim())) {
    problems.push(`${path}.env.production.vars.MAIL_FROM: must be a bare email address`);
  }

  if (transport === "resend") {
    if (email !== undefined) {
      problems.push(`${path}.env.production: send_email cannot be combined with MAIL_TRANSPORT="resend"`);
    }
    if (!requiresResendKey) {
      problems.push(`${path}.env.production.secrets.required: missing RESEND_API_KEY`);
    }
  } else if (transport === "cloudflare") {
    if (!binding) {
      problems.push(`${path}.env.production.send_email: missing SEND_EMAIL binding`);
    }
    if (requiresResendKey) {
      problems.push(`${path}.env.production.secrets.required: RESEND_API_KEY cannot be combined with MAIL_TRANSPORT="cloudflare"`);
    }
  } else {
    problems.push(`${path}.env.production.vars.MAIL_TRANSPORT: must be "resend" or "cloudflare"`);
  }

  if (!requiredSecrets.includes("SUPPORT_EMAIL")) {
    problems.push(`${path}.env.production.secrets.required: missing SUPPORT_EMAIL`);
  }
  for (const key of ["RESEND_API_KEY", "SUPPORT_EMAIL"]) {
    if (vars?.[key] !== undefined || topVars?.[key] !== undefined) {
      problems.push(`${path}: ${key} must be a Worker secret, never a var`);
    }
  }
  if (config.send_email !== undefined || topVars?.MAIL_FROM !== undefined || topVars?.MAIL_TRANSPORT !== undefined) {
    problems.push(`${path}: mail must be configured only in env.production, never in local Wrangler`);
  }
  for (const key of mailFixtureVars) {
    if (vars?.[key] !== undefined) {
      problems.push(`${path}.env.production.vars.${key}: local fixture flags must never be set in production`);
    }
  }
}

function checkPlaceholders(value: unknown, path: string, problems: string[]): void {
  if (typeof value === "string" && placeholder.test(value.trim())) {
    problems.push(`${path}: replace the deployment placeholder`);
  } else if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) checkPlaceholders(item, `${path}[${index}]`, problems);
  } else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) checkPlaceholders(item, `${path}.${key}`, problems);
  }
}

async function run(args: string[]): Promise<void> {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--deploy")) {
    console.error("Usage: bun run check:wrangler [--deploy]");
    process.exitCode = 1;
    return;
  }
  const deploy = args[0] === "--deploy";
  const paths = Array.from(new Bun.Glob("apps/*/wrangler.jsonc").scanSync({ cwd: root })).sort();
  if (existsSync(join(root, "wrangler.jsonc"))) paths.unshift("wrangler.jsonc");
  const problems: string[] = [];
  if (paths.length === 0) problems.push("No Wrangler configs found");

  let accountId: string | undefined;
  let compatibilityDate: string | undefined;
  for (const path of paths) {
    let config: Record<string, unknown> | undefined;
    try {
      config = object(Bun.JSONC.parse(await Bun.file(join(root, path)).text()));
    } catch {
      problems.push(`${path}: unable to read a valid JSONC config`);
      continue;
    }
    if (!config) {
      problems.push(`${path}: expected a config object`);
      continue;
    }

    const { account_id, compatibility_date } = config;
    if (typeof account_id !== "string" || !account_id.trim()) {
      problems.push(`${path}: missing account_id`);
    } else if (accountId !== undefined && accountId !== account_id) {
      problems.push(`${path}: account_id differs from the other Workers`);
    } else {
      accountId = account_id;
    }
    if (typeof compatibility_date !== "string" || !datePattern.test(compatibility_date)) {
      problems.push(`${path}: compatibility_date must use YYYY-MM-DD`);
    } else if (compatibilityDate !== undefined && compatibilityDate !== compatibility_date) {
      problems.push(`${path}: compatibility_date differs from the other Workers`);
    } else {
      compatibilityDate = compatibility_date;
    }
    if (path === "apps/api/wrangler.jsonc") checkApiMail(config, path, problems);
    if (deploy) checkPlaceholders(config, path, problems);
  }

  if (problems.length) {
    for (const problem of problems) console.error(problem);
    process.exitCode = 1;
  } else {
    console.log(`${paths.length} Wrangler configs share one account and one compatibility date.`);
  }
}

if (import.meta.main) await run(process.argv.slice(2));
