import { createAuthClient } from "@plannearby/api-client";
import type { ApiClient } from "@plannearby/api-client";
import { accountIdSchema, authTokenPattern, contextIdSchema, idSchema, sessionBootstrapSchema, sessionRevokeRoute, sessionRevocationProofSchema } from "@plannearby/api-contract";
import type { SessionBootstrap } from "@plannearby/api-contract";
import { isUnreadableStore } from "../repository/store";
import { contextSummarySchema } from "./offline-bootstrap";
import type { SessionContextSummary } from "./offline-bootstrap";

const sessionHeader = sessionBootstrapSchema.pick({ sessionId: true, expiresAt: true, setup: true }).extend({
  accountId: accountIdSchema, activeContext: contextSummarySchema.nullable(),
});

export interface DeviceSession extends Pick<SessionBootstrap, "sessionId" | "expiresAt" | "setup"> {
  accountId: SessionBootstrap["account"]["id"];
  activeContext: SessionContextSummary | null;
}
export type ReplacedSession = { sessionId: string; proof: string };
export interface ActiveSession {
  state: "active";
  requiresUnlock: boolean;
  credential: string | null;
  proof: string | null;
  session: DeviceSession;
  /** Sign-ins this phone could not use any more when this one took their place, until the server has ended them. */
  replaced?: ReplacedSession[];
}
export type Disposition = "keep" | "discard";
export type Revocation = { mode: "native"; sessionId: string; proof: string }
  | { mode: "cookie"; sessionId: string; contextId: string | null };
export interface EndingSession {
  state: "ending";
  accountId: DeviceSession["accountId"];
  disposition: Disposition;
  persistent: boolean;
  localPending: boolean;
  revocation: Revocation | null;
  replaced?: ReplacedSession[];
}
/** `left` when the person chose it, rather than the phone losing its passcode. */
export interface SignOutProgress { intent: EndingSession; persisted: boolean; left: boolean }

const replacedSchema = sessionRevokeRoute.input.shape.body.array().optional();
function parseReplaced(value: object): { replaced?: ReplacedSession[] } {
  const replaced = replacedSchema.parse("replaced" in value ? value.replaced : undefined);
  return replaced?.length ? { replaced } : {};
}

export function parseStoredSession(raw: string, cookieSession: boolean): ActiveSession | EndingSession {
  const value: unknown = JSON.parse(raw);
  if (value && typeof value === "object" && "state" in value) {
    if (value.state === "active" && "credential" in value && "proof" in value && "session" in value) {
      const { credential, proof } = value;
      const requiresUnlock = "requiresUnlock" in value ? value.requiresUnlock : true;
      if (typeof requiresUnlock === "boolean" && (cookieSession ? credential === null && proof === null
        : typeof credential === "string" && authTokenPattern.test(credential) && sessionRevocationProofSchema.safeParse(proof).success)) {
        return { state: "active", requiresUnlock, credential: credential as string | null,
          proof: proof as string | null, session: sessionHeader.parse(value.session), ...parseReplaced(value) };
      }
    }
    if (value.state === "ending" && "accountId" in value && "disposition" in value && "persistent" in value
        && "localPending" in value && "revocation" in value && typeof value.persistent === "boolean"
        && typeof value.localPending === "boolean" && (value.disposition === "keep" || value.disposition === "discard")) {
      const revocation = value.revocation;
      const local: Omit<EndingSession, "revocation"> = { state: "ending", accountId: accountIdSchema.parse(value.accountId), disposition: value.disposition,
        persistent: value.persistent, localPending: value.localPending, ...parseReplaced(value) };
      if (revocation === null) return { ...local, revocation: null };
      if (revocation && typeof revocation === "object" && "mode" in revocation && "sessionId" in revocation) {
        if (!cookieSession && revocation.mode === "native" && "proof" in revocation) {
          const body = sessionRevokeRoute.input.shape.body.parse({ sessionId: revocation.sessionId, proof: revocation.proof });
          return { ...local, revocation: { mode: "native", ...body } };
        }
        if (cookieSession && revocation.mode === "cookie" && "contextId" in revocation) {
          return { ...local, revocation: { mode: "cookie", sessionId: idSchema.parse(revocation.sessionId),
            contextId: contextIdSchema.nullable().parse(revocation.contextId) } };
        }
      }
    }
  }
  throw new Error("Invalid saved session");
}

export function beginSignOut(record: ActiveSession, local: { disposition: Disposition; persistent: boolean } | null): SignOutProgress {
  const { sessionId, accountId, activeContext } = record.session;
  const revocation: Revocation = record.proof ? { mode: "native", sessionId, proof: record.proof }
    : { mode: "cookie", sessionId, contextId: activeContext?.contextId ?? null };
  const intent: EndingSession = { state: "ending", accountId, localPending: local !== null, disposition: local?.disposition ?? "keep",
    persistent: local?.persistent ?? record.requiresUnlock, revocation, ...(record.replaced && { replaced: record.replaced }) };
  return { intent, persisted: false, left: local !== null };
}

function without(sessions: ReplacedSession[] | undefined, { sessionId }: ReplacedSession) {
  const left = sessions?.filter((session) => session.sessionId !== sessionId);
  return left?.length ? left : undefined;
}

/** What the record that takes the place of an unusable one has to keep. A cookie session has no proof to end it with. */
export function replacedSessions({ proof, session: { sessionId }, replaced = [] }: ActiveSession): ReplacedSession[] {
  return proof ? [{ sessionId, proof }, ...replaced] : replaced;
}

/** `latest` is read again after each answer: the record may have been saved anew, or signed out, meanwhile. */
export async function revokeReplaced(latest: () => ActiveSession | null, { revoke, save, schedule }: {
  revoke: (revocation: Revocation) => Promise<boolean>; save: (record: ActiveSession) => Promise<void>;
  schedule: (work: () => Promise<void>) => Promise<void>;
}): Promise<void> {
  for (const session of latest()?.replaced ?? []) {
    if (!await revoke({ mode: "native", ...session })) continue;
    await schedule(async () => {
      const record = latest();
      if (!record?.replaced) return;
      const replaced = without(record.replaced, session);
      await save({ ...record, replaced });
      // The same object: a running check recognises its record by identity.
      record.replaced = replaced;
    });
  }
}

interface Settlement {
  save: (intent: EndingSession) => Promise<void>;
  remove: () => Promise<void>;
  finalizeLocal: (intent: EndingSession) => Promise<void>;
  revoke?: (intent: Revocation) => Promise<boolean>;
  /** Until this is called the saved sign-in could still open again. */
  durable?: () => void;
}

/** The durable marker replaces the bearer before either kind of cleanup is attempted. */
export async function settleSignOut(progress: SignOutProgress, { save, remove, finalizeLocal, revoke, durable }: Settlement): Promise<boolean> {
  const persist = async (intent: EndingSession) => { await save(intent); progress.intent = intent; progress.persisted = true; };
  if (!progress.persisted) {
    await persist(progress.intent);
    durable?.();
  }
  let localFailed = false;
  if (progress.intent.localPending) {
    try {
      // Nothing in an unreadable store can be shown, sealed or told apart, so it must not hold up the rest.
      await finalizeLocal(progress.intent).catch((error: unknown) => { if (!isUnreadableStore(error)) throw error; });
      await persist({ ...progress.intent, localPending: false });
    } catch { localFailed = true; }
  }
  const revocation = progress.intent.revocation;
  if (revocation && revoke && await revoke(revocation)) await persist({ ...progress.intent, revocation: null });
  for (const session of revoke ? progress.intent.replaced ?? [] : []) {
    if (await revoke!({ mode: "native", ...session })) await persist({ ...progress.intent, replaced: without(progress.intent.replaced, session) });
  }
  if (localFailed) throw new Error("Local sign-out cleanup could not be completed");
  if (progress.intent.revocation || progress.intent.replaced) return false;
  await remove();
  return true;
}

export async function sendRevocation(api: ApiClient, revocation: Revocation): Promise<boolean> {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 15_000);
  const auth = createAuthClient(api);
  try {
    if (revocation.mode === "native") {
      const result = await auth.revoke({ sessionId: revocation.sessionId, proof: revocation.proof }, { signal: abort.signal });
      return result.ok && result.data.ended;
    }
    const { sessionId, contextId } = revocation;
    const result = await auth.end({ expectedCookieIdentity: { sessionId, contextId }, signal: abort.signal });
    return result.ok || result.error.code === "UNAUTHENTICATED";
  } finally { clearTimeout(timeout); }
}
