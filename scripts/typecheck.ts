import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const groups = ["packages", "apps"] as const;

async function findProjects(): Promise<string[]> {
  const projects: string[] = [];
  for (const group of groups) {
    const entries = await readdir(join(root, group), { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = join(group, entry.name);
      if (await Bun.file(join(root, dir, "tsconfig.json")).exists()) {
        projects.push(dir);
      }
    }
  }
  return projects.sort();
}

const projects = await findProjects();
const started = performance.now();

const results = await Promise.all(
  projects.map(async (project) => {
    const t0 = performance.now();
    const proc = Bun.spawn(["bunx", "--no-install", "tsc", "--noEmit"], {
      cwd: join(root, project),
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { project, code, ms: Math.round(performance.now() - t0), output: `${stdout}${stderr}`.trim() };
  }),
);

let failed = false;
for (const { project, code, ms, output } of results) {
  if (code === 0) {
    console.log(`✓ ${project} (${ms}ms)`);
  } else {
    failed = true;
    console.error(`✗ ${project} (${ms}ms)`);
    if (output) console.error(output);
  }
}

console.log(`\nTypechecked ${projects.length} workspaces in ${Math.round(performance.now() - started)}ms.`);
if (failed) process.exit(1);
