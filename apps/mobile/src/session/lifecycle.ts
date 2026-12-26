import type { SessionBootstrap } from "@plannearby/api-contract";
import type { RepositoryOpening } from "../repository/open-policy";
import type { DevicePreferences, MobileRepository } from "../repository/repository";
import type { OfflineBootstrap } from "./offline-bootstrap";
import { beginSignOut } from "./sign-out";
import type { ActiveSession, DeviceSession, SignOutProgress } from "./sign-out";

/**
 * Only `ready` says who is signed in, or that nobody is. In every other state a saved sign-in may exist that cannot be
 * used now, so none of them may be treated as signed out.
 */
export type SessionStatus = "loading" | "unlocking" | "locked" | "unconfirmed" | "storage_error" | "sign_out_failed" | "ready";

/** Whose saved sign-in stopped being usable here; `left` when they signed out themselves. */
export interface EndedSession {
  accountId: DeviceSession["accountId"];
  left: boolean;
}

export interface SessionView {
  session: DeviceSession | null;
  bootstrap: SessionBootstrap | null;
  offlineBootstrap: OfflineBootstrap | null;
  preferences: DevicePreferences | null;
}

export function sessionView(session: DeviceSession | null, bootstrap: SessionBootstrap | null = null,
  offlineBootstrap: OfflineBootstrap | null = null): SessionView {
  return { session, bootstrap, offlineBootstrap, preferences: bootstrap?.preferences ?? offlineBootstrap?.preferences ?? null };
}

export async function readUnlockedSession(record: ActiveSession,
  open: (requiresUnlock: boolean) => Promise<RepositoryOpening<Pick<MobileRepository, "getOfflineBootstrap">>>,
  now = Date.now): Promise<{ record: ActiveSession; cached: OfflineBootstrap | null } | { ending: SignOutProgress } | "locked" | "expired"> {
  const opened = await open(record.requiresUnlock);
  // Enrollment loss does not authorize opening the protected store for cleanup.
  if (opened.status === "unavailable") return { ending: beginSignOut(record, null) };
  if (opened.status !== "open") return "locked";
  if (record.session.expiresAt <= now()) return "expired";
  const { accountId, sessionId, activeContext } = record.session;
  const cached = activeContext && await opened.repository.getOfflineBootstrap(accountId, sessionId, activeContext.contextId);
  if (record.session.expiresAt <= now()) return "expired";
  return { record, cached: cached && cached.activeContext.role === activeContext?.role ? cached : null };
}

const backgroundLimit = 5 * 60_000;

export function watchBackgroundLock(relock: () => void, now = Date.now) {
  let since: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const dispose = () => { clearTimeout(timer); timer = undefined; since = undefined; };
  return {
    background() {
      if (since !== undefined) return;
      since = now();
      timer = setTimeout(() => { timer = undefined; relock(); }, backgroundLimit);
    },
    foreground() {
      // A suspended process may not have run the timer yet.
      const elapsed = since === undefined ? 0 : now() - since;
      if (timer !== undefined && (elapsed < 0 || elapsed >= backgroundLimit)) relock();
      dispose();
    },
    dispose,
  };
}
