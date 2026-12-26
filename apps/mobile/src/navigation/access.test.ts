import { expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { DeviceSession } from "../session";
import type { SessionStatus } from "../session/lifecycle";
import { accessOf, gateFor, landing, roleRoots, routeAccess } from "./access";

const app = join(import.meta.dir, "../app");
type Role = keyof typeof roleRoots;
const roles = Object.keys(roleRoots) as Role[];
const signedIn = (role: Role | null, setup: DeviceSession["setup"] = "complete") =>
  ({ setup, activeContext: role && { role } }) as Pick<DeviceSession, "setup" | "activeContext">;
const gate = (root: string, session: ReturnType<typeof signedIn> | null, status: SessionStatus = "ready", contexts: readonly unknown[] = []) =>
  gateFor(root, { status, session, contexts });
/** The name in the root stack that serves a path. */
const rootOf = (path: string) => {
  const [first] = path.slice(1).split("/");
  return first === "switch-role" ? "(sheets)" : first || "index";
};

test("every listed route exists, and one that is not listed needs a role", () => {
  for (const root of Object.keys(routeAccess)) expect([root, existsSync(join(app, root)) || existsSync(join(app, `${root}.tsx`))]).toEqual([root, true]);
  expect(accessOf("added-later")).toBe("context");
  expect(accessOf("toString")).toBe("context");
  expect(gate("added-later", null)).toEqual({ state: "signed_out" });
  expect(gate("added-later", signedIn(null))).toEqual({ state: "redirect", to: "/help" });
});

test("only the pages that work without an account are open to everyone", () => {
  const names = readdirSync(app).filter((name) => !name.startsWith("_layout")).map((name) => name.replace(/\.tsx$/, ""));
  expect(names.filter((name) => accessOf(name) === "public").sort()).toEqual(["display", "help", "market"]);
  expect(readdirSync(join(app, "(signed-out)")).sort()).toEqual(["_layout.tsx", "sign-in.tsx", "verify.tsx", "welcome.tsx"]);
});

test("without a session only a settled answer counts as signed out", () => {
  for (const root of ["f", "threads/[threadId]", "you", "index", "l/[opaque]"]) {
    expect(gate(root, null, "ready")).toEqual({ state: "signed_out" });
    expect(gate(root, null, "unlocking")).toEqual({ state: "covered" });
    for (const status of ["loading", "locked", "unconfirmed", "storage_error", "sign_out_failed"] as const) expect(gate(root, null, status)).toEqual({ state: status });
  }
  for (const status of ["loading", "unlocking", "locked", "unconfirmed", "storage_error", "ready"] as const) {
    expect(gate("help", null, status)).toEqual({ state: "open" });
  }
});

test("a new sign-in is offered only where no saved one can still open, without going round in circles", () => {
  for (const status of ["ready", "storage_error"] as const) expect(gate("(signed-out)", null, status)).toEqual({ state: "open" });
  for (const status of ["loading", "unlocking"] as const) expect(gate("(signed-out)", null, status)).toEqual({ state: "loading" });
  for (const status of ["locked", "unconfirmed", "sign_out_failed"] as const) {
    expect(gate("(signed-out)", null, status)).toEqual({ state: "redirect", to: "/" });
    expect(gate(rootOf("/"), null, status)).toEqual({ state: status });
  }
  expect(gate("(signed-out)", signedIn("worker"))).toEqual({ state: "open" });
});

test("a role opens its own section and is sent home from the others", () => {
  const section = { customer: "c", foreman: "f", worker: "w", provider_admin: "p" } as const;
  for (const mine of roles) for (const other of roles) {
    expect(gate(section[other], signedIn(mine))).toEqual(mine === other ? { state: "open" } : { state: "redirect", to: roleRoots[mine] });
  }
  expect(gate("notifications", signedIn("worker"))).toEqual({ state: "open" });
});

test("no redirect leads to a page that redirects again", () => {
  for (const setup of ["complete", "required"] as const) for (const role of [...roles, null]) for (const contexts of [[], [{}]]) {
    const session = signedIn(role, setup);
    expect(gate(rootOf(landing(session, contexts)), session, "ready", contexts)).toEqual({ state: "open" });
  }
  expect(landing(signedIn("customer", "required"))).toBe("/setup");
  expect(landing(signedIn(null), [{}])).toBe("/switch-role");
});
