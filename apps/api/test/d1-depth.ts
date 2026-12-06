import { afterAll } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preparedStatements } from "./d1";

// Production D1 rejects expression trees deeper than 100 (SQLITE_ERROR) although its
// published limits omit it; the margin keeps builders from growing back to the edge.
const maxExpressionDepth = 95;
const tooDeep = "Expression tree is too large";

function explain(sql: string): string {
  return `EXPLAIN QUERY PLAN ${sql.replace(/^\s*EXPLAIN(\s+QUERY\s+PLAN)?\s+/i, "").replace(/;\s*$/, "")}\n;\n`;
}

function builder(stack: string): string {
  const frames = [...stack.matchAll(/(?:apps\/api\/)(src\/[^\s():]+:\d+)/g)].map((match) => match[1]!);
  return frames.find((frame) => !frame.startsWith("src/db/")) ?? frames[0] ?? "test";
}

async function sqlite3(sqlite: string, db: string, file: string, script: string): Promise<string> {
  await Bun.write(file, script);
  const result = Bun.spawnSync([sqlite, db, `.read ${file}`], { stdout: "ignore", stderr: "pipe" });
  return result.stderr.toString();
}

afterAll(async () => {
  if (preparedStatements.size === 0) return;
  // bun:sqlite cannot lower SQLite's run-time limits; the sqlite3 shell can.
  const sqlite = Bun.which("sqlite3");
  if (!sqlite) throw new Error("The D1 expression-depth check needs the sqlite3 shell on PATH");
  const dir = await mkdtemp(join(tmpdir(), "d1-depth-"));
  try {
    const migrations = new URL("../migrations/", import.meta.url);
    const names = (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort();
    const schema = await Promise.all(names.map((name) => Bun.file(new URL(name, migrations)).text()));
    const db = join(dir, "schema.db");
    const script = join(dir, "check.sql");
    const head = `${schema.join("\n;\n")}\n;\n.limit expr_depth ${maxExpressionDepth}\n`;
    const statements = [...preparedStatements.keys()];
    const starts: number[] = [];
    let line = head.split("\n").length;
    const body = statements.map((sql) => {
      const text = explain(sql);
      starts.push(line);
      line += text.split("\n").length - 1;
      return text;
    });
    const failing = new Set<string>();
    for (const error of (await sqlite3(sqlite, db, script, head + body.join(""))).split("\n")) {
      const at = /line (\d+)/.exec(error);
      if (!at || !error.includes(tooDeep)) continue;
      const index = starts.findLastIndex((start) => start <= Number(at[1]));
      failing.add(statements[index]!);
    }
    if (failing.size === 0) return;

    const deeperThan = async (depth: number, sql: string) =>
      (await sqlite3(sqlite, db, script, `.limit expr_depth ${depth}\n${explain(sql)}`)).includes(tooDeep);
    const report: { depth: number; text: string }[] = [];
    for (const sql of failing) {
      let low = maxExpressionDepth, high = maxExpressionDepth * 2;
      while (await deeperThan(high, sql)) [low, high] = [high, high * 2];
      while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (await deeperThan(mid, sql)) low = mid;
        else high = mid;
      }
      report.push({ depth: high, text: `depth ${high} at ${builder(preparedStatements.get(sql)!)}: ${sql.replace(/\s+/g, " ").trim().slice(0, 120)}` });
    }
    report.sort((a, b) => b.depth - a.depth);
    throw new RangeError(`${report.length} D1 statement(s) exceed expression depth ${maxExpressionDepth}:\n${report.map(({ text }) => text).join("\n")}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
