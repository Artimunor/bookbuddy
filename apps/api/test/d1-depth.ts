import { afterAll } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preparedStatements } from "./d1";

// Production D1 rejects expression trees deeper than 100 (SQLITE_ERROR) although its
// published limits omit it; the margin keeps builders from growing back to the edge.
const maxExpressionDepth = 95;
const tooDeep = "Expression tree is too large";
// Depth is enforced while parsing, before any name resolves, so the canary needs no
// table. It runs last: a shell that parses nothing, or a text that swallows the
// statements after it, leaves it unreported.
const canary = `SELECT 1 WHERE ${"NOT ".repeat(maxExpressionDepth * 2)}1`;
const errorLine = /^(?:Parse|Runtime) error near line (\d+)(?: of [^:]*)?: (.*)$/;

function explain(sql: string): string {
  return `EXPLAIN QUERY PLAN ${sql.replace(/^\s*EXPLAIN(\s+QUERY\s+PLAN)?\s+/i, "").replace(/;\s*$/, "")}\n;\n`;
}

function builder(stack: string): string {
  const frames = [...stack.matchAll(/(?:apps\/api\/)(src\/[^\s():]+:\d+)/g)].map((match) => match[1]!);
  return frames.find((frame) => !frame.startsWith("src/db/")) ?? frames[0] ?? "test";
}

const lead = (sql: string) => sql.replace(/\s+/g, " ").trim().slice(0, 120);

async function sqlite3(sqlite: string, db: string, file: string, script: string) {
  await Bun.write(file, script);
  const result = Bun.spawnSync([sqlite, db, `.read ${file}`], { stdout: "ignore", stderr: "pipe" });
  return { exitCode: result.exitCode, stderr: result.stderr.toString() };
}

// Planning every statement the whole run prepared takes longer than the default hook timeout.
afterAll(async () => {
  // The root test run loads this preload for every workspace; only API tests open a TestD1.
  if (preparedStatements.size === 0) return;
  const total = [...preparedStatements.values()].reduce((sum, prepared) => sum + prepared.size, 0);
  if (total === 0) throw new Error("API tests opened a test database but prepared no statement; the D1 depth check has nothing to check");
  // bun:sqlite cannot lower SQLite's run-time limits; the sqlite3 shell can.
  const sqlite = Bun.which("sqlite3");
  if (!sqlite) throw new Error("The D1 expression-depth check needs the sqlite3 shell on PATH");
  const dir = await mkdtemp(join(tmpdir(), "d1-depth-"));
  try {
    const failures: string[] = [];
    const deep: { db: string; sql: string; stack: string }[] = [];
    const script = join(dir, "check.sql");
    let group = 0;
    for (const [schema, prepared] of preparedStatements) {
      if (prepared.size === 0) continue;
      const db = join(dir, `schema-${group++}.db`);
      const load = await sqlite3(sqlite, db, script, schema);
      if (load.exitCode !== 0 || load.stderr) throw new Error(`sqlite3 could not load the test schema (exit ${load.exitCode}): ${load.stderr.slice(0, 500)}`);

      const statements = [...prepared.keys()];
      const starts: number[] = [];
      let line = 2;
      const body = [...statements, canary].map((sql) => {
        const text = explain(sql);
        starts.push(line);
        line += text.split("\n").length - 1;
        return text;
      });
      const check = await sqlite3(sqlite, db, script, `.limit expr_depth ${maxExpressionDepth}\n${body.join("")}`);
      let canarySeen = false;
      for (const output of check.stderr.split("\n")) {
        const error = errorLine.exec(output);
        if (!error) {
          // The shell echoes the failing text and a caret, indented, under each error.
          if (output.trim() && !/^\s/.test(output)) failures.push(`unexpected sqlite3 output: ${output}`);
          continue;
        }
        const index = starts.findLastIndex((start) => start <= Number(error[1]));
        if (index === statements.length) {
          if (error[2]!.includes(tooDeep)) canarySeen = true;
          else failures.push(`the depth canary failed otherwise: ${error[2]}`);
          continue;
        }
        const sql = statements[index]!;
        const stack = prepared.get(sql)!;
        if (error[2]!.includes(tooDeep)) deep.push({ db, sql, stack });
        else failures.push(`${error[2]} at ${builder(stack)}: ${lead(sql)}`);
      }
      if (!canarySeen) failures.push(`the depth canary was not reported (sqlite3 exit ${check.exitCode}); the statements were not all checked`);
    }

    const report: { depth: number; text: string }[] = [];
    for (const { db, sql, stack } of deep) {
      const deeperThan = async (depth: number) =>
        (await sqlite3(sqlite, db, script, `.limit expr_depth ${depth}\n${explain(sql)}`)).stderr.includes(tooDeep);
      let low = maxExpressionDepth, high = maxExpressionDepth * 2;
      while (await deeperThan(high)) [low, high] = [high, high * 2];
      while (high - low > 1) {
        const mid = (low + high) >> 1;
        if (await deeperThan(mid)) low = mid;
        else high = mid;
      }
      report.push({ depth: high, text: `depth ${high} at ${builder(stack)}: ${lead(sql)}` });
    }
    report.sort((a, b) => b.depth - a.depth);
    const problems = [
      ...(report.length ? [`${report.length} D1 statement(s) exceed expression depth ${maxExpressionDepth}:`, ...report.map(({ text }) => text)] : []),
      ...failures,
    ];
    if (problems.length) throw new RangeError(problems.join("\n"));
    console.log(`D1 depth check: ${total} statements on ${group} schema(s) within depth ${maxExpressionDepth}; canary rejected`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, { timeout: 10_000 });
