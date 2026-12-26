import type { DeviceSession } from "../session";
import { accessOf, gateFor } from "./access";

type Params = Record<string, string | string[]>;
export type Place = { root: string; segments: readonly string[]; params: Readonly<Record<string, unknown>> };
type Target = { root: string; pathname: string; params: Params; accountId: string | null; until: number };

const lifetime = 30 * 60_000;
const links: Readonly<Record<string, "update" | "invite">> = { "l/[opaque]": "update", "invite/[opaque]": "invite" };
// The start, steps of another task, and pages that only make sense on top of the one that opened them.
const passing: readonly string[] = ["index", "setup", "confirm", "(sheets)", "(modals)"];

// Memory only: what someone was about to open must not reach a URL, the disk or the next start of the app.
let target: Target | null = null;

/** Null for a page nobody should be sent back to. The path is made of this app's own route names, so it cannot leave the app. */
function describe({ root, segments, params }: Place): Pick<Target, "pathname" | "params"> | null {
  if (passing.includes(root) || accessOf(root) === "public") return null;
  for (const segment of segments) {
    if (!segment.startsWith("[")) continue;
    const value = params[segment.slice(1, -1)];
    // An encoded dot segment would still climb the path.
    if (typeof value !== "string" || !value || value === "." || value === "..") return null;
  }
  const kept: Params = {};
  for (const [key, value] of Object.entries(params)) {
    if (key.startsWith("__internal") || key === "#") continue;
    if (typeof value === "string" || (Array.isArray(value) && value.every((item) => typeof item === "string"))) kept[key] = value;
  }
  return { pathname: `/${segments.join("/")}`, params: kept };
}

/** `accountId` is whose page it was, when this phone knows; `left` that they have just signed out themselves. */
export function keepTarget(place: Place, { accountId, left = false }: { accountId: string | null; left?: boolean }, now = Date.now()): void {
  if (left && !links[place.root]) {
    if (target && !links[target.root]) target = null;
    return;
  }
  const kept = describe(place);
  if (kept) target = { ...kept, root: place.root, accountId, until: now + lifetime };
}

export function keptLink(now = Date.now()): "update" | "invite" | undefined {
  return target && now < target.until ? links[target.root] : undefined;
}

export function takeTarget(session: Pick<DeviceSession, "accountId" | "setup" | "activeContext">, now = Date.now()): Pick<Target, "pathname" | "params"> | null {
  const kept = target;
  target = null;
  if (!kept || now >= kept.until) return null;
  // The server decides who may open a link, so another account may try it.
  if (!links[kept.root] && kept.accountId !== null && kept.accountId !== session.accountId) return null;
  if (gateFor(kept.root, { status: "ready", session }).state !== "open") return null;
  return { pathname: kept.pathname, params: kept.params };
}
