import type {
  AccountHistory, deleteHistoryRoute, EmailAttempt, emailResendRoute, emailStartRoute, HistoryGroup, historyVisibilityRoute, RouteRequest,
  RouteResponse,
} from "@plannearby/api-contract";
import type { ApiResult } from "./client";

type StartBody = RouteRequest<typeof emailStartRoute.input>["body"];
type ResendBody = RouteRequest<typeof emailResendRoute.input>["body"];
type DeleteBody = RouteRequest<typeof deleteHistoryRoute.input>["body"];
type VisibilityBody = RouteRequest<typeof historyVisibilityRoute.input>["body"];
type Failure = Extract<ApiResult<unknown>, { ok: false }>["error"];

/** The part of the auth client that this needs. */
export interface HistoryClient {
  getHistory(): Promise<ApiResult<AccountHistory>>;
  start(body: StartBody): Promise<ApiResult<EmailAttempt>>;
  resend(attempt: string, body: ResendBody): Promise<ApiResult<EmailAttempt>>;
  deleteHistory(body: DeleteBody): Promise<ApiResult<RouteResponse<typeof deleteHistoryRoute.output>>>;
  setHistoryVisibility(body: VisibilityBody): Promise<ApiResult<RouteResponse<typeof historyVisibilityRoute.output>>>;
}

export type HistoryOptions = {
  client: HistoryClient;
  /** The mailbox and installation of the signed-in account. The code only works for these. */
  device: Omit<StartBody, "attemptId" | "purpose">;
  newOperationId: () => string;
  /** 32 random bytes as unpadded base64url. */
  newAttemptId: () => string;
  /** Called for every confirmed deletion, also when the screen has gone: the device may still hold copies. */
  onDeleted?: (groups: readonly HistoryGroup[]) => void;
  onUnauthenticated?: () => void;
};

/** Times are on this device's clock. */
export type HistoryProblem =
  /** Nothing was changed. */
  | { kind: "failed" }
  /** The answer was lost, so it may have happened. Asking again repeats the same request and cannot do it twice. */
  | { kind: "unconfirmed"; request: "code" | "deletion" }
  | { kind: "wrong_code"; triesLeft: number }
  | { kind: "expired" }
  /** The code was used or replaced by a newer one. `resend` asks for another. */
  | { kind: "code_unusable" }
  /** Too many codes were asked for, and the last one still works; or too many wrong tries, and none does. */
  | { kind: "wait"; request: "code" | "deletion"; until: number | null };

export type HistoryState = {
  step: "choose" | "code" | "done";
  busy: "load" | "code" | "deletion" | "visibility" | null;
  /** Null until the first load succeeds. After a deletion it holds what is left. */
  history: AccountHistory | null;
  chosen: readonly HistoryGroup[];
  /** Null when there is no code that can still be used or sent again. */
  code: { expiresAt: number; resendAt: number } | null;
  problem: HistoryProblem | null;
  visibilityProblem: "failed" | "unconfirmed" | null;
  /** What the person had chosen in the deletion just confirmed. Entries that no longer qualified were kept. */
  deleted: readonly HistoryGroup[];
};

export interface HistoryController {
  getState(): HistoryState;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
  choose(group: HistoryGroup, on: boolean): void;
  /** From the choice to the code step. Asks for an email only when no code is still valid. */
  requestCode(): Promise<void>;
  resend(): Promise<void>;
  /** Deletes the entries of the chosen groups that were in the loaded history. */
  confirm(code: string): Promise<void>;
  /** After an unconfirmed deletion: finds out what happened, and deletes only if the first request never arrived. */
  retryDeletion(): Promise<void>;
  /** From the code step back to the choice, or from the result to what is left. */
  back(): void;
  /** Hiding deletes nothing and can be undone. */
  setHidden(hidden: boolean): Promise<void>;
}

const purpose = "delete_history";
const lost = (error: Failure) => ("delivery" in error && error.delivery === "unknown") || error.code === "INTERNAL_ERROR" || error.code === "UNAVAILABLE";

/** "Delete history" without a screen: `subscribe` and `getState` fit React's useSyncExternalStore. */
export function createHistoryController({ client, device, newOperationId, newAttemptId, onDeleted, onUnauthenticated }: HistoryOptions): HistoryController {
  let state: HistoryState = {
    step: "choose", busy: null, history: null, chosen: [], code: null, problem: null, visibilityProblem: null, deleted: [],
  };
  const listeners = new Set<() => void>();
  let clockOffset = 0;
  let attempt: EmailAttempt | null = null;
  // Each is kept until the server has answered it, so that a repeat is the identical request.
  let starting: string | null = null;
  let resending: ResendBody | null = null;
  let deletion: DeleteBody | null = null;
  let visibility: VisibilityBody | null = null;

  function set(change: Partial<HistoryState>) {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  const onDevice = (serverTime: number) => serverTime - clockOffset;

  function forgetCode() {
    attempt = starting = resending = null;
  }

  function refused(error: Failure, request: "code" | "deletion"): HistoryProblem {
    if (error.code === "UNAUTHENTICATED") onUnauthenticated?.();
    if (error.code === "RATE_LIMITED") return { kind: "wait", request, until: error.retryAt === undefined ? null : onDevice(error.retryAt) };
    return { kind: "failed" };
  }

  async function load() {
    if (state.busy || state.step !== "choose") return;
    set({ busy: "load", problem: null });
    const result = await client.getHistory();
    if (!result.ok) {
      if (result.error.code === "UNAUTHENTICATED") onUnauthenticated?.();
      set({ busy: null, problem: { kind: "failed" } });
      return;
    }
    clockOffset = result.meta.serverTime - Date.now();
    set({ busy: null, history: result.data, chosen: state.chosen.filter((group) => result.data.groups[group].length > 0) });
  }

  function choose(group: HistoryGroup, on: boolean) {
    if (state.busy || state.step !== "choose") return;
    const others = state.chosen.filter((other) => other !== group);
    set({ chosen: on && state.history?.groups[group].length ? [...others, group] : others });
  }

  async function sendCode(request: () => Promise<ApiResult<EmailAttempt>>) {
    set({ busy: "code", problem: null });
    const result = await request();
    if (!result.ok) {
      const { error } = result;
      if (lost(error)) { set({ busy: null, problem: { kind: "unconfirmed", request: "code" } }); return; }
      if (error.code === "CONFLICT" || error.code === "NOT_FOUND") {
        forgetCode();
        set({ busy: null, code: null, problem: { kind: "code_unusable" } });
      } else set({ busy: null, problem: refused(error, "code") });
      return;
    }
    forgetCode();
    clockOffset = result.meta.serverTime - Date.now();
    const { state: status, expiresAt, resendAt, retryAt } = result.data;
    if (status === "consumed" || status === "invalidated") {
      set({ busy: null, code: null, problem: { kind: "code_unusable" } });
      return;
    }
    attempt = result.data;
    set({
      busy: null, step: "code", code: { expiresAt: onDevice(expiresAt), resendAt: onDevice(resendAt) },
      problem: status === "locked" ? { kind: "wait", request: "deletion", until: retryAt === null ? null : onDevice(retryAt) } : status === "expired" ? { kind: "expired" } : null,
    });
  }

  function start() {
    const attemptId = starting ??= newAttemptId();
    return sendCode(() => client.start({ ...device, attemptId, purpose }));
  }

  async function requestCode() {
    if (state.busy || state.step !== "choose" || !state.chosen.length) return;
    // The code proves who is asking, not what was chosen, so going back to change the choice needs no second email.
    if (state.code && state.code.expiresAt > Date.now()) { set({ step: "code", problem: null }); return; }
    attempt = null;
    await start();
  }

  async function resend() {
    if (state.busy || state.step !== "code" || deletion) return;
    if (!attempt) { await start(); return; }
    const { attemptId, generation } = attempt;
    const body = resending ??= { operationId: newOperationId(), expectedRevision: generation, payload: { ...device, purpose } };
    await sendCode(() => client.resend(attemptId, body));
  }

  async function sendDeletion(body: DeleteBody, repeated: boolean) {
    set({ busy: "deletion", problem: null });
    const result = await client.deleteHistory(body);
    // A repeat that never left, or that a session ended since then may not make, says nothing about the first request.
    const unheard = !result.ok && (lost(result.error) || repeated && !["CONFLICT", "NOT_FOUND", "RATE_LIMITED"].includes(result.error.code));
    if (unheard) {
      if (result.error.code === "UNAUTHENTICATED") onUnauthenticated?.();
      set({ busy: null, problem: { kind: "unconfirmed", request: "deletion" } });
      return;
    }
    deletion = null;
    if (!result.ok) {
      if (result.error.code === "CONFLICT" || result.error.code === "NOT_FOUND") {
        forgetCode();
        set({ busy: null, code: null, problem: { kind: "code_unusable" } });
      } else set({ busy: null, problem: refused(result.error, "deletion") });
      return;
    }
    if (result.data.status === "wrong_code") { set({ busy: null, problem: { kind: "wrong_code", triesLeft: result.data.triesLeft } }); return; }
    if (result.data.status === "expired") { set({ busy: null, problem: { kind: "expired" } }); return; }
    forgetCode();
    const deleted = state.chosen;
    set({ busy: null, step: "done", history: result.data.history, chosen: [], code: null, deleted });
    onDeleted?.(deleted);
  }

  async function confirm(code: string) {
    if (state.busy || state.step !== "code" || deletion || !attempt || !state.code || !state.history || !/^\d{6}$/.test(code)) return;
    if (state.code.expiresAt <= Date.now()) { set({ problem: { kind: "expired" } }); return; }
    const groups: DeleteBody["payload"]["groups"] = {};
    for (const group of state.chosen) groups[group] = state.history.groups[group];
    deletion = { operationId: newOperationId(), payload: { ...device, groups, asOf: state.history.asOf, attempt: attempt.attemptId, code } };
    await sendDeletion(deletion, false);
  }

  async function retryDeletion() {
    if (!state.busy && deletion) await sendDeletion(deletion, true);
  }

  function back() {
    if (state.busy || deletion || state.step === "choose") return;
    set({ step: "choose", problem: null, deleted: [] });
  }

  async function setHidden(hidden: boolean) {
    if (state.busy || !state.history) return;
    if (visibility?.payload.hidden !== hidden) visibility = { operationId: newOperationId(), payload: { hidden } };
    set({ busy: "visibility", visibilityProblem: null });
    const result = await client.setHistoryVisibility(visibility);
    if (!result.ok && lost(result.error)) { set({ busy: null, visibilityProblem: "unconfirmed" }); return; }
    visibility = null;
    if (result.ok) set({ busy: null, history: { ...state.history, hiddenBefore: result.data.hiddenBefore } });
    else {
      if (result.error.code === "UNAUTHENTICATED") onUnauthenticated?.();
      set({ busy: null, visibilityProblem: "failed" });
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load, choose, requestCode, resend, confirm, retryDeletion, back, setHidden,
  };
}
