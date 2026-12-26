import { createAuthClient, sync } from "@plannearby/api-client";
import { authTokenPattern, sessionRevocationProofSchema } from "@plannearby/api-contract";
import type { SessionBootstrap } from "@plannearby/api-contract";
import { createMobileTranslator } from "@plannearby/i18n/mobile";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AppState } from "react-native";
import { useApiAccess } from "../api/provider";
import { serialize } from "../repository/executor";
import { RepositoryProvider } from "../repository/hooks";
import { lockMobileRepository, openMobileRepository, openSignOutRepository, removeStagedFiles, startNextStore } from "../repository/open";
import type { RepositoryOpening } from "../repository/open-policy";
import type { MobileRepository, PendingWork, ScopedRepository } from "../repository/repository";
import { openForSignIn } from "../repository/store";
import { SyncProvider } from "../sync/provider";
import { SyncRunner } from "../sync/runner";
import { disablePushForSignedOutAccount, lockPushForSignedOutAccount } from "../system/push";
import { cardRemovalReporter, cardScope } from "../system/status-cards/controller";
import { trips } from "../system/trip/runtime";
import { acceptOnce, readUnlockedSession, sessionFence, sessionView, watchBackgroundLock } from "./lifecycle";
import type { AcceptBootstrap, EndedSession, SessionStatus, SessionView } from "./lifecycle";
import { contextSummarySchema, offlineWindow, projectOfflineBootstrap } from "./offline-bootstrap";
import { beginSignOut, parseStoredSession, replacedSessions, revokeReplaced, sendRevocation, settleSignOut } from "./sign-out";
import type { ActiveSession, Disposition, SignOutProgress } from "./sign-out";
import { sessionStorage } from "./storage";

interface SessionState extends SessionView {
  status: SessionStatus;
  ended: EndedSession | null;
}
export interface SessionAccess extends SessionState {
  /** Call it before the request whose answer it is to save: anything that ends or changes the sign-in meanwhile refuses that answer. */
  expectBootstrap: (signal?: AbortSignal) => AcceptBootstrap;
  /** One more attempt at whatever keeps the saved sign-in from being used or confirmed. */
  retry: () => void;
  inspectPendingWork: () => Promise<PendingWork>;
  persistentWork: boolean;
  signOut: (disposition: Disposition) => Promise<void>;
}
const noSession = sessionView(null);
const initialState: SessionState = { ...noSession, status: "loading", ended: null };
const SessionContext = createContext<SessionAccess | null>(null);
const tripStopLimit = 5_000;
const checkLimit = 15_000;
const inForeground = () => AppState.currentState !== "background" && AppState.currentState !== "inactive";

export function SessionProvider({ children }: { children: ReactNode }) {
  const { bindSession, client, connection, cookieSession, getConnection, locale } = useApiAccess();
  const [state, setState] = useState<SessionState>(initialState);
  const shown = useRef(state);
  const mounted = useRef(false);
  const [scope, setScope] = useState<ScopedRepository | null>(null);
  const [viewGeneration, setViewGeneration] = useState(0);
  const [schedule] = useState(serialize);
  const [fence] = useState(sessionFence);
  const repo = useRef<MobileRepository | null>(null);
  const activeScope = useRef<ScopedRepository | null>(null);
  const scopeSessionId = useRef<string | null>(null);
  const current = useRef<ActiveSession | null>(null);
  const locked = useRef<ActiveSession | null>(null);
  // The saved record may predate the protected store that has since been locked.
  const relocked = useRef(false);
  const confirmed = useRef(false);
  // Read, but of no use: kept so that a new sign-in can end it on the server.
  const unusable = useRef<ActiveSession | null>(null);
  const retiring = useRef(false);
  const ending = useRef<SignOutProgress | null>(null);
  const endingFlight = useRef<Promise<void> | null>(null);
  const leaving = useRef<Promise<void> | null>(null);
  const restoreFlight = useRef<Promise<void> | null>(null);
  const restoreAbort = useRef<AbortController | null>(null);
  const epoch = useRef(0);
  const liveClient = useRef(client);
  const promptLocale = useRef(locale);
  useEffect(() => { liveClient.current = client; promptLocale.current = locale; }, [client, locale]);
  const [runner] = useState(() => new SyncRunner((request, signal) => {
    const api = liveClient.current;
    return api ? sync(api, request, { signal }) : Promise.resolve({ ok: false, error: { code: "REQUEST_SETUP_FAILED", delivery: "not_sent" } });
  }));

  const repository = useCallback(async (requiresUnlock = false): Promise<RepositoryOpening<MobileRepository>> => {
    if (repo.current && (!requiresUnlock || repo.current.persistentAuthoring)) return { status: "open", repository: repo.current };
    const prompt = createMobileTranslator(promptLocale.current).t("mobile.you.unlockOfflineWork");
    const opened = await openMobileRepository(prompt, requiresUnlock);
    if (opened.status === "open") repo.current = opened.repository;
    return opened;
  }, []);

  const closeScope = useCallback(() => {
    const previous = activeScope.current;
    if (!previous) return;
    activeScope.current = null;
    scopeSessionId.current = null;
    previous.close();
    runner.cancel(previous);
    setScope(null);
  }, [runner]);

  const adopt = useCallback((record: ActiveSession | null, view: SessionView, status: SessionStatus = "ready", ended: EndedSession | null = null) => {
    const { session, preferences } = view;
    const context = session?.activeContext;
    if (scopeSessionId.current !== (session?.sessionId ?? null) || activeScope.current?.scope.accountId !== session?.accountId ||
        activeScope.current?.scope.contextId !== context?.contextId) {
      closeScope();
      if (repo.current && session && context) {
        const card = cardScope(session);
        const opened = repo.current.openScope({ accountId: session.accountId, contextId: context.contextId }, context.role,
          card ? cardRemovalReporter(card.key) : undefined);
        activeScope.current = opened;
        scopeSessionId.current = session.sessionId;
        setScope(opened);
      }
    }
    bindSession(session ? record?.credential ?? null : null, session?.sessionId ?? null, preferences?.uiLocale ?? null, context?.contextId ?? null);
    shown.current = { ...view, status, ended };
    setState(shown.current);
  }, [bindSession, closeScope]);

  const end = useCallback((accountId: EndedSession["accountId"], left = false) => {
    fence.advance();
    current.current = null;
    confirmed.current = false;
    adopt(null, noSession, "ready", { accountId, left });
  }, [adopt, fence]);
  // Best effort: an expired record is refused at the next start as well.
  const forgetExpired = useCallback(() => { void schedule(sessionStorage.remove).catch(() => undefined); }, [schedule]);

  const restoreStored = useCallback(async (stored: ActiveSession, live: () => boolean) => {
    const { accountId, expiresAt } = stored.session;
    const restored = expiresAt <= Date.now() ? "expired"
      : await readUnlockedSession(stored, requiresUnlock => repository(requiresUnlock || relocked.current));
    if (!live()) return;
    if (restored === "locked") {
      adopt(null, noSession, "locked");
      return;
    }
    if (restored === "expired") {
      end(accountId);
      forgetExpired();
      return;
    }
    if ("ending" in restored) {
      // Settlement resumes after this serialized restore, including while offline.
      ending.current = restored.ending;
      fence.advance();
      lockPushForSignedOutAccount(accountId);
      // This sign-out waits for nobody: a removal that has begun goes on by itself.
      void trips.stop();
      trips.forget();
      adopt(null, noSession, "loading");
      return;
    }
    const { record, cached } = restored;
    current.current = record;
    if (cached) adopt(record, sessionView({ ...record.session, activeContext: cached.activeContext }, null, cached));
    else adopt(null, noSession, "loading");
  }, [adopt, end, fence, forgetExpired, repository]);

  const retireReplaced = useCallback(() => {
    const api = liveClient.current;
    if (retiring.current || !confirmed.current || !current.current?.replaced || !api || !inForeground() || getConnection().offline) return;
    retiring.current = true;
    void revokeReplaced(() => current.current, {
      revoke: (revocation) => sendRevocation(api, revocation), save: (record) => sessionStorage.save(JSON.stringify(record)), schedule,
    }).catch(() => undefined).finally(() => { retiring.current = false; });
  }, [getConnection, schedule]);

  const applyBootstrap = useCallback(async (bootstrap: SessionBootstrap, generation: number, live: () => boolean, credential?: string): Promise<boolean> => {
    if (!live()) return false;
    if (ending.current || epoch.current !== generation) throw new Error("The local session is locked");
    const { account, activeContext, sessionId, setup, expiresAt, revocationProof, ...fields } = bootstrap;
    const previous = current.current;
    if (previous && previous.session.accountId !== account.id) throw new Error("Sign out before changing accounts");
    const sameSession = previous?.session.sessionId === sessionId;
    if (!sameSession && !cookieSession && credential === undefined) throw new Error("The session changed");
    const token = cookieSession ? null : credential ?? (sameSession ? previous.credential : null);
    const proof = cookieSession ? null : revocationProof ?? (sameSession ? previous.proof : null);
    const valid = cookieSession ? credential === undefined : token !== null && authTokenPattern.test(token)
      && sessionRevocationProofSchema.safeParse(proof).success;
    if (!valid || expiresAt <= Date.now()) throw new Error("A valid session for this transport is required");
    const offlineBootstrap = projectOfflineBootstrap(bootstrap, Date.now());
    const db = await openForSignIn(async () => {
      const opened = await repository(sameSession && previous.requiresUnlock);
      if (opened.status !== "open" || ending.current || epoch.current !== generation) throw new Error("The local session is locked");
      if (offlineBootstrap && live()) await opened.repository.saveOfflineBootstrap(account.id, offlineBootstrap);
      return opened.repository;
    }, async () => { await startNextStore(); repo.current = null; }, !previous && credential !== undefined);
    if (!live()) return false;
    if (ending.current || epoch.current !== generation) throw new Error("The local session is locked");
    const session = { accountId: account.id, sessionId, setup, expiresAt, activeContext };
    const left = previous ? null : unusable.current;
    const replaced = left ? replacedSessions(left) : previous?.replaced;
    const record: ActiveSession = { state: "active", requiresUnlock: db.persistentAuthoring, credential: token, proof,
      session: { ...session, activeContext: activeContext && contextSummarySchema.parse(activeContext) }, ...(replaced?.length && { replaced }) };
    const sameRole = sameSession && previous.session.activeContext?.contextId === activeContext?.contextId;
    // A trip belongs to the role that started it; under another one the server refuses its positions.
    if (sameSession && !sameRole) void trips.stop();
    const encoded = JSON.stringify(record);
    if (encoded !== JSON.stringify(previous)) await sessionStorage.save(encoded);
    // The marker of a sign-out that began during the save replaces it next.
    if (ending.current) return false;
    if (epoch.current !== generation) throw new Error("The local session is locked");
    if (!sameRole) fence.advance();
    unusable.current = null;
    if (left) void disablePushForSignedOutAccount(left.session.accountId).catch(() => undefined);
    current.current = record;
    locked.current = null;
    relocked.current = false;
    confirmed.current = true;
    adopt(record, sessionView(session, { ...fields, account, activeContext, sessionId, setup, expiresAt }, offlineBootstrap));
    retireReplaced();
    return true;
  }, [adopt, cookieSession, fence, repository, retireReplaced]);

  const expectBootstrap = useCallback((signal?: AbortSignal): AcceptBootstrap => {
    const live = fence.expect(signal);
    return acceptOnce((bootstrap, credential) => {
      const generation = epoch.current;
      return schedule(() => applyBootstrap(bootstrap, generation, live, credential));
    }, (revocation) => {
      const api = liveClient.current;
      if (api) void sendRevocation(api, revocation).catch(() => undefined);
    });
  }, [applyBootstrap, fence, schedule]);

  const advanceEnding = useCallback(() => {
    const progress = ending.current;
    if (!progress) return Promise.resolve();
    if (endingFlight.current) return endingFlight.current;
    if (!progress.persisted) adopt(null, noSession, "loading");
    const flight = schedule(async () => {
      const api = liveClient.current;
      const settled = await settleSignOut(progress, {
        save: (intent) => sessionStorage.save(JSON.stringify(intent)), remove: sessionStorage.remove,
        finalizeLocal: async ({ accountId, disposition, persistent }) => {
          await disablePushForSignedOutAccount(accountId);
          const db = await openSignOutRepository(persistent);
          if (disposition === "keep") await db.sealAccount(accountId);
          else await db.wipeAccount(accountId, removeStagedFiles);
        },
        revoke: api ? async (revocation) => {
          if (!inForeground() || getConnection().offline) return false;
          return sendRevocation(api, revocation);
        } : undefined,
        durable: () => end(progress.intent.accountId, progress.left),
      });
      if (settled) ending.current = null;
    }).catch(() => {
      // Once saved, the person is signed out; the next return to the app or to the network settles the rest.
      if (!progress.persisted) adopt(null, noSession, "sign_out_failed");
    })
      .finally(() => { endingFlight.current = null; });
    endingFlight.current = flight;
    return flight;
  }, [adopt, end, getConnection, schedule]);

  const refreshSession = useCallback(() => {
    if (restoreFlight.current) return restoreFlight.current;
    const abort = new AbortController();
    restoreAbort.current = abort;
    // Work opened from this phone's own data stays open while the check runs and when it fails.
    const report = (status: "loading" | "unconfirmed") => { if (!activeScope.current) adopt(null, noSession, status); };
    const flight = Promise.resolve().then(async () => {
      const record = current.current;
      const api = liveClient.current;
      if (!record || confirmed.current || ending.current) return;
      const generation = epoch.current;
      const live = fence.expect();
      const { sessionId, accountId, activeContext, expiresAt } = record.session;
      if (expiresAt <= Date.now()) {
        end(accountId);
        forgetExpired();
        return;
      }
      if (!inForeground()) return;
      if (!api || getConnection().offline) { report("unconfirmed"); return; }
      report("loading");
      bindSession(record.credential, sessionId, null, activeContext?.contextId ?? null);
      // Its own signal: an aborted `abort` means that the outcome no longer matters.
      const request = new AbortController();
      const stop = () => request.abort();
      abort.signal.addEventListener("abort", stop);
      const limit = setTimeout(stop, checkLimit);
      const result = await createAuthClient(api).getSession({ signal: request.signal }).finally(() => clearTimeout(limit));
      await schedule(async () => {
        if (abort.signal.aborted || epoch.current !== generation || current.current !== record) return;
        if (result.ok && result.data.sessionId === sessionId && result.data.account.id === accountId) {
          await applyBootstrap(result.data, generation, live);
          return;
        }
        if (result.ok || result.error.code === "UNAUTHENTICATED" || result.error.code === "NOT_FOUND") {
          end(accountId);
          await sessionStorage.remove().catch(() => undefined);
          await repo.current?.sealAccount(accountId);
        } else if (result.error.code === "INVALID_RESPONSE" && result.error.status < 300 && !activeScope.current) {
          // Asking again cannot help this version of the app, so it ends where a new sign-in is offered.
          current.current = null;
          unusable.current = record;
          adopt(null, noSession, "storage_error", { accountId, left: false });
        } else report("unconfirmed");
      });
    }).catch(() => { if (!abort.signal.aborted && !ending.current && current.current) report("unconfirmed"); })
      .finally(() => {
        if (restoreAbort.current === abort) {
          restoreFlight.current = null;
          restoreAbort.current = null;
        }
      });
    restoreFlight.current = flight;
    return flight;
  }, [adopt, applyBootstrap, bindSession, end, fence, forgetExpired, getConnection, schedule]);

  const resume = useCallback(() => {
    if (ending.current) void advanceEnding();
    else if (current.current && !confirmed.current) void refreshSession();
    else retireReplaced();
  }, [advanceEnding, refreshSession, retireReplaced]);

  /** Reads and opens a saved sign-in. `load` runs in turn with every other use of the store. */
  const restore = useCallback((load: () => Promise<ActiveSession | null>, valid: () => boolean) => {
    void schedule(async () => {
      if (!valid()) return;
      let stored: ActiveSession | null = null;
      try {
        stored = await load();
        if (stored && valid()) await restoreStored(stored, valid);
      } catch {
        if (!valid()) return;
        current.current = null;
        unusable.current = stored;
        adopt(null, noSession, "storage_error", stored && { accountId: stored.session.accountId, left: false });
      }
    }).then(() => { if (mounted.current) resume(); });
  }, [adopt, restoreStored, resume, schedule]);

  const restoreSaved = useCallback(() => {
    const generation = epoch.current;
    const valid = () => mounted.current && !ending.current && epoch.current === generation && shown.current.status === "loading";
    unusable.current = null;
    adopt(null, noSession, "loading");
    restore(async () => {
      const raw = await sessionStorage.read();
      const stored = raw === null ? null : parseStoredSession(raw, cookieSession);
      if (stored?.state === "active") return stored;
      if (!valid()) return null;
      if (stored) {
        ending.current = { intent: stored, persisted: true, left: true };
        lockPushForSignedOutAccount(stored.accountId);
        end(stored.accountId, true);
      } else adopt(null, noSession);
      return null;
    }, valid);
  }, [adopt, cookieSession, end, restore]);

  const retry = useCallback(() => {
    const { status } = shown.current;
    if (status === "locked" || status === "storage_error") restoreSaved();
    else resume();
  }, [restoreSaved, resume]);

  useEffect(() => {
    mounted.current = true;
    restoreSaved();
    return () => { mounted.current = false; epoch.current++; closeScope(); };
  }, [closeScope, restoreSaved]);

  useEffect(() => {
    if (!connection.offline && inForeground()) resume();
  }, [connection.offline, resume]);
  useEffect(() => {
    let live = true;
    const lock = watchBackgroundLock(() => {
      lockMobileRepository();
      if (!repo.current?.persistentAuthoring) return;
      repo.current = null;
      if (ending.current) return;
      const record = current.current;
      relocked.current = true;
      epoch.current++;
      restoreAbort.current?.abort();
      restoreAbort.current = null;
      restoreFlight.current = null;
      if (!record) {
        // The lock has just cut off a restore that was still opening the store.
        if (shown.current.status === "loading") adopt(null, noSession, "locked");
        return;
      }
      locked.current = record;
      current.current = null;
      confirmed.current = false;
      // Without a page on screen there is no place in the navigation to hold on to.
      adopt(null, noSession, shown.current.session ? "unlocking" : "loading");
      setViewGeneration((value) => value + 1);
    });
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "background") lock.background();
      if (next !== "active") return;
      lock.foreground();
      const stored = locked.current;
      if (!stored) { resume(); return; }
      // Try only once per foreground entry. A cancelled prompt cannot
      // be retried by reconnects or rebind the saved bearer.
      locked.current = null;
      const generation = epoch.current;
      restore(async () => stored, () => live && !ending.current && epoch.current === generation && !shown.current.session);
    });
    if (AppState.currentState === "background") lock.background();
    return () => { live = false; lock.dispose(); subscription.remove(); };
  }, [adopt, restore, resume]);

  useEffect(() => {
    const session = state.session;
    if (!session) return;
    const offlineExpiry = state.offlineBootstrap && state.offlineBootstrap.authorizedAt + offlineWindow;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      const now = Date.now();
      if (session.expiresAt <= now) {
        if (current.current?.session.sessionId !== session.sessionId || ending.current) return;
        epoch.current++;
        end(session.accountId);
        forgetExpired();
        return;
      }
      if (offlineExpiry !== null && offlineExpiry <= now) {
        if (current.current?.session.sessionId !== session.sessionId || ending.current) return;
        confirmed.current = false;
        adopt(null, noSession, "loading");
        void refreshSession();
        return;
      }
      timer = setTimeout(check, Math.min(Math.min(offlineExpiry ?? Infinity, session.expiresAt) - now, 2 ** 31 - 1));
    };
    check();
    const subscription = AppState.addEventListener("change", (next) => { if (next === "active") check(); });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [state.session, state.offlineBootstrap, adopt, end, forgetExpired, refreshSession]);

  const inspectPendingWork = useCallback(async () => {
    const account = current.current?.session.accountId;
    const db = repo.current;
    if (!account || !db || ending.current) throw new Error("No active account");
    return db.pendingWork(account);
  }, []);

  const signOut = useCallback((disposition: Disposition) => {
    if (leaving.current) return leaving.current;
    const record = current.current;
    if (!record) return Promise.resolve();
    const persistent = repo.current?.persistentAuthoring ?? false;
    const finish = () => {
      ending.current = beginSignOut(record, { disposition, persistent });
      fence.advance();
      epoch.current++;
      restoreAbort.current?.abort();
      locked.current = null;
      relocked.current = false;
      lockPushForSignedOutAccount(record.session.accountId);
      trips.forget();
      current.current = null;
      confirmed.current = false;
      return advanceEnding();
    };
    if (!trips.unsettled()) return finish();
    // Removing the shared point needs the credential that signing out discards.
    const limit = new Promise<void>((resolve) => { setTimeout(resolve, tripStopLimit); });
    leaving.current = Promise.race([trips.stop(), limit]).then(finish).finally(() => { leaving.current = null; });
    return leaving.current;
  }, [advanceEnding, fence]);

  const access = useMemo<SessionAccess>(() => ({ ...state, bootstrap: connection.offline ? null : state.bootstrap,
    expectBootstrap, retry, inspectPendingWork, persistentWork: repo.current?.persistentAuthoring ?? false, signOut }),
    [state, connection.offline, expectBootstrap, retry, inspectPendingWork, signOut]);
  return (
    <SessionContext.Provider value={access}>
      {/* Paged lists and forms can retain private data outside the repository hooks. */}
      <RepositoryProvider key={viewGeneration} repository={scope}>
        <SyncProvider runner={client ? runner : null} repository={scope}>{children}</SyncProvider>
      </RepositoryProvider>
    </SessionContext.Provider>
  );
}

export function useSession(): SessionAccess {
  const state = useContext(SessionContext);
  if (!state) throw new Error("SessionProvider is required");
  return state;
}
