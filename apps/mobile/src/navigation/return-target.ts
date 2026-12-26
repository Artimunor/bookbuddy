import { idSchema } from "@plannearby/api-contract";
import type { DeviceSession } from "../session";
import { accessOf, gateFor } from "./access";

type Params = Record<string, string>;
export type Place = { root: string; segments: readonly string[]; params: Readonly<Record<string, unknown>> };
type Target = { root: string; pathname: string; params: Params; accountId: string | null; until: number };

const lifetime = 30 * 60_000;
const links: Readonly<Record<string, "update" | "invite">> = { "l/[opaque]": "update", "invite/[opaque]": "invite" };
// The start, steps of another task, and pages that only make sense on top of the one that opened them.
const passing: readonly string[] = ["index", "(signed-out)", "setup", "confirm", "(sheets)", "(modals)"];

// Memory only: what someone was about to open must not reach a URL, the disk or the next start of the app.
let target: Target | null = null;

const sessionQuery = ["slotId"];
const shiftQuery = ["assignmentId"];
/** What a page needs besides its path to show the same record again. A link from outside may carry anything else. */
const queries: Readonly<Record<string, readonly string[]>> = {
  "c/jobs/[jobId]": ["view", "visit"], "c/jobs/[jobId]/windows": ["visitId"], "c/jobs/[jobId]/cancel": ["visitId"],
  "c/sessions/[listingId]/hold": ["move"],
  "f/jobs/[jobId]": ["visit"], "f/jobs/[jobId]/quote": ["versionId"], "f/jobs/[jobId]/change": ["versionId"], "f/jobs/[jobId]/assign": ["shiftId"],
  "f/jobs/[jobId]/site-log": ["visitId", "shiftId"], "f/jobs/[jobId]/share": ["visitId", "shiftId"], "f/crew/[memberId]": ["shiftId", "jobId"],
  "p/(tabs)/jobs": ["jobId", "reviewKind", "reviewVersionId"], "p/people/edit": ["kind", "id"],
  "f/sessions/[id]/roster": sessionQuery, "p/sessions/[id]/roster": sessionQuery, "p/sessions/[id]/editor": [...sessionQuery, "mode"],
  "safety/[instructionId]": ["versionId", "assignmentId"], "w/offers/[offerId]": ["gapId", "sessionHost", "listingId", "slotId"],
  "w/shifts/[shiftId]": shiftQuery, "w/shifts/[shiftId]/attendance": shiftQuery, "w/shifts/[shiftId]/briefing": shiftQuery,
};
// These change or complete a draft as soon as they open.
const acting: readonly string[] = ["c/request/place", "c/request/review", "c/sessions/[listingId]/book"];
export const rememberedRoutes = [...Object.keys(queries), ...acting];

/** Null for a page nobody should be sent back to. The path is made of this app's own route names, so it cannot leave the app. */
function describe({ segments, params }: Place): Pick<Target, "pathname" | "params"> | null {
  const route = segments.join("/");
  if (acting.includes(route)) return null;
  const kept: Params = {};
  for (const segment of segments) {
    if (!segment.startsWith("[")) continue;
    const name = segment.slice(1, -1);
    const value = idSchema.safeParse(params[name]);
    if (!value.success) return null;
    kept[name] = value.data;
  }
  for (const name of queries[route] ?? []) {
    const value = idSchema.safeParse(params[name]);
    if (value.success) kept[name] = value.data;
  }
  return { pathname: `/${route}`, params: kept };
}

/** `accountId` is whose page it was, when this phone knows. `linksOnly` after someone signed out themselves, or when the owner cannot be known. */
export function keepTarget(place: Place, { accountId, linksOnly = false }: { accountId: string | null; linksOnly?: boolean }, now = Date.now()): void {
  if (linksOnly && !links[place.root]) {
    if (target && !links[target.root]) target = null;
    return;
  }
  if (passing.includes(place.root) || accessOf(place.root) === "public") return;
  const kept = describe(place);
  target = kept && { ...kept, root: place.root, accountId, until: now + lifetime };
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
