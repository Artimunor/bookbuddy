import type { DeviceSession } from "../session";
import type { SessionStatus } from "../session/lifecycle";

export const roleRoots = { customer: "/c/now", foreman: "/f/now", worker: "/w/now", provider_admin: "/p/now" } as const;
type Role = keyof typeof roleRoots;
export type Access = "public" | "sign_in" | "session" | "context" | Role;

/** By the name of a route in the root stack; the routes nested in it follow. A route missing here needs a role. */
export const routeAccess: Readonly<Record<string, Access>> = {
  "(signed-out)": "sign_in", market: "public", help: "public", display: "public",
  index: "session", setup: "session", "invite/[opaque]": "session", "l/[opaque]": "session", you: "session",
  confirm: "session", "live-privacy": "session", "delete-history": "session", "saved-locations": "session", "(sheets)": "session",
  c: "customer", f: "foreman", w: "worker", p: "provider_admin",
};

export const accessOf = (root: string): Access => (Object.hasOwn(routeAccess, root) ? routeAccess[root] : undefined) ?? "context";

type AccessSession = Pick<DeviceSession, "setup" | "activeContext">;

export type Landing = "/" | "/setup" | (typeof roleRoots)[Role] | "/switch-role" | "/help";

export function landing(session: AccessSession, contexts: readonly unknown[] = []): Landing {
  if (session.setup === "required") return "/setup";
  if (session.activeContext) return roleRoots[session.activeContext.role];
  return contexts.length ? "/switch-role" : "/help";
}

export type Gate =
  | { state: "open" }
  /** The page stays mounted under a cover, so that its place in the navigation survives. */
  | { state: "covered" }
  | { state: "signed_out" }
  | { state: "redirect"; to: Landing }
  | { state: Exclude<SessionStatus, "ready" | "unlocking"> };

export function gateFor(root: string, { status, session, contexts }: {
  status: SessionStatus; session: AccessSession | null; contexts?: readonly unknown[];
}): Gate {
  const access = accessOf(root);
  if (access === "public") return { state: "open" };
  if (access === "sign_in") {
    // A saved sign-in that may still open comes first: the start says what is wrong with it. A new one is for when it is of no use.
    if (session || status === "ready" || status === "storage_error") return { state: "open" };
    return status === "loading" || status === "unlocking" ? { state: "loading" } : { state: "redirect", to: "/" };
  }
  if (!session) {
    if (status === "ready") return { state: "signed_out" };
    return { state: status === "unlocking" ? "covered" : status };
  }
  if (access === "session") return { state: "open" };
  const role = session.activeContext?.role;
  return role && (access === "context" || access === role) ? { state: "open" } : { state: "redirect", to: landing(session, contexts) };
}
