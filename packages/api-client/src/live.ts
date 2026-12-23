import { parseLiveFrame } from "@plannearby/api-contract";
import type { LivePosition, LiveThreadCatchUp, LiveTopicKey } from "@plannearby/api-contract";

export type LiveCallbacks = {
  onHint: () => void;
  onPosition?: (frame: LivePosition) => void;
  onCatchUp?: (frame: LiveThreadCatchUp) => void;
  /** Once per outage. The subscription keeps trying by itself. */
  onUnavailable?: () => void;
  onScopeClosed?: () => void;
};

const hintDelayMs = 300;
const readyLimitMs = 15_000;
/** A socket that lasted this long ended with its lease. One that closed sooner may be refused again at once. */
const steadyMs = 30_000;
const firstRetryMs = 1_000;
const lastRetryMs = 2 * 60_000;

export function createLiveSubscription(
  topic: LiveTopicKey,
  open: (signal: AbortSignal) => Promise<WebSocket | null>,
  canReceive: () => boolean,
  callbacks: () => LiveCallbacks,
  resume = { opened: false },
) {
  let pending: AbortController | null = null;
  let socket: WebSocket | null = null;
  let hint: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let readyLimit: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let reported = false;
  let leaseEnded = false;

  function clearHint() {
    clearTimeout(hint);
    hint = undefined;
  }

  function queueHint() {
    clearHint();
    hint = setTimeout(() => {
      hint = undefined;
      if (canReceive()) callbacks().onHint();
    }, hintDelayMs);
  }

  function connect(reconcile: boolean | "always" = true) {
    if (!canReceive() || pending || socket) return false;
    clearTimeout(retry);
    const attempt = pending = new AbortController();
    readyLimit = setTimeout(fail, readyLimitMs);
    void openSocket(attempt, reconcile);
    return true;
  }

  function retryLater() {
    const delay = Math.min(lastRetryMs, firstRetryMs * 2 ** failures++);
    clearTimeout(retry);
    // Spread out, so that viewers cut off together do not all return together.
    retry = setTimeout(() => connect("always"), delay * (0.5 + Math.random() / 2));
  }

  function fail() {
    release();
    if (!canReceive()) return;
    retryLater();
    const current = callbacks();
    if (leaseEnded) {
      leaseEnded = false;
      reported = true;
      (current.onScopeClosed ?? current.onHint)();
    } else if (!reported) {
      reported = true;
      current.onUnavailable?.();
    }
  }

  async function openSocket(attempt: AbortController, reconcile: boolean | "always") {
    let next: WebSocket | null = null;
    try { next = await open(attempt.signal); }
    catch { /* WebSocket setup can fail before a close event is possible. */ }
    if (attempt.signal.aborted || !canReceive()) {
      next?.close();
      if (pending === attempt) release();
      return;
    }
    pending = null;
    if (!next) { fail(); return; }
    const connected = socket = next;
    let readyAt: number | null = null;
    connected.onmessage = ({ data }) => {
      if (socket !== connected || !canReceive()) return;
      const frame = parseLiveFrame(data);
      if (readyAt === null) {
        if (topic.kind === "thread" && frame?.kind === "thread_catch_up" && frame.page.threadId === topic.opaqueId
          && frame.details.id === topic.opaqueId && frame.details.audience === frame.page.audience) {
          callbacks().onCatchUp?.(frame);
        } else if (topic.kind !== "thread" && frame?.kind === "ready") {
          if (reconcile === "always" || (reconcile && resume.opened)) queueHint();
        } else {
          connected.close();
          return;
        }
        readyAt = Date.now();
        clearTimeout(readyLimit);
        resume.opened = true;
        reported = false;
        leaseEnded = false;
      } else if (frame?.kind === "invalidate") {
        queueHint();
      } else if (frame?.kind === "position") {
        callbacks().onPosition?.(frame);
      }
    };
    connected.onerror = () => {
      // An upgrade denial may surface as an error before an abnormal close.
      if (socket === connected && readyAt === null) fail();
    };
    connected.onclose = ({ code }) => {
      if (socket !== connected) return;
      if (readyAt === null) { fail(); return; }
      socket = null;
      if (!canReceive()) return;
      const steady = Date.now() - readyAt >= steadyMs;
      if (steady) failures = 0;
      if (code !== 1008) { retryLater(); return; }
      clearHint();
      if (steady) {
        // Opening the next socket checks access again, so nothing has to be read to find out.
        leaseEnded = true;
        connect();
        return;
      }
      retryLater();
      const current = callbacks();
      (current.onScopeClosed ?? current.onHint)(); // Reauthorize immediately.
    };
  }

  function release() {
    clearTimeout(readyLimit);
    pending?.abort();
    pending = null;
    const connected = socket;
    if (!connected) return;
    socket = null;
    connected.onmessage = null;
    connected.onclose = null;
    connected.onerror = null;
    connected.close();
  }

  function disconnect() {
    clearHint();
    clearTimeout(retry);
    failures = 0;
    reported = false;
    leaseEnded = false;
    release();
  }

  return { connect, disconnect };
}
