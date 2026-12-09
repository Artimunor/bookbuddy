import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

export type WorkspaceGroup = "apps" | "packages";

export interface WorkspaceManifest {
  name?: string;
  private?: boolean;
  type?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

const SCOPE = "@plannearby/";

/** Strict acyclic workspace dependency rules from docs/architecture/fable-implementation-plan.md. */
export const ALLOWED_INTERNAL_DEPS: Readonly<Record<string, readonly string[]>> = {
  "packages/design-tokens": [],
  "packages/i18n": [],
  "packages/domain": [],
  "packages/api-contract": ["@plannearby/domain"],
  "packages/api-client": ["@plannearby/api-contract"],
  "apps/api": ["@plannearby/api-contract", "@plannearby/domain", "@plannearby/i18n"],
  "apps/web": [
    "@plannearby/api-client",
    "@plannearby/api-contract",
    "@plannearby/design-tokens",
    "@plannearby/domain",
    "@plannearby/i18n",
  ],
  "apps/mobile": [
    "@plannearby/api-client",
    "@plannearby/api-contract",
    "@plannearby/design-tokens",
    "@plannearby/domain",
    "@plannearby/i18n",
  ],
};

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts"]);
const IMPORT_RE =
  /(?:^|[^\w$])(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gm;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectInternalDeps(manifest: WorkspaceManifest): { name: string; version: string; section: string }[] {
  const result: { name: string; version: string; section: string }[] = [];
  for (const section of ["dependencies", "devDependencies", "peerDependencies"] as const) {
    const map = manifest[section];
    if (!map) continue;
    for (const [name, version] of Object.entries(map)) {
      if (name.startsWith(SCOPE)) {
        result.push({ name, version, section });
      }
    }
  }
  return result;
}

async function listSourceFiles(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "build" || entry.name.startsWith(".")) {
      continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listSourceFiles(full)));
    } else {
      const dot = entry.name.lastIndexOf(".");
      if (dot !== -1 && SOURCE_EXTENSIONS.has(entry.name.slice(dot))) {
        files.push(full);
      }
    }
  }
  return files;
}

export function extractImportSpecifiers(source: string): string[] {
  // Strip single-line and multi-line comments to avoid false positives in docblocks.
  const stripped = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
  const specifiers: string[] = [];
  IMPORT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = IMPORT_RE.exec(stripped)) !== null) {
    const specifier = match[1] ?? match[2];
    if (specifier) specifiers.push(specifier);
  }
  return specifiers;
}

function packageRootSpecifier(specifier: string): string {
  const parts = specifier.split("/");
  return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
}

export async function checkMonorepoLayout(root: string): Promise<{ workspaces: string[]; problems: string[] }> {
  const problems: string[] = [];
  const workspaces: string[] = [];
  const reactVersions = new Map<string, string>();

  const rootPkgPath = join(root, "package.json");
  if (!existsSync(rootPkgPath)) {
    return { workspaces, problems: ["Missing root package.json"] };
  }
  const rootPkg = JSON.parse(await readFile(rootPkgPath, "utf8")) as {
    private?: boolean;
    workspaces?: string[];
  };
  if (rootPkg.private !== true) {
    problems.push("package.json: root workspace must set \"private\": true");
  }
  for (const pattern of ["apps/*", "packages/*"]) {
    if (!Array.isArray(rootPkg.workspaces) || !rootPkg.workspaces.includes(pattern)) {
      problems.push(`package.json: workspaces must include ${JSON.stringify(pattern)}`);
    }
  }

  for (const group of ["packages", "apps"] as const) {
    const groupDir = join(root, group);
    if (!existsSync(groupDir)) {
      problems.push(`Missing workspace directory: ${group}/`);
      continue;
    }
    const entries = (await readdir(groupDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const relDir = `${group}/${entry.name}`;
      const absDir = join(root, relDir);
      const pkgPath = join(absDir, "package.json");
      const tsconfigPath = join(absDir, "tsconfig.json");
      if (!existsSync(pkgPath)) {
        problems.push(`${relDir}: missing package.json`);
        continue;
      }
      workspaces.push(relDir);

      if (!existsSync(tsconfigPath)) {
        problems.push(`${relDir}: missing tsconfig.json`);
      }

      const manifest = JSON.parse(await readFile(pkgPath, "utf8")) as WorkspaceManifest;
      const expectedName = `${SCOPE}${entry.name}`;
      if (manifest.name !== expectedName) {
        problems.push(`${relDir}/package.json: expected name ${JSON.stringify(expectedName)}, got ${JSON.stringify(manifest.name)}`);
      }
      if (manifest.private !== true) {
        problems.push(`${relDir}/package.json: must set "private": true`);
      }
      if (manifest.type !== "module") {
        problems.push(`${relDir}/package.json: must set "type": "module"`);
      }

      const reactPin = manifest.dependencies?.react;
      if (reactPin) reactVersions.set(relDir, reactPin);

      const allowed = ALLOWED_INTERNAL_DEPS[relDir];
      if (!allowed) {
        problems.push(`${relDir}: workspace is not registered in ALLOWED_INTERNAL_DEPS in scripts/check-layout.ts`);
        continue;
      }
      const allowedSet = new Set(allowed);
      const declaredInternal = collectInternalDeps(manifest);
      const declaredNames = new Set(declaredInternal.map((dep) => dep.name));

      for (const dep of declaredInternal) {
        if (dep.version !== "workspace:*") {
          problems.push(`${relDir}/package.json (${dep.section}): ${dep.name} must use "workspace:*", got ${JSON.stringify(dep.version)}`);
        }
        if (!allowedSet.has(dep.name)) {
          problems.push(`${relDir}/package.json: disallowed internal dependency ${dep.name}`);
        }
      }

      // Check imports under src/ stay within workspace bounds and declared internal packages.
      const srcFiles = await listSourceFiles(join(absDir, "src"));
      for (const file of srcFiles) {
        const content = await readFile(file, "utf8");
        const relFile = relative(root, file);
        for (const specifier of extractImportSpecifiers(content)) {
          if (specifier.startsWith(".")) {
            const target = resolve(join(file, ".."), specifier);
            const relToWorkspace = relative(absDir, target);
            if (relToWorkspace.startsWith("..") || relToWorkspace === "..") {
              problems.push(`${relFile}: relative import ${JSON.stringify(specifier)} escapes workspace ${relDir}`);
            }
          } else if (specifier.startsWith(SCOPE)) {
            const pkg = packageRootSpecifier(specifier);
            if (pkg === expectedName) continue;
            if (!allowedSet.has(pkg)) {
              problems.push(`${relFile}: disallowed cross-workspace import ${JSON.stringify(specifier)}`);
            } else if (!declaredNames.has(pkg)) {
              problems.push(`${relFile}: imports ${JSON.stringify(pkg)} without declaring it in ${relDir}/package.json`);
            }
          }
        }
      }
    }
  }

  // React runtime pin parity across apps.
  const distinctReact = new Set(reactVersions.values());
  if (distinctReact.size > 1) {
    const detail = [...reactVersions.entries()].map(([ws, ver]) => `${ws}=${ver}`).join(", ");
    problems.push(`Mismatched react versions across workspaces (${detail})`);
  }

  // Ensure apps/web/wrangler.jsonc run_worker_first covers every unprefixed public path.
  const webWranglerPath = join(root, "apps/web/wrangler.jsonc");
  const publicPathsFile = join(root, "apps/web/src/entry/public-paths.ts");
  if (existsSync(webWranglerPath) && existsSync(publicPathsFile)) {
    const wrangler = Bun.JSONC.parse(await readFile(webWranglerPath, "utf8"));
    const pathsModule = await import(publicPathsFile) as { publicPaths?: readonly string[] };
    const assets = isRecord(wrangler) && isRecord(wrangler.assets) ? wrangler.assets : undefined;
    const runWorkerFirst = Array.isArray(assets?.run_worker_first)
      ? assets.run_worker_first.filter((v): v is string => typeof v === "string")
      : [];
    const routeSet = new Set(runWorkerFirst);
    for (const path of pathsModule.publicPaths ?? []) {
      if (!routeSet.has(path)) {
        problems.push(`apps/web/wrangler.jsonc: assets.run_worker_first is missing public entry ${JSON.stringify(path)}`);
      }
      if (path !== "/" && !routeSet.has(`${path}/`)) {
        problems.push(`apps/web/wrangler.jsonc: assets.run_worker_first is missing trailing-slash public entry ${JSON.stringify(`${path}/`)}`);
      }
    }
  }

  return { workspaces, problems };
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const { workspaces, problems } = await checkMonorepoLayout(root);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`✗ ${problem}`);
    process.exitCode = 1;
  } else {
    console.log(`✓ Monorepo layout verified across ${workspaces.length} workspaces (${workspaces.join(", ")}).`);
  }
}
